// Package redmine là client cho REST API của Redmine (https://www.redmine.org/projects/redmine/wiki/Rest_api),
// dùng để xem task và log time. Xác thực bằng API key cá nhân.
package redmine

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// maxItems là số phần tử tối đa khi lấy hết các trang của một danh sách.
const maxItems = 5000

// Tài khoản không phải admin không đọc được danh sách giá trị của custom field, nên suy ra từ time entry gần đây.
// Quét ít thôi để nhanh: giá trị category chỉ vài loại và lặp lại liên tục.
const (
	categoryScanDays = 30
	categoryScanMax  = 500
)

// ErrAuth cho biết Redmine từ chối API key (401).
var ErrAuth = errors.New("Redmine từ chối API key (sai hoặc đã bị thu hồi)")

// Error là lỗi Redmine trả về, Msg đã gộp các thông báo trong trường "errors".
type Error struct {
	Status int
	Msg    string
}

func (e *Error) Error() string { return e.Msg }

// Client gọi Redmine bằng một API key.
type Client struct {
	BaseURL string
	Key     string
	HTTP    *http.Client // nil là dùng client mặc định có timeout 30 giây
}

// NormalizeURL kiểm tra và chuẩn hoá địa chỉ Redmine: chỉ nhận http hoặc https, có host,
// không kèm tài khoản, query hay fragment. Bỏ dấu "/" ở cuối.
func NormalizeURL(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return "", fmt.Errorf("địa chỉ Redmine phải bắt đầu bằng http:// hoặc https://, ví dụ https://redmines.example.com")
	}
	if u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return "", fmt.Errorf("địa chỉ Redmine không được kèm tài khoản, query hay fragment")
	}
	return strings.TrimRight(u.String(), "/"), nil
}

func (c *Client) http() *http.Client {
	if c.HTTP != nil {
		return c.HTTP
	}
	return &http.Client{
		Timeout: 30 * time.Second,
		// Không theo chuyển hướng: Go không gỡ header X-Redmine-API-Key khi chuyển sang host khác,
		// nên theo redirect có thể làm lộ key.
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
}

func (c *Client) do(method, path string, body any) ([]byte, error) {
	var rd io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, c.BaseURL+path, rd)
	if err != nil {
		return nil, err
	}
	req.Header.Set("X-Redmine-API-Key", c.Key)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	resp, err := c.http().Do(req)
	if err != nil {
		return nil, fmt.Errorf("không kết nối được Redmine: %w", err)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 20<<20))
	switch {
	case resp.StatusCode == http.StatusUnauthorized:
		return nil, ErrAuth
	case resp.StatusCode >= 300 && resp.StatusCode < 400:
		return nil, &Error{resp.StatusCode, "Redmine chuyển hướng sang " + resp.Header.Get("Location") + ", hãy kiểm tra lại địa chỉ Redmine (http hay https, có đúng tên miền không)"}
	case resp.StatusCode >= 400:
		msg := fmt.Sprintf("%d %s", resp.StatusCode, http.StatusText(resp.StatusCode))
		var e struct {
			Errors []string `json:"errors"`
		}
		if json.Unmarshal(b, &e) == nil && len(e.Errors) > 0 {
			msg = strings.Join(e.Errors, "; ")
		}
		return nil, &Error{resp.StatusCode, msg}
	}
	return b, nil
}

func (c *Client) get(path string, out any) error {
	b, err := c.do(http.MethodGet, path, nil)
	if err != nil {
		return err
	}
	if err := json.Unmarshal(b, out); err != nil {
		return fmt.Errorf("Redmine trả dữ liệu không đọc được (địa chỉ có đúng là Redmine không?): %w", err)
	}
	return nil
}

// fetchAll lấy hết các trang của một danh sách (mỗi trang 100 phần tử, tối đa max phần tử).
// Trang đầu cho biết tổng số, các trang còn lại được tải song song (tối đa 4 request cùng lúc).
func fetchAll[T any](c *Client, path, key string, params url.Values, max int) ([]T, error) {
	const limit = 100
	fetch := func(offset int) (batch []T, total int, err error) {
		q := url.Values{}
		for k, v := range params {
			q[k] = v
		}
		q.Set("limit", strconv.Itoa(limit))
		q.Set("offset", strconv.Itoa(offset))
		var page map[string]json.RawMessage
		if err := c.get(path+"?"+q.Encode(), &page); err != nil {
			return nil, 0, err
		}
		if raw, ok := page[key]; ok {
			if err := json.Unmarshal(raw, &batch); err != nil {
				return nil, 0, fmt.Errorf("không đọc được %s: %w", key, err)
			}
		}
		total = offset + len(batch)
		if raw, ok := page["total_count"]; ok {
			_ = json.Unmarshal(raw, &total)
		}
		return batch, total, nil
	}

	items, total, err := fetch(0)
	if err != nil || len(items) == 0 || len(items) >= max || total <= limit {
		return items, err
	}
	if total > max {
		total = max
	}
	var offsets []int
	for o := limit; o < total; o += limit {
		offsets = append(offsets, o)
	}
	pages := make([][]T, len(offsets))
	errs := make([]error, len(offsets))
	sem := make(chan struct{}, 4)
	var wg sync.WaitGroup
	for i, o := range offsets {
		wg.Add(1)
		sem <- struct{}{}
		go func() {
			defer wg.Done()
			defer func() { <-sem }()
			pages[i], _, errs[i] = fetch(o)
		}()
	}
	wg.Wait()
	for i := range offsets {
		if errs[i] != nil {
			return nil, errs[i]
		}
		items = append(items, pages[i]...)
	}
	return items, nil
}

// ---- kiểu dữ liệu (chỉ các trường giao diện cần) ----

type Named struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
}

type User struct {
	ID        int    `json:"id"`
	Login     string `json:"login"`
	FirstName string `json:"firstname"`
	LastName  string `json:"lastname"`
}

// FullName là "Họ Tên" như Redmine hiển thị.
func (u User) FullName() string { return strings.TrimSpace(u.FirstName + " " + u.LastName) }

type Project struct {
	ID         int    `json:"id"`
	Name       string `json:"name"`
	Identifier string `json:"identifier"`
	Parent     *Named `json:"parent,omitempty"`
}

type IssueStatus struct {
	ID       int    `json:"id"`
	Name     string `json:"name"`
	IsClosed bool   `json:"is_closed"`
}

type Activity struct {
	ID        int    `json:"id"`
	Name      string `json:"name"`
	IsDefault bool   `json:"is_default"`
	Active    *bool  `json:"active,omitempty"`
}

type Issue struct {
	ID             int      `json:"id"`
	Subject        string   `json:"subject"`
	Project        Named    `json:"project"`
	Tracker        Named    `json:"tracker"`
	Status         Named    `json:"status"`
	Priority       Named    `json:"priority"`
	AssignedTo     *Named   `json:"assigned_to,omitempty"`
	EstimatedHours *float64 `json:"estimated_hours"`
	SpentHours     *float64 `json:"spent_hours,omitempty"`
	DoneRatio      int      `json:"done_ratio"`
	UpdatedOn      string   `json:"updated_on"`
}

// IssueRef là tham chiếu tới task trong một time entry.
type IssueRef struct {
	ID int `json:"id"`
}

type CustomFieldValue struct {
	ID    int    `json:"id"`
	Name  string `json:"name"`
	Value any    `json:"value"`
}

type TimeEntry struct {
	ID           int                `json:"id"`
	Hours        float64            `json:"hours"`
	SpentOn      string             `json:"spent_on"`
	Comments     string             `json:"comments"`
	Issue        *IssueRef          `json:"issue,omitempty"`
	Project      Named              `json:"project"`
	Activity     Named              `json:"activity"`
	CustomFields []CustomFieldValue `json:"custom_fields,omitempty"`
}

// CategoryField là custom field kiểu danh sách bắt buộc của time entry (ví dụ "Activity_Category").
type CategoryField struct {
	ID      int      `json:"id"`
	Name    string   `json:"name"`
	Options []string `json:"options"`
}

// NewTimeEntry là một lần log time. Đặt IssueID, hoặc ProjectID khi project không có task.
type NewTimeEntry struct {
	IssueID    int
	ProjectID  int
	SpentOn    string // YYYY-MM-DD
	Hours      float64
	ActivityID int
	Comments   string
	// Category là giá trị của custom field danh sách bắt buộc; CategoryFieldID là 0 nếu Redmine không có field này.
	CategoryFieldID int
	Category        string
}

// ---- gọi API ----

// Me trả về người dùng sở hữu API key. Dùng để kiểm tra key.
func (c *Client) Me() (User, error) {
	var r struct {
		User User `json:"user"`
	}
	err := c.get("/users/current.json", &r)
	return r.User, err
}

func (c *Client) Projects() ([]Project, error) {
	return fetchAll[Project](c, "/projects.json", "projects", nil, maxItems)
}

func (c *Client) Statuses() ([]IssueStatus, error) {
	var r struct {
		S []IssueStatus `json:"issue_statuses"`
	}
	err := c.get("/issue_statuses.json", &r)
	return r.S, err
}

func (c *Client) globalActivities() ([]Activity, error) {
	var r struct {
		A []Activity `json:"time_entry_activities"`
	}
	err := c.get("/enumerations/time_entry_activities.json", &r)
	return r.A, err
}

// ProjectActivities là các activity bật cho một project (project có thể ghi đè danh sách chung).
// Không có thì dùng danh sách chung.
func (c *Client) ProjectActivities(projectID int) ([]Activity, error) {
	var r struct {
		Project struct {
			A []Activity `json:"time_entry_activities"`
		} `json:"project"`
	}
	if err := c.get("/projects/"+strconv.Itoa(projectID)+".json?include=time_entry_activities", &r); err != nil {
		return nil, err
	}
	if len(r.Project.A) > 0 {
		return r.Project.A, nil
	}
	return c.globalActivities()
}

// Issues lấy task sắp theo mới cập nhật. status là "open", "closed", "*" hoặc id trạng thái.
func (c *Client) Issues(projectID int, status string, assignedToMe bool) ([]Issue, error) {
	p := url.Values{"sort": {"updated_on:desc"}, "status_id": {status}}
	if projectID > 0 {
		p.Set("project_id", strconv.Itoa(projectID))
	}
	if assignedToMe {
		p.Set("assigned_to_id", "me")
	}
	return fetchAll[Issue](c, "/issues.json", "issues", p, maxItems)
}

// TimeEntries lấy time entry của chính mình trong [from, to] (YYYY-MM-DD).
func (c *Client) TimeEntries(from, to string) ([]TimeEntry, error) {
	return fetchAll[TimeEntry](c, "/time_entries.json", "time_entries", url.Values{"user_id": {"me"}, "from": {from}, "to": {to}}, maxItems)
}

// CategoryField tìm custom field danh sách của time entry có tên name. Trả nil nếu Redmine không có field này.
// Tài khoản không phải admin bị 403 ở /custom_fields.json, khi đó gom giá trị đã dùng trong các time entry gần đây.
func (c *Client) CategoryField(name string) (*CategoryField, error) {
	var r struct {
		Fields []struct {
			ID             int    `json:"id"`
			Name           string `json:"name"`
			CustomizedType string `json:"customized_type"`
			Possible       []struct {
				Value string `json:"value"`
			} `json:"possible_values"`
		} `json:"custom_fields"`
	}
	err := c.get("/custom_fields.json", &r)
	var re *Error
	if err != nil && !(errors.As(err, &re) && re.Status == http.StatusForbidden) {
		return nil, err
	}
	if err == nil {
		for _, f := range r.Fields {
			if f.CustomizedType == "time_entry" && f.Name == name && len(f.Possible) > 0 {
				opts := make([]string, len(f.Possible))
				for i, v := range f.Possible {
					opts[i] = v.Value
				}
				return &CategoryField{ID: f.ID, Name: f.Name, Options: opts}, nil
			}
		}
	}
	since := time.Now().AddDate(0, 0, -categoryScanDays).Format("2006-01-02")
	entries, err := fetchAll[TimeEntry](c, "/time_entries.json", "time_entries", url.Values{"from": {since}}, categoryScanMax)
	if err != nil {
		return nil, err
	}
	var out *CategoryField
	seen := map[string]bool{}
	for _, e := range entries {
		for _, cf := range e.CustomFields {
			if cf.Name != name {
				continue
			}
			if out == nil {
				out = &CategoryField{ID: cf.ID, Name: cf.Name, Options: []string{}}
			}
			if s, ok := cf.Value.(string); ok && s != "" && !seen[s] {
				seen[s] = true
				out.Options = append(out.Options, s)
			}
		}
	}
	if out != nil {
		sort.Strings(out.Options)
	}
	return out, nil
}

// entryBody là thân request {"time_entry": ...} gửi lên Redmine. Task hoặc project chỉ được gửi khi có đặt.
func entryBody(e NewTimeEntry) map[string]any {
	te := map[string]any{
		"spent_on":    e.SpentOn,
		"hours":       e.Hours,
		"activity_id": e.ActivityID,
		"comments":    e.Comments,
	}
	if e.IssueID > 0 {
		te["issue_id"] = e.IssueID
	} else if e.ProjectID > 0 {
		te["project_id"] = e.ProjectID
	}
	if e.CategoryFieldID > 0 {
		te["custom_fields"] = []map[string]any{{"id": e.CategoryFieldID, "value": e.Category}}
	}
	return map[string]any{"time_entry": te}
}

// CreateTimeEntry tạo một time entry và trả về id.
func (c *Client) CreateTimeEntry(e NewTimeEntry) (int, error) {
	b, err := c.do(http.MethodPost, "/time_entries.json", entryBody(e))
	if err != nil {
		return 0, err
	}
	var r struct {
		TimeEntry struct {
			ID int `json:"id"`
		} `json:"time_entry"`
	}
	if err := json.Unmarshal(b, &r); err != nil {
		return 0, fmt.Errorf("Redmine trả dữ liệu không đọc được: %w", err)
	}
	return r.TimeEntry.ID, nil
}

// UpdateTimeEntry sửa time entry id (Redmine trả 204). Không đổi task hay project: IssueID và ProjectID bị bỏ qua.
func (c *Client) UpdateTimeEntry(id int, e NewTimeEntry) error {
	e.IssueID, e.ProjectID = 0, 0
	_, err := c.do(http.MethodPut, "/time_entries/"+strconv.Itoa(id)+".json", entryBody(e))
	return err
}

// DeleteTimeEntry xoá time entry id.
func (c *Client) DeleteTimeEntry(id int) error {
	_, err := c.do(http.MethodDelete, "/time_entries/"+strconv.Itoa(id)+".json", nil)
	return err
}

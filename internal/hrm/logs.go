package hrm

import (
	"encoding/json"
	"fmt"
	"html"
	"net/url"
	"regexp"
	"strings"
	"time"
)

var reTag = regexp.MustCompile(`<[^>]*>`)

func plain(s string) string {
	return strings.TrimSpace(html.UnescapeString(reTag.ReplaceAllString(s, "")))
}

// LogEntry là một dòng nhật ký chấm công của một ngày.
type LogEntry struct {
	Date      string `json:"datetime"`
	In        string `json:"first_time_in"`
	StatusIn  string `json:"status_checkin"`
	Out       string `json:"last_time_out"`
	StatusOut string `json:"status_checkout"`
	Leave     string `json:"total_leave_times"`
}

// Logs lấy nhật ký chấm công trong khoảng [from, to] (định dạng YYYY-MM-DD).
func (c *Client) Logs(from, to string) ([]LogEntry, error) {
	q := url.Values{
		"startDate": {from}, "endDate": {to}, "page": {"mylogs"},
		"draw": {"1"}, "start": {"0"}, "length": {"200"},
	}
	body, err := c.Get("/userlogs/search?" + q.Encode())
	if err != nil {
		return nil, err
	}
	var r struct {
		Data    []LogEntry `json:"aaData"`
		Status  *bool      `json:"status"`
		Message string     `json:"message"`
	}
	if err := json.Unmarshal([]byte(body), &r); err != nil {
		return nil, fmt.Errorf("không đọc được JSON nhật ký: %w", err)
	}
	if r.Status != nil && !*r.Status {
		return nil, fmt.Errorf("server từ chối: %s", r.Message)
	}
	for i := range r.Data {
		e := &r.Data[i]
		e.Date = plain(e.Date)
		e.In, e.StatusIn, e.Out = plain(e.In), plain(e.StatusIn), plain(e.Out)
		e.StatusOut, e.Leave = plain(e.StatusOut), plain(e.Leave)
	}
	return r.Data, nil
}

// DefaultRange trả về khoảng từ đầu tháng đến hôm nay, dạng YYYY-MM-DD.
func DefaultRange() (string, string) {
	now := time.Now()
	first := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, now.Location())
	return first.Format("2006-01-02"), now.Format("2006-01-02")
}

var dateLayouts = []string{"2006-01-02", "02/01/2006", "2006/01/02", "02-01-2006", "2/1/2006", "Mon, 02 Jan 2006", "02 Jan 2006"}

// NormalizeDate đổi ngày HRM trả về sang ISO yyyy-mm-dd. Không đọc được thì trả lại nguyên văn.
func NormalizeDate(raw string) string {
	raw = strings.TrimSpace(raw)
	for _, l := range dateLayouts {
		if t, err := time.Parse(l, raw); err == nil {
			return t.Format("2006-01-02")
		}
	}
	return raw
}

// ValidDate kiểm tra chuỗi có dạng YYYY-MM-DD.
func ValidDate(s string) bool {
	_, err := time.Parse("2006-01-02", s)
	return err == nil
}

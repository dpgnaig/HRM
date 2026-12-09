package app

import (
	"encoding/json"
	"errors"
	"log"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"hrmgo/internal/hrm"
	"hrmgo/internal/redmine"
)

// Các khoá Redmine trong bảng settings.
const (
	kRedmineURL    = "redmine_url"
	kRedmineKey    = "redmine_key" // bí mật, mã hoá
	kRedmineUser   = "redmine_user"
	kCategoryCache = "redmine_category" // JSON categoryCache, không phải bí mật
)

// DefaultRedmineURL là địa chỉ Redmine mặc định hiển thị ở màn hình cài đặt.
const DefaultRedmineURL = "https://redmines.extremevn.vn"

// catTTL là tuổi tối đa của cache category trước khi làm mới ngầm.
const catTTL = 24 * time.Hour

// categoryCache là dạng lưu của cache category trong cơ sở dữ liệu.
type categoryCache struct {
	At    time.Time              `json:"at"`
	Field *redmine.CategoryField `json:"field"`
}

// categoryFieldName là tên custom field danh sách bắt buộc của time entry ở Redmine này.
const categoryFieldName = "Activity_Category"

// ErrNoRedmine: chưa nhập API key Redmine.
var ErrNoRedmine = errors.New("chưa cấu hình Redmine, hãy nhập API key ở Cài đặt")

// RedmineState là cấu hình Redmine hiển thị cho giao diện. Không chứa API key.
type RedmineState struct {
	Configured bool
	URL        string
	User       string // tên người dùng Redmine sở hữu key
	KeyHint    string // ví dụ "••••ab12"
}

// RedmineState đọc cấu hình Redmine hiện tại.
func (s *Service) RedmineState() RedmineState {
	st := RedmineState{URL: DefaultRedmineURL}
	if u, ok := s.st.Get(kRedmineURL); ok && u != "" {
		st.URL = u
	}
	if key, ok, _ := s.st.GetSecret(kRedmineKey); ok {
		st.Configured = true
		st.User, _ = s.st.Get(kRedmineUser)
		st.KeyHint = "••••" + tail(key, 4)
	}
	return st
}

func tail(s string, n int) string {
	if len(s) <= n {
		return ""
	}
	return s[len(s)-n:]
}

// RedmineConfigured cho biết đã có API key Redmine chưa.
func (s *Service) RedmineConfigured() bool {
	_, ok, _ := s.st.GetSecret(kRedmineKey)
	return ok
}

func (s *Service) redmineClient() (*redmine.Client, error) {
	key, ok, err := s.st.GetSecret(kRedmineKey)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, ErrNoRedmine
	}
	u, _ := s.st.Get(kRedmineURL)
	if u == "" {
		u = DefaultRedmineURL
	}
	return &redmine.Client{BaseURL: u, Key: key}, nil
}

// SetRedmine kiểm tra API key với Redmine rồi lưu (key được mã hoá). Trả về tên người dùng Redmine.
// key rỗng nghĩa là giữ key đã lưu, nhưng chỉ khi địa chỉ không đổi: không gửi key cũ tới một máy chủ khác.
func (s *Service) SetRedmine(rawURL, key string) (string, error) {
	if strings.TrimSpace(rawURL) == "" {
		rawURL = DefaultRedmineURL
	}
	u, err := redmine.NormalizeURL(rawURL)
	if err != nil {
		return "", UserError{err.Error()}
	}
	key = strings.TrimSpace(key)
	if key == "" {
		stored, ok, _ := s.st.GetSecret(kRedmineKey)
		cur := s.RedmineState().URL
		if !ok || cur != u {
			return "", Errorf("nhập API key Redmine")
		}
		key = stored
	}
	if len(key) > 256 || strings.ContainsAny(key, " \t\r\n") {
		return "", Errorf("API key sai định dạng")
	}
	if !s.throttle("redmine", 2*time.Second) {
		return "", Errorf("thao tác quá nhanh, thử lại sau ít giây")
	}

	me, err := (&redmine.Client{BaseURL: u, Key: key}).Me()
	switch {
	case errors.Is(err, redmine.ErrAuth):
		s.note("warn", "redmine", "từ chối API key")
		return "", Errorf("Redmine từ chối API key, hãy lấy lại ở My account, API access key")
	case err != nil:
		s.note("warn", "redmine", "không kiểm tra được: %v", err)
		return "", Errorf("không kiểm tra được Redmine: %v", err)
	}
	user := me.FullName()
	if user == "" {
		user = me.Login
	}
	if err := s.st.SetSecret(kRedmineKey, key); err != nil {
		return "", err
	}
	s.st.Set(kRedmineURL, u)
	s.st.Set(kRedmineUser, user)
	s.resetCategory()
	s.WarmRedmine()
	s.note("info", "redmine", "đã lưu API key Redmine cho %s (%s)", user, u)
	return user, nil
}

// ClearRedmine xoá API key và cấu hình Redmine.
func (s *Service) ClearRedmine() error {
	for _, k := range []string{kRedmineKey, kRedmineURL, kRedmineUser} {
		if err := s.st.Delete(k); err != nil {
			return err
		}
	}
	s.resetCategory()
	s.note("info", "redmine", "đã xoá cấu hình Redmine")
	return nil
}

func (s *Service) resetCategory() {
	s.catMu.Lock()
	s.catLoaded, s.cat, s.catAt = false, nil, time.Time{}
	_ = s.st.Delete(kCategoryCache)
	s.catMu.Unlock()
}

// ---- đọc dữ liệu Redmine (không lưu) ----

func (s *Service) RedmineProjects() ([]redmine.Project, error) {
	c, err := s.redmineClient()
	if err != nil {
		return nil, err
	}
	return c.Projects()
}

func (s *Service) RedmineStatuses() ([]redmine.IssueStatus, error) {
	c, err := s.redmineClient()
	if err != nil {
		return nil, err
	}
	return c.Statuses()
}

func (s *Service) RedmineProjectActivities(projectID int) ([]redmine.Activity, error) {
	if projectID <= 0 {
		return nil, Errorf("project không hợp lệ")
	}
	c, err := s.redmineClient()
	if err != nil {
		return nil, err
	}
	return c.ProjectActivities(projectID)
}

// RedmineIssues lấy task. status là "open", "closed", "*" hoặc id trạng thái; ngoài ra dùng "open".
func (s *Service) RedmineIssues(projectID int, status string, assignedToMe bool) ([]redmine.Issue, error) {
	if !validStatus(status) {
		status = "open"
	}
	c, err := s.redmineClient()
	if err != nil {
		return nil, err
	}
	return c.Issues(projectID, status, assignedToMe)
}

func validStatus(s string) bool {
	if s == "open" || s == "closed" || s == "*" {
		return true
	}
	if s == "" {
		return false
	}
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return true
}

func (s *Service) RedmineTimeEntries(from, to string) ([]redmine.TimeEntry, error) {
	if err := checkRange(from, to); err != nil {
		return nil, err
	}
	c, err := s.redmineClient()
	if err != nil {
		return nil, err
	}
	return c.TimeEntries(from, to)
}

// RedmineCategory trả về custom field danh sách bắt buộc của time entry, nil nếu Redmine không có.
// Lấy field này chậm (tài khoản thường phải suy ra từ time entry gần đây) nên kết quả được nhớ trong bộ nhớ và lưu
// vào cơ sở dữ liệu: lần mở sau, kể cả sau khi khởi động lại, trả về ngay. Quá catTTL thì trả giá trị cũ
// và làm mới ngầm. Đổi hoặc xoá cấu hình Redmine thì bỏ cache.
func (s *Service) RedmineCategory() (*redmine.CategoryField, error) {
	s.catMu.Lock()
	defer s.catMu.Unlock()
	if !s.catLoaded {
		if cc, ok := s.loadCategoryCache(); ok {
			s.cat, s.catAt, s.catLoaded = cc.Field, cc.At, true
		}
	}
	if s.catLoaded {
		if time.Since(s.catAt) > catTTL && !s.catRefreshing {
			s.catRefreshing = true
			go s.refreshCategory()
		}
		return s.cat, nil
	}
	f, err := s.fetchCategory()
	if err != nil {
		return nil, err
	}
	s.storeCategory(f)
	return f, nil
}

func (s *Service) fetchCategory() (*redmine.CategoryField, error) {
	c, err := s.redmineClient()
	if err != nil {
		return nil, err
	}
	return c.CategoryField(categoryFieldName)
}

// storeCategory ghi cache bộ nhớ và cơ sở dữ liệu. Phải giữ catMu.
func (s *Service) storeCategory(f *redmine.CategoryField) {
	now := time.Now()
	s.cat, s.catAt, s.catLoaded = f, now, true
	if b, err := json.Marshal(categoryCache{At: now, Field: f}); err == nil {
		if err := s.st.Set(kCategoryCache, string(b)); err != nil {
			log.Printf("không lưu được cache category Redmine: %v", err)
		}
	}
}

func (s *Service) loadCategoryCache() (categoryCache, bool) {
	var cc categoryCache
	raw, ok := s.st.Get(kCategoryCache)
	if !ok || json.Unmarshal([]byte(raw), &cc) != nil || cc.At.IsZero() {
		return cc, false
	}
	return cc, true
}

// refreshCategory làm mới cache ngầm. Lỗi thì giữ giá trị cũ và thử lại ở lần sau.
func (s *Service) refreshCategory() {
	f, err := s.fetchCategory()
	s.catMu.Lock()
	defer s.catMu.Unlock()
	s.catRefreshing = false
	if !s.catLoaded { // cấu hình Redmine vừa bị đổi hoặc xoá: kết quả này thuộc về cấu hình cũ
		return
	}
	if err != nil {
		log.Printf("làm mới category Redmine lỗi, giữ giá trị cũ: %v", err)
		return
	}
	s.storeCategory(f)
}

// WarmRedmine nạp sẵn field category trong nền để lần log time đầu tiên không phải chờ. Chưa cấu hình Redmine thì bỏ qua.
func (s *Service) WarmRedmine() {
	go func() {
		if _, err := s.RedmineCategory(); err != nil && !errors.Is(err, ErrNoRedmine) {
			log.Printf("nạp sẵn category Redmine lỗi: %v", err)
		}
	}()
}

// ---- log time ----

// TimeEntryInput là một lần log time từ giao diện.
type TimeEntryInput struct {
	IssueID    int
	ProjectID  int
	SpentOn    string
	Hours      float64
	ActivityID int
	Category   string
	Comments   string
}

// BulkResult là kết quả của một ngày trong lần log nhiều ngày.
type BulkResult struct {
	SpentOn string `json:"spent_on"`
	OK      bool   `json:"ok"`
	ID      int    `json:"id,omitempty"`
	Error   string `json:"error,omitempty"`
}

// MaxBulk là số time entry tối đa trong một lần log nhiều ngày.
const MaxBulk = 100

func buildEntry(in TimeEntryInput, cat *redmine.CategoryField) (redmine.NewTimeEntry, error) {
	var e redmine.NewTimeEntry
	if in.IssueID > 0 {
		e.IssueID = in.IssueID
	} else if in.ProjectID > 0 {
		e.ProjectID = in.ProjectID
	} else {
		return e, Errorf("cần chọn task hoặc project")
	}
	return e, fillEntry(&e, in, cat)
}

// fillEntry kiểm tra và điền các trường dùng chung cho tạo và sửa: ngày, giờ, activity, category, ghi chú.
func fillEntry(e *redmine.NewTimeEntry, in TimeEntryInput, cat *redmine.CategoryField) error {
	if !hrm.ValidDate(in.SpentOn) {
		return Errorf("ngày phải có dạng YYYY-MM-DD")
	}
	if !(in.Hours > 0 && in.Hours <= 24) {
		return Errorf("số giờ phải trong khoảng (0, 24]")
	}
	if in.ActivityID <= 0 {
		return Errorf("cần chọn Activity")
	}
	e.SpentOn, e.Hours, e.ActivityID = in.SpentOn, in.Hours, in.ActivityID
	if cat != nil {
		if in.Category == "" {
			return Errorf("cần chọn %s", cat.Name)
		}
		if len(cat.Options) > 0 && !contains(cat.Options, in.Category) {
			return Errorf("%s %q không hợp lệ", cat.Name, in.Category)
		}
		e.CategoryFieldID, e.Category = cat.ID, in.Category
	}
	e.Comments = in.Comments
	if utf8.RuneCountInString(e.Comments) > 1024 {
		e.Comments = string([]rune(e.Comments)[:1024])
	}
	return nil
}

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

// LogTime tạo một time entry và trả về id.
func (s *Service) LogTime(in TimeEntryInput) (int, error) {
	c, err := s.redmineClient()
	if err != nil {
		return 0, err
	}
	cat, err := s.RedmineCategory()
	if err != nil {
		return 0, err
	}
	e, err := buildEntry(in, cat)
	if err != nil {
		return 0, err
	}
	id, err := c.CreateTimeEntry(e)
	if err != nil {
		s.note("warn", "redmine", "log %gh ngày %s lỗi: %v", e.Hours, e.SpentOn, err)
		return 0, err
	}
	s.note("info", "redmine", "đã log %gh ngày %s (%s)", e.Hours, e.SpentOn, target(e))
	return id, nil
}

// LogTimeBulk tạo lần lượt từng time entry. Kiểm tra tất cả trước khi gửi; sau đó lỗi của từng ngày
// được trả riêng để biết ngày nào đã log, ngày nào chưa.
func (s *Service) LogTimeBulk(ins []TimeEntryInput) ([]BulkResult, error) {
	if len(ins) == 0 || len(ins) > MaxBulk {
		return nil, Errorf("cần từ 1 đến %d ngày mỗi lần", MaxBulk)
	}
	c, err := s.redmineClient()
	if err != nil {
		return nil, err
	}
	cat, err := s.RedmineCategory()
	if err != nil {
		return nil, err
	}
	entries := make([]redmine.NewTimeEntry, len(ins))
	for i, in := range ins {
		if entries[i], err = buildEntry(in, cat); err != nil {
			return nil, err
		}
	}
	res := make([]BulkResult, len(entries))
	ok := 0
	for i, e := range entries {
		id, err := c.CreateTimeEntry(e)
		res[i] = BulkResult{SpentOn: e.SpentOn, OK: err == nil, ID: id}
		if err != nil {
			res[i].Error = err.Error()
			if errors.Is(err, redmine.ErrAuth) {
				// Key bị thu hồi giữa chừng: dừng, các ngày còn lại sẽ lỗi như nhau.
				for j := i + 1; j < len(entries); j++ {
					res[j] = BulkResult{SpentOn: entries[j].SpentOn, Error: err.Error()}
				}
				break
			}
			continue
		}
		ok++
	}
	s.note("info", "redmine", "log nhiều ngày cho %s: thành công %d/%d", target(entries[0]), ok, len(entries))
	return res, nil
}

func target(e redmine.NewTimeEntry) string {
	if e.IssueID > 0 {
		return "task #" + strconv.Itoa(e.IssueID)
	}
	return "project #" + strconv.Itoa(e.ProjectID)
}

// UpdateTimeEntry sửa time entry id: ngày, giờ, activity, category, ghi chú. Task và project giữ nguyên
// (IssueID và ProjectID của in bị bỏ qua).
func (s *Service) UpdateTimeEntry(id int, in TimeEntryInput) error {
	if id <= 0 {
		return Errorf("time entry không hợp lệ")
	}
	c, err := s.redmineClient()
	if err != nil {
		return err
	}
	cat, err := s.RedmineCategory()
	if err != nil {
		return err
	}
	var e redmine.NewTimeEntry
	if err := fillEntry(&e, in, cat); err != nil {
		return err
	}
	if err := c.UpdateTimeEntry(id, e); err != nil {
		err = entryErr(err)
		s.note("warn", "redmine", "sửa time entry #%d lỗi: %v", id, err)
		return err
	}
	s.note("info", "redmine", "đã sửa time entry #%d: %gh ngày %s", id, e.Hours, e.SpentOn)
	return nil
}

// DeleteTimeEntry xoá time entry id.
func (s *Service) DeleteTimeEntry(id int) error {
	if id <= 0 {
		return Errorf("time entry không hợp lệ")
	}
	c, err := s.redmineClient()
	if err != nil {
		return err
	}
	if err := c.DeleteTimeEntry(id); err != nil {
		err = entryErr(err)
		s.note("warn", "redmine", "xoá time entry #%d lỗi: %v", id, err)
		return err
	}
	s.note("info", "redmine", "đã xoá time entry #%d", id)
	return nil
}

// entryErr đổi lỗi 404 và 403 của Redmine khi sửa hoặc xoá time entry thành thông báo dễ hiểu.
func entryErr(err error) error {
	var re *redmine.Error
	if errors.As(err, &re) {
		switch re.Status {
		case 404:
			return Errorf("không tìm thấy time entry, có thể đã bị xoá")
		case 403:
			return Errorf("Redmine không cho sửa time entry này (không có quyền hoặc kỳ log time đã khoá)")
		}
	}
	return err
}

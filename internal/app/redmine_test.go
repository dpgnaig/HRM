package app

import (
	"errors"
	"strings"
	"testing"
	"time"

	"hrmgo/internal/redmine"
	"hrmgo/internal/redmine/fakeredmine"
	"hrmgo/internal/store"
)

func withRedmine(t *testing.T) (*Service, *fakeredmine.Server) {
	t.Helper()
	s := newSvc(t, Options{})
	f := fakeredmine.New(t)
	if _, err := s.SetRedmine(f.URL, fakeredmine.GoodKey); err != nil {
		t.Fatal(err)
	}
	return s, f
}

func TestSetRedmineVerifiesAndStoresEncrypted(t *testing.T) {
	s := newSvc(t, Options{})
	f := fakeredmine.New(t)

	if st := s.RedmineState(); st.Configured || st.URL != DefaultRedmineURL {
		t.Fatalf("mới cài: %+v", st)
	}
	if _, err := s.SetRedmine(f.URL, "key-sai"); err == nil || !strings.Contains(err.Error(), "từ chối API key") {
		t.Fatalf("key sai phải bị từ chối: %v", err)
	}
	if s.RedmineConfigured() {
		t.Fatal("key sai không được lưu")
	}
	if _, err := s.SetRedmine("khong-phai-url", fakeredmine.GoodKey); err == nil {
		t.Fatal("URL sai phải bị từ chối")
	}
	if _, err := s.SetRedmine(f.URL, "có khoảng trắng"); err == nil {
		t.Fatal("key có khoảng trắng phải bị từ chối")
	}

	s.last = map[string]time.Time{}
	user, err := s.SetRedmine(f.URL+"/", "  "+fakeredmine.GoodKey+"  ")
	if err != nil || user != "Giang Pho" {
		t.Fatalf("SetRedmine = %q, %v", user, err)
	}
	st := s.RedmineState()
	if !st.Configured || st.URL != f.URL || st.User != "Giang Pho" || st.KeyHint != "••••6789" {
		t.Fatalf("state = %+v", st)
	}
	// API key không được nằm ở dạng rõ trong bảng settings.
	if raw, ok := s.st.Get(kRedmineKey); !ok || raw == "" || strings.Contains(raw, fakeredmine.GoodKey) {
		t.Fatalf("API key phải được lưu dạng mã hoá, giá trị thô = %q", raw)
	}
	// Các event ghi lại không được chứa key.
	evs, _ := s.Events(store.EventQuery{})
	for _, e := range evs {
		if strings.Contains(e.Message, fakeredmine.GoodKey) {
			t.Fatalf("event làm lộ API key: %q", e.Message)
		}
	}
}

func TestSetRedmineKeepKeyOnlyForSameURL(t *testing.T) {
	s, f := withRedmine(t)
	s.last = map[string]time.Time{} // bỏ qua giới hạn tốc độ giữa các lần gọi trong test
	// Bỏ trống key và giữ nguyên địa chỉ: dùng lại key đã lưu.
	if _, err := s.SetRedmine(f.URL, ""); err != nil {
		t.Fatalf("giữ key cũ: %v", err)
	}
	s.last = map[string]time.Time{}
	// Đổi địa chỉ mà không nhập key mới: không được gửi key cũ sang máy chủ khác.
	other := fakeredmine.New(t)
	if _, err := s.SetRedmine(other.URL, ""); err == nil {
		t.Fatal("đổi địa chỉ phải nhập lại key")
	}
	if n := len(other.Requests()); n != 0 {
		t.Fatalf("máy chủ khác đã nhận %d request, key cũ bị gửi đi", n)
	}
	if s.RedmineState().URL != f.URL {
		t.Fatal("địa chỉ không được đổi khi thất bại")
	}
}

func TestRedmineWithoutConfig(t *testing.T) {
	s := newSvc(t, Options{})
	if _, err := s.RedmineProjects(); !errors.Is(err, ErrNoRedmine) {
		t.Fatalf("Projects: %v", err)
	}
	if _, err := s.RedmineIssues(0, "open", true); !errors.Is(err, ErrNoRedmine) {
		t.Fatalf("Issues: %v", err)
	}
	if _, err := s.LogTime(TimeEntryInput{IssueID: 1, SpentOn: "2026-12-07", Hours: 1, ActivityID: 1}); !errors.Is(err, ErrNoRedmine) {
		t.Fatalf("LogTime: %v", err)
	}
	if err := s.FinishSetup(); err == nil {
		t.Fatal("chưa tạo mật khẩu")
	}
	s.SetupPassword("", "mat-khau-tot-1")
	if err := s.FinishSetup(); err == nil || !strings.Contains(err.Error(), "Redmine") {
		t.Fatalf("chưa có API key Redmine thì không hoàn tất được: %v", err)
	}
}

func TestClearRedmine(t *testing.T) {
	s, _ := withRedmine(t)
	if _, err := s.RedmineCategory(); err != nil {
		t.Fatal(err)
	}
	if err := s.ClearRedmine(); err != nil {
		t.Fatal(err)
	}
	if st := s.RedmineState(); st.Configured || st.User != "" || st.URL != DefaultRedmineURL {
		t.Fatalf("sau khi xoá: %+v", st)
	}
	if _, err := s.RedmineCategory(); !errors.Is(err, ErrNoRedmine) {
		t.Fatalf("cache category phải bị xoá cùng key, được %v", err)
	}
}

func TestIssuesStatusIsSanitized(t *testing.T) {
	s, f := withRedmine(t)
	if _, err := s.RedmineIssues(0, "open&project_id=1", false); err != nil {
		t.Fatal(err)
	}
	if q := f.Requests()[len(f.Requests())-1]; !strings.Contains(q, "status_id=open") || strings.Contains(q, "project_id=1") {
		t.Fatalf("status lạ phải về open, query = %q", q)
	}
	for _, ok := range []string{"open", "closed", "*", "12"} {
		if !validStatus(ok) {
			t.Errorf("validStatus(%q) = false", ok)
		}
	}
	for _, bad := range []string{"", "x", "1a", "-1"} {
		if validStatus(bad) {
			t.Errorf("validStatus(%q) = true", bad)
		}
	}
}

func TestBuildEntryValidation(t *testing.T) {
	cat := &redmine.CategoryField{ID: 33, Name: "Activity_Category", Options: []string{"Dev", "Test"}}
	ok := TimeEntryInput{IssueID: 5, SpentOn: "2026-12-07", Hours: 8, ActivityID: 9, Category: "Dev"}
	if e, err := buildEntry(ok, cat); err != nil || e.IssueID != 5 || e.CategoryFieldID != 33 || e.Category != "Dev" {
		t.Fatalf("hợp lệ: %+v, %v", e, err)
	}
	if e, err := buildEntry(TimeEntryInput{ProjectID: 3, SpentOn: "2026-12-07", Hours: 0.25, ActivityID: 9}, nil); err != nil || e.ProjectID != 3 || e.IssueID != 0 {
		t.Fatalf("log vào project: %+v, %v", e, err)
	}
	long := ok
	long.Comments = strings.Repeat("ế", 2000)
	if e, _ := buildEntry(long, cat); len([]rune(e.Comments)) != 1024 {
		t.Fatalf("comment phải cắt còn 1024 ký tự, được %d", len([]rune(e.Comments)))
	}

	bad := map[string]func(*TimeEntryInput){
		"không task/project": func(i *TimeEntryInput) { i.IssueID = 0 },
		"ngày sai":           func(i *TimeEntryInput) { i.SpentOn = "07/12/2026" },
		"0 giờ":              func(i *TimeEntryInput) { i.Hours = 0 },
		"âm giờ":             func(i *TimeEntryInput) { i.Hours = -1 },
		"quá 24 giờ":         func(i *TimeEntryInput) { i.Hours = 24.5 },
		"thiếu activity":     func(i *TimeEntryInput) { i.ActivityID = 0 },
		"thiếu category":     func(i *TimeEntryInput) { i.Category = "" },
		"category lạ":        func(i *TimeEntryInput) { i.Category = "Hack" },
	}
	for name, mutate := range bad {
		in := ok
		mutate(&in)
		if _, err := buildEntry(in, cat); err == nil {
			t.Errorf("%s: phải bị từ chối", name)
		} else if _, isUser := IsUserError(err); !isUser {
			t.Errorf("%s: lỗi phải là UserError, được %T", name, err)
		}
	}
	// Redmine không có field category thì không bắt buộc.
	in := ok
	in.Category = ""
	if _, err := buildEntry(in, nil); err != nil {
		t.Errorf("không có field category: %v", err)
	}
}

func TestLogTimeSingleAndBulk(t *testing.T) {
	s, f := withRedmine(t)
	// Fake không cho đọc custom_fields.json nên category lấy từ time entry đã có: Dev, Test.
	cat, err := s.RedmineCategory()
	if err != nil || cat == nil || len(cat.Options) != 2 {
		t.Fatalf("category = %+v, %v", cat, err)
	}
	in := TimeEntryInput{IssueID: 100, SpentOn: "2026-12-07", Hours: 8, ActivityID: 9, Category: "Dev"}
	id, err := s.LogTime(in)
	if err != nil || id != 501 {
		t.Fatalf("LogTime = %d, %v", id, err)
	}
	if _, err := s.LogTime(TimeEntryInput{IssueID: 100, SpentOn: "2026-12-07", Hours: 8, ActivityID: 9}); err == nil {
		t.Fatal("thiếu category phải bị từ chối, không gửi lên Redmine")
	}
	if n := len(f.CreatedEntries()); n != 1 {
		t.Fatalf("đã tạo %d entry, muốn 1", n)
	}

	// Log nhiều ngày: một ngày bị Redmine từ chối, các ngày khác vẫn thành công.
	f.FailDate = "2026-12-09"
	days := []string{"2026-12-08", "2026-12-09", "2026-12-10"}
	var ins []TimeEntryInput
	for _, d := range days {
		x := in
		x.SpentOn = d
		ins = append(ins, x)
	}
	res, err := s.LogTimeBulk(ins)
	if err != nil || len(res) != 3 {
		t.Fatalf("Bulk = %+v, %v", res, err)
	}
	if !res[0].OK || res[1].OK || !res[2].OK || !strings.Contains(res[1].Error, "Spent on is invalid") || res[0].SpentOn != "2026-12-08" {
		t.Fatalf("kết quả từng ngày sai: %+v", res)
	}
	if n := len(f.CreatedEntries()); n != 3 {
		t.Fatalf("tổng entry = %d, muốn 3", n)
	}
}

func TestBulkValidatesEverythingBeforeSending(t *testing.T) {
	s, f := withRedmine(t)
	good := TimeEntryInput{IssueID: 100, SpentOn: "2026-12-07", Hours: 8, ActivityID: 9, Category: "Dev"}
	bad := good
	bad.Hours = 99
	if _, err := s.LogTimeBulk([]TimeEntryInput{good, bad}); err == nil {
		t.Fatal("một ngày sai thì cả lô bị từ chối")
	}
	if n := len(f.CreatedEntries()); n != 0 {
		t.Fatalf("không được gửi gì khi có ngày sai, đã tạo %d", n)
	}
	if _, err := s.LogTimeBulk(nil); err == nil {
		t.Fatal("lô rỗng phải bị từ chối")
	}
	if _, err := s.LogTimeBulk(make([]TimeEntryInput, MaxBulk+1)); err == nil {
		t.Fatal("quá giới hạn phải bị từ chối")
	}
}

func TestBulkStopsWhenKeyRevoked(t *testing.T) {
	s, f := withRedmine(t)
	if _, err := s.RedmineCategory(); err != nil { // nạp cache trước khi thu hồi key
		t.Fatal(err)
	}
	f.Revoke()
	in := TimeEntryInput{IssueID: 100, SpentOn: "2026-12-07", Hours: 8, ActivityID: 9, Category: "Dev"}
	b := in
	b.SpentOn = "2026-12-08"
	before := len(f.Requests())
	res, err := s.LogTimeBulk([]TimeEntryInput{in, b})
	if err != nil || len(res) != 2 || res[0].OK || res[1].OK {
		t.Fatalf("kết quả khi key bị thu hồi: %+v, %v", res, err)
	}
	if sent := len(f.Requests()) - before; sent != 1 {
		t.Fatalf("phải dừng ngay sau lỗi xác thực đầu tiên, đã gửi %d request", sent)
	}
	if _, err := s.LogTime(in); !errors.Is(err, redmine.ErrAuth) {
		t.Fatalf("LogTime khi key bị thu hồi: %v", err)
	}
}

func TestResetClearsRedmine(t *testing.T) {
	s, _ := withRedmine(t)
	s.SetupPassword("", "mat-khau-tot-1")
	if err := s.Reset("mat-khau-tot-1"); err != nil {
		t.Fatal(err)
	}
	if s.RedmineConfigured() {
		t.Fatal("reset phải xoá API key Redmine")
	}
}

func TestSetRedmineIsRateLimited(t *testing.T) {
	s := newSvc(t, Options{})
	f := fakeredmine.New(t)
	s.SetRedmine(f.URL, "sai")
	if _, err := s.SetRedmine(f.URL, fakeredmine.GoodKey); err == nil || !strings.Contains(err.Error(), "quá nhanh") {
		t.Fatalf("lần thử liền sau phải bị giới hạn tốc độ: %v", err)
	}
}

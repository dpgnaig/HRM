package redmine

import (
	"errors"
	"reflect"
	"strings"
	"testing"

	"hrmgo/internal/redmine/fakeredmine"
)

func newClient(t *testing.T) (*Client, *fakeredmine.Server) {
	f := fakeredmine.New(t)
	return &Client{BaseURL: f.URL, Key: fakeredmine.GoodKey}, f
}

func TestNormalizeURL(t *testing.T) {
	for in, want := range map[string]string{
		"https://redmines.example.com":      "https://redmines.example.com",
		"  https://redmines.example.com/  ": "https://redmines.example.com",
		"http://127.0.0.1:3000/redmine/":    "http://127.0.0.1:3000/redmine",
	} {
		if got, err := NormalizeURL(in); err != nil || got != want {
			t.Errorf("NormalizeURL(%q) = %q, %v; want %q", in, got, err, want)
		}
	}
	for _, bad := range []string{"", "redmines.example.com", "ftp://x.com", "javascript:alert(1)", "https://", "https://u:p@x.com", "https://x.com?a=1", "https://x.com#f"} {
		if got, err := NormalizeURL(bad); err == nil {
			t.Errorf("NormalizeURL(%q) = %q, phải báo lỗi", bad, got)
		}
	}
}

func TestMeAndAuthError(t *testing.T) {
	c, _ := newClient(t)
	u, err := c.Me()
	if err != nil || u.FullName() != "Giang Pho" || u.Login != "gpd" {
		t.Fatalf("Me = %+v, %v", u, err)
	}
	bad := &Client{BaseURL: c.BaseURL, Key: "sai"}
	if _, err := bad.Me(); !errors.Is(err, ErrAuth) {
		t.Fatalf("key sai phải ErrAuth, được %v", err)
	}
}

func TestPaginationReadsEveryPage(t *testing.T) {
	c, f := newClient(t)
	ps, err := c.Projects()
	if err != nil || len(ps) != 250 || ps[249].ID != 250 {
		t.Fatalf("Projects = %d phần tử, %v", len(ps), err)
	}
	pages := 0
	for _, q := range f.Requests() {
		if strings.HasPrefix(q, "GET /projects.json") {
			pages++
		}
	}
	if pages != 3 {
		t.Fatalf("đọc %d trang, muốn 3 (100+100+50)", pages)
	}
}

func TestIssuesQuery(t *testing.T) {
	c, f := newClient(t)
	is, err := c.Issues(5, "open", true)
	if err != nil || len(is) != 3 || is[0].Subject != "Task 0" || *is[0].SpentHours != 2.5 {
		t.Fatalf("Issues = %+v, %v", is, err)
	}
	q := f.Requests()[0]
	for _, want := range []string{"project_id=5", "status_id=open", "assigned_to_id=me", "sort=updated_on%3Adesc"} {
		if !strings.Contains(q, want) {
			t.Errorf("query %q thiếu %q", q, want)
		}
	}
	f.Queries = nil
	c.Issues(0, "*", false)
	if q := f.Requests()[0]; strings.Contains(q, "project_id") || strings.Contains(q, "assigned_to_id") {
		t.Errorf("không lọc thì không được gửi project_id/assigned_to_id: %q", q)
	}
}

func TestProjectActivitiesFallsBackToGlobal(t *testing.T) {
	c, _ := newClient(t)
	own, err := c.ProjectActivities(1)
	if err != nil || len(own) != 1 || own[0].Name != "Development" || !own[0].IsDefault {
		t.Fatalf("project 1 = %+v, %v", own, err)
	}
	global, err := c.ProjectActivities(2)
	if err != nil || len(global) != 2 || global[0].Name != "Design" {
		t.Fatalf("project 2 phải dùng danh sách chung, được %+v, %v", global, err)
	}
}

func TestCategoryFieldFallsBackWhenForbidden(t *testing.T) {
	c, f := newClient(t)
	got, err := c.CategoryField("Activity_Category")
	want := &CategoryField{ID: 33, Name: "Activity_Category", Options: []string{"Dev", "Test"}}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("khi 403, CategoryField = %+v, %v; want %+v", got, err, want)
	}
	if none, err := c.CategoryField("Khong_Co"); err != nil || none != nil {
		t.Fatalf("field không tồn tại phải nil, được %+v, %v", none, err)
	}

	f.AllowCustomFields = true
	got, err = c.CategoryField("Activity_Category")
	want = &CategoryField{ID: 33, Name: "Activity_Category", Options: []string{"Zeta", "Alpha"}}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Fatalf("khi được phép, CategoryField = %+v, %v; want %+v (giữ thứ tự Redmine)", got, err, want)
	}
}

func TestCreateTimeEntryPayload(t *testing.T) {
	c, f := newClient(t)
	id, err := c.CreateTimeEntry(NewTimeEntry{IssueID: 100, SpentOn: "2026-12-07", Hours: 7.5, ActivityID: 9, Comments: "x", CategoryFieldID: 33, Category: "Dev"})
	if err != nil || id != 501 {
		t.Fatalf("CreateTimeEntry = %d, %v", id, err)
	}
	if _, err := c.CreateTimeEntry(NewTimeEntry{ProjectID: 4, SpentOn: "2026-12-08", Hours: 1, ActivityID: 9}); err != nil {
		t.Fatal(err)
	}
	got := f.CreatedEntries()
	if got[0]["issue_id"] != float64(100) || got[0]["project_id"] != nil || got[0]["hours"] != 7.5 || got[0]["activity_id"] != float64(9) {
		t.Errorf("entry theo task = %v", got[0])
	}
	cf, _ := got[0]["custom_fields"].([]any)
	if len(cf) != 1 || cf[0].(map[string]any)["id"] != float64(33) || cf[0].(map[string]any)["value"] != "Dev" {
		t.Errorf("custom_fields = %v", got[0]["custom_fields"])
	}
	if got[1]["project_id"] != float64(4) || got[1]["issue_id"] != nil || got[1]["custom_fields"] != nil {
		t.Errorf("entry theo project (không có category) = %v", got[1])
	}

	f.FailDate = "2026-12-09"
	_, err = c.CreateTimeEntry(NewTimeEntry{IssueID: 100, SpentOn: "2026-12-09", Hours: 1, ActivityID: 9})
	var re *Error
	if !errors.As(err, &re) || re.Status != 422 || re.Msg != "Spent on is invalid; Hours is too high" {
		t.Fatalf("lỗi 422 phải gộp các thông báo của Redmine, được %v", err)
	}
}

func TestRedirectIsNotFollowed(t *testing.T) {
	f := fakeredmine.New(t)
	c := &Client{BaseURL: f.URL + "/redirect", Key: fakeredmine.GoodKey}
	_, err := c.Me()
	var re *Error
	if !errors.As(err, &re) || re.Status != 302 || !strings.Contains(re.Msg, "chuyển hướng") {
		t.Fatalf("redirect phải thành lỗi, không được theo (sẽ làm lộ API key): %v", err)
	}
	for _, q := range f.Requests() {
		if strings.Contains(q, "evil") {
			t.Fatal("đã theo redirect")
		}
	}
}

func TestConnectionError(t *testing.T) {
	c := &Client{BaseURL: "http://127.0.0.1:1", Key: "k"}
	if _, err := c.Me(); err == nil || !strings.Contains(err.Error(), "không kết nối được Redmine") {
		t.Fatalf("lỗi kết nối: %v", err)
	}
}

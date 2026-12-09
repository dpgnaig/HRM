package remote

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"hrmgo/internal/redmine/fakeredmine"
)

func TestNormLeave(t *testing.T) {
	cases := map[string]string{
		"":          "",
		"-":         "",
		"0 hours":   "",
		"0 Hours":   "",
		"0":         "",
		"0.0 h":     "",
		"0,00 giờ":  "",
		"0 days":    "",
		" 0 hours ": "",
		"8 hours":   "8 hours",
		"0.5 hours": "0.5 hours",
		"4 hours":   "4 hours",
		"1 day":     "1 day",
	}
	for in, want := range cases {
		if got := normLeave(in); got != want {
			t.Errorf("normLeave(%q) = %q, muốn %q", in, got, want)
		}
	}
}

// withRedmineAgent tạo agent có Redmine giả đã cấu hình.
func withRedmineAgent(t *testing.T) (*Agent, *fakeredmine.Server) {
	t.Helper()
	svc, _ := newSvc(t)
	f := fakeredmine.New(t)
	if _, err := svc.SetRedmine(f.URL, fakeredmine.GoodKey); err != nil {
		t.Fatal(err)
	}
	return New(svc), f
}

func TestSnapshotRedmineAbsentWithoutConfig(t *testing.T) {
	svc, _ := newSvc(t)
	a := New(svc)
	snap := a.buildSnapshot()
	if snap.Redmine != nil {
		t.Fatalf("chưa cấu hình Redmine mà snapshot vẫn có khối redmine: %+v", snap.Redmine)
	}
}

func TestSnapshotIncludesRedmineEvenWhenHRMFails(t *testing.T) {
	a, _ := withRedmineAgent(t)
	snap := a.buildSnapshot()
	if snap.OK {
		t.Fatal("không có cookie HRM mà snapshot báo OK")
	}
	rm := snap.Redmine
	if rm == nil {
		t.Fatal("thiếu khối redmine")
	}
	if rm.Error != "" {
		t.Fatalf("lỗi Redmine: %s", rm.Error)
	}
	if len(rm.Entries) == 0 || len(rm.Tasks) == 0 {
		t.Fatalf("thiếu entry hoặc task: %d entry, %d task", len(rm.Entries), len(rm.Tasks))
	}
	if len(rm.Tasks) > maxTasks || len(rm.Entries) > maxEntries {
		t.Fatalf("vượt giới hạn: %d task, %d entry", len(rm.Tasks), len(rm.Entries))
	}
	from, to := monthBounds(time.Now())
	if rm.From != from || rm.To != to {
		t.Fatalf("khoảng ngày %s..%s, muốn %s..%s", rm.From, rm.To, from, to)
	}
	// Lần chụp thứ hai trong rmTTL dùng lại cache, không gọi Redmine nữa.
	if again := a.redmineSnapshot(time.Now()); again != rm {
		t.Fatal("lần chụp thứ hai không dùng cache")
	}
}

func TestExecLogTimeCreatesEntryWithDefaultActivity(t *testing.T) {
	a, f := withRedmineAgent(t)
	cat, err := a.svc.RedmineCategory()
	if err != nil {
		t.Fatal(err)
	}
	category := ""
	if cat != nil && len(cat.Options) > 0 {
		category = cat.Options[0]
	}
	day := time.Now().Format("2006-01-02")
	r := a.exec(cmd("l1", "logtime", map[string]any{
		"issueId": 100, "projectId": 1, "spentOn": day, "hours": 2.5, "category": category, "comments": "  review  ",
	}))
	if !r.OK {
		t.Fatalf("log time lỗi: %s", r.Message)
	}
	if !strings.Contains(r.Message, "2.5h") || !strings.Contains(r.Message, "task #100") {
		t.Fatalf("thông báo chưa đúng: %s", r.Message)
	}
	if len(f.Created) != 1 {
		t.Fatalf("muốn 1 time entry được tạo, có %d", len(f.Created))
	}
	if act := fmt.Sprint(f.Created[0]["activity_id"]); act == "0" || act == "<nil>" {
		t.Fatalf("không chọn activity mặc định: %v", f.Created[0])
	}
	if c := fmt.Sprint(f.Created[0]["comments"]); c != "review" {
		t.Fatalf("ghi chú chưa được cắt khoảng trắng: %q", c)
	}
	if !a.rm.at.IsZero() {
		t.Fatal("log xong không làm mới cache Redmine")
	}
}

func TestExecLogTimeRejectsBadInput(t *testing.T) {
	a, f := withRedmineAgent(t)
	now := time.Now()
	day := now.Format("2006-01-02")
	other := now.AddDate(0, -2, 0).Format("2006-01-02")
	bad := []map[string]any{
		{"issueId": 100, "spentOn": day, "hours": 1},                    // thiếu project
		{"issueId": 100, "projectId": 1, "spentOn": other, "hours": 1},  // ngoài tháng này
		{"issueId": 100, "projectId": 1, "spentOn": day, "hours": 0},    // giờ không hợp lệ
		{"issueId": 100, "projectId": 1, "spentOn": day, "hours": 25},   // quá 24 giờ
		{"issueId": -1, "projectId": 1, "spentOn": day, "hours": 1},     // task âm
		{"issueId": 100, "projectId": 1, "spentOn": "9/12", "hours": 1}, // sai định dạng ngày
	}
	for i, p := range bad {
		if r := a.exec(cmd(fmt.Sprintf("b%d", i), "logtime", p)); r.OK || r.Message == "" {
			t.Errorf("payload %v phải bị từ chối, nhận %+v", p, r)
		}
	}
	if r := a.exec(Command{ID: "b-raw", Action: "logtime", At: now.UnixMilli(), Payload: []byte(`"x"`)}); r.OK {
		t.Error("payload không phải object phải bị từ chối")
	}
	if len(f.Created) != 0 {
		t.Fatalf("không được tạo time entry nào, đã tạo %d", len(f.Created))
	}
}

func TestExecLogTimeDeleteOnlyOwnEntriesThisMonth(t *testing.T) {
	a, f := withRedmineAgent(t)
	// Entry không có trong danh sách của mình tháng này: từ chối, không gửi DELETE.
	if r := a.exec(cmd("d1", "logtime.delete", map[string]any{"id": 12345})); r.OK {
		t.Fatalf("xoá entry lạ phải bị từ chối: %+v", r)
	}
	if r := a.exec(cmd("d2", "logtime.delete", map[string]any{"id": 0})); r.OK {
		t.Fatal("id 0 phải bị từ chối")
	}
	if len(f.Deleted) != 0 {
		t.Fatalf("đã gửi DELETE ngoài ý muốn: %v", f.Deleted)
	}
	r := a.exec(cmd("d3", "logtime.delete", map[string]any{"id": 1}))
	if !r.OK || !strings.Contains(r.Message, "#1") {
		t.Fatalf("xoá entry của mình lỗi: %+v", r)
	}
	if len(f.Deleted) != 1 || f.Deleted[0] != 1 {
		t.Fatalf("DELETE chưa đúng: %v", f.Deleted)
	}
}

func TestExecLogTimeWithoutRedmine(t *testing.T) {
	svc, _ := newSvc(t)
	a := New(svc)
	day := time.Now().Format("2006-01-02")
	if r := a.exec(cmd("n1", "logtime", map[string]any{"projectId": 1, "spentOn": day, "hours": 1})); r.OK || !strings.Contains(r.Message, "Redmine") {
		t.Fatalf("chưa cấu hình Redmine phải báo lỗi rõ: %+v", r)
	}
	if r := a.exec(cmd("n2", "logtime.delete", map[string]any{"id": 1})); r.OK || !strings.Contains(r.Message, "Redmine") {
		t.Fatalf("chưa cấu hình Redmine phải báo lỗi rõ: %+v", r)
	}
}

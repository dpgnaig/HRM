package report

import (
	"bytes"
	"fmt"
	"image/png"
	"os"
	"path/filepath"
	"testing"
	"time"

	"hrmgo/internal/sysinfo"
)

var now = time.Date(2026, 12, 8, 9, 58, 14, 0, time.Local)

// save ghi ảnh ra thư mục HRMGO_REPORT_DIR (nếu đặt) để xem bằng mắt, và luôn kiểm tra ảnh giải mã được.
func save(t *testing.T, name string, b []byte, err error) {
	t.Helper()
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}
	img, derr := png.Decode(bytes.NewReader(b))
	if derr != nil {
		t.Fatalf("%s: PNG hỏng: %v", name, derr)
	}
	if bd := img.Bounds(); bd.Dx() != W || bd.Dy() < 200 || bd.Dy() > 9000 {
		t.Errorf("%s: kích thước lạ %v", name, bd)
	}
	if dir := os.Getenv("HRMGO_REPORT_DIR"); dir != "" {
		_ = os.MkdirAll(dir, 0o755)
		if werr := os.WriteFile(filepath.Join(dir, name+".png"), b, 0o644); werr != nil {
			t.Fatal(werr)
		}
	}
}

func sampleDay() Day {
	return Day{
		Name: "Pho Duc Giang", Now: now, WorkStart: "08:30", CheckIn: "08:39:40",
		CanCheckIn: false, CanCheckOut: true,
		Late: EvalLate("08:30", "", "08:39:40"),
	}
}

func sampleMachine() *sysinfo.Info {
	return &sysinfo.Info{CPUPercent: 37.5, MemTotal: 16 << 30, MemUsed: 9 << 30, MemPercent: 56.3,
		Battery: &sysinfo.Battery{Percent: 82, Charging: true, PluggedIn: true}}
}

func sampleSession() Session {
	last := now.Add(-80 * time.Second)
	next := now.Add(40 * time.Second)
	return Session{HasCookie: true, Alive: true, Now: now, Since: now.Add(-5 * time.Hour), Interval: "2m0s", LastOK: &last, NextPing: &next}
}

func TestStatusStates(t *testing.T) {
	d := sampleDay()
	b, err := Status(d, sampleMachine(), sampleSession())
	save(t, "status_late_in", b, err)

	d.Out, d.CanCheckOut = "18:05:00", false
	d.Note = "Nghỉ phép 08:30-12:00"
	b, err = Status(d, nil, Session{HasCookie: true, Alive: false, Now: now, Hint: "đăng nhập lại HRM rồi gửi /cookie"})
	save(t, "status_done_expired", b, err)

	b, err = Status(Day{Now: now, CanCheckIn: true}, sampleMachine(), Session{Now: now})
	save(t, "status_empty", b, err)
}

func TestEvalLate(t *testing.T) {
	cases := []struct {
		start, eff, in string
		late           bool
		min            int
	}{
		{"08:30", "", "08:30:59", false, 0},
		{"08:30", "", "08:31:00", true, 1},
		{"08:30", "", "08:39:40", true, 9},
		{"08:30", "10:00", "09:45:00", false, 0},
		{"", "", "08:45:00", false, 0},
	}
	for _, c := range cases {
		got := EvalLate(c.start, c.eff, c.in)
		if got.Late != c.late || got.Minutes != c.min {
			t.Errorf("EvalLate(%q,%q,%q) = %+v, muốn late=%v min=%d", c.start, c.eff, c.in, got, c.late, c.min)
		}
	}
	if EvalLate("", "", "08:00").Known {
		t.Error("thiếu giờ vào làm thì không được Known")
	}
}

func TestFmtDur(t *testing.T) {
	for in, want := range map[time.Duration]string{
		45 * time.Second:              "45 giây",
		9 * time.Minute:               "9 phút",
		2*time.Minute + 5*time.Second: "2 phút 5 giây",
		5*time.Hour + 12*time.Minute:  "5 giờ 12 phút",
		2 * time.Hour:                 "2 giờ",
	} {
		if got := FmtDur(in); got != want {
			t.Errorf("FmtDur(%v) = %q, muốn %q", in, got, want)
		}
	}
}

func TestScreens(t *testing.T) {
	d := sampleDay()
	d.Out, d.CanCheckOut = "18:05:00", false
	b, err := ActionResult(Action{Kind: "checkout", OK: true, At: now, Before: "Đã check-in, chưa check-out", After: "Đã check-out hoặc chưa tới giờ chấm công", Day: d})
	save(t, "action_checkout", b, err)

	d2 := sampleDay()
	b, err = ActionResult(Action{Kind: "checkin", OK: true, At: now, Before: "Chưa check-in", After: "Đã check-in, chưa check-out", Day: d2})
	save(t, "action_checkin_late", b, err)

	b, err = ActionResult(Action{Kind: "checkin", OK: false, At: now, Before: "Chưa check-in", After: "Chưa check-in", Day: Day{Now: now, CanCheckIn: true}})
	save(t, "action_notrecorded", b, err)

	var rows []LogRow
	for i := 0; i < 45; i++ {
		day := now.AddDate(0, 0, -i)
		r := LogRow{Date: day.Format("2006-01-02"), In: "08:25:10", Out: "18:02:00", StatusIn: "On time"}
		switch i % 7 {
		case 1:
			r.In = "08:47:30"
		case 3:
			r.Out = ""
		case 4:
			r.In, r.Out, r.Leave = "", "", "8 hours"
		}
		rows = append(rows, r)
	}
	pages, err := Logs(LogsData{From: "2026-10-25", To: "2026-12-08", Rows: rows, WorkStart: "08:30", Now: now})
	if err != nil || len(pages) != 3 {
		t.Fatalf("Logs: %v, %d trang", err, len(pages))
	}
	for i, p := range pages {
		save(t, fmt.Sprintf("logs_%d", i+1), p, nil)
	}
	pages, err = Logs(LogsData{From: "2026-12-01", To: "2026-12-08", Now: now})
	if err != nil || len(pages) != 1 {
		t.Fatalf("Logs rỗng: %v, %d trang", err, len(pages))
	}
	save(t, "logs_empty", pages[0], nil)

	b, err = SessionCheck(sampleSession())
	save(t, "session_alive", b, err)
	exp := now.Add(-time.Hour)
	b, err = SessionCheck(Session{HasCookie: true, Now: now, Since: now.Add(-9 * time.Hour), ExpiredAt: &exp, Interval: "2m0s", Hint: "đăng nhập lại HRM rồi gửi /cookie", LastError: "10:01:02 timeout"})
	save(t, "session_expired", b, err)

	b, err = Help(now)
	save(t, "help", b, err)
	b, err = Alert(AlertData{Tone: "error", Title: "Session HRM đã hết hạn", Detail: "HRM từ chối cookie hiện tại nên không thể chấm công hay lấy nhật ký.", Steps: []string{"Đăng nhập lại HRM bằng Google trên trình duyệt", "Sao chép cookie rồi gửi /cookie <cookie> cho bot"}, Now: now})
	save(t, "alert_error", b, err)
	b, err = Alert(AlertData{Tone: "ok", Title: "Đã lưu cookie cho Pho Duc Giang", Detail: "Bot đang giữ session cho bạn.", Now: now})
	save(t, "alert_ok", b, err)
}

package hrm

import (
	"strings"
	"testing"
	"time"
)

func TestNormalizeDate(t *testing.T) {
	for in, want := range map[string]string{
		"2026-11-02":      "2026-11-02",
		"03/11/2026":      "2026-11-03",
		"2026/11/04":      "2026-11-04",
		" 05-11-2026 ":    "2026-11-05",
		"không phải ngày": "không phải ngày",
	} {
		if got := NormalizeDate(in); got != want {
			t.Errorf("NormalizeDate(%q) = %q, muốn %q", in, got, want)
		}
	}
}

func TestStatusSummaryAndAllowed(t *testing.T) {
	notYet := &Status{CanCheckIn: true}
	working := &Status{CanCheckOut: true, CheckInTime: "08:01:02"}
	done := &Status{}
	for _, c := range []struct {
		s       *Status
		summary string
	}{{notYet, "Chưa check-in"}, {working, "Đã check-in, chưa check-out"}, {done, "Đã check-out hoặc chưa tới giờ chấm công"}} {
		if c.s.Summary() != c.summary {
			t.Errorf("Summary = %q, muốn %q", c.s.Summary(), c.summary)
		}
	}
	if notYet.Allowed(ActionCheckIn) != nil {
		t.Error("nút Check-In mở thì không được báo lỗi")
	}
	if notYet.Allowed(ActionCheckOut) == nil {
		t.Error("nút Check-Out khoá phải báo lỗi")
	}
	if working.Allowed(ActionCheckIn) == nil {
		t.Error("nút Check-In khoá phải báo lỗi")
	}
	if !done.Done(ActionCheckIn) || notYet.Done(ActionCheckIn) {
		t.Error("Done sai")
	}
}

func TestResultTextWarnsWhenButtonStillOpen(t *testing.T) {
	before := &Status{CanCheckIn: true}
	ok := ResultText(ActionCheckIn, before, &Status{CanCheckOut: true}, time.Now())
	if !strings.HasPrefix(ok, "✅") {
		t.Errorf("thành công phải mở đầu bằng ✅: %q", ok)
	}
	warn := ResultText(ActionCheckIn, before, &Status{CanCheckIn: true}, time.Now())
	if !strings.HasPrefix(warn, "⚠️") {
		t.Errorf("nút vẫn mở phải cảnh báo: %q", warn)
	}
}

func TestFormatLogsFlagsMissingTimes(t *testing.T) {
	out := FormatLogs("2026-11-01", "2026-11-30", []LogEntry{
		{Date: "2026-11-02", In: "08:00", Out: "17:00"},
		{Date: "2026-11-03", In: "08:05", Out: ""},
	})
	if !strings.Contains(out, "Tổng: 2 ngày, thiếu giờ vào/ra: 1 ngày") {
		t.Errorf("thiếu tổng kết: %s", out)
	}
	if strings.Count(out, "⚠️") != 1 {
		t.Errorf("phải đánh dấu đúng một ngày thiếu: %s", out)
	}
}

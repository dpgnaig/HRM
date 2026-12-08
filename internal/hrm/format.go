package hrm

import (
	"fmt"
	"strings"
	"time"
)

// Summary mô tả ngắn gọn tình trạng chấm công dựa trên trạng thái hai nút.
func (s *Status) Summary() string {
	switch {
	case s.CanCheckIn:
		return "Chưa check-in"
	case s.CanCheckOut:
		return "Đã check-in, chưa check-out"
	default:
		return "Đã check-out hoặc chưa tới giờ chấm công"
	}
}

// Text là bản mô tả nhiều dòng của trạng thái, dùng cho console và Telegram.
func (s *Status) Text() string {
	t := s.CheckInTime
	if t == "" {
		t = "(chưa có)"
	}
	return fmt.Sprintf("Tình trạng: %s\nGiờ check-in: %s\nNút Check-In: %s\nNút Check-Out: %s",
		s.Summary(), t, openLocked(s.CanCheckIn), openLocked(s.CanCheckOut))
}

func openLocked(b bool) string {
	if b {
		return "đang mở"
	}
	return "đang khoá"
}

// ResultText tạo thông báo sau khi gửi action, kèm kiểm tra server đã ghi nhận chưa.
func ResultText(action string, before, after *Status, at time.Time) string {
	name := "Check-in"
	if action == ActionCheckOut {
		name = "Check-out"
	}
	when := at.Format("15:04:05 02/01/2006")
	head := fmt.Sprintf("✅ %s thành công lúc %s", name, when)
	if !after.Done(action) {
		head = fmt.Sprintf("⚠️ Đã gửi %s lúc %s nhưng nút vẫn đang mở, hãy kiểm tra lại bằng /status", name, when)
	}
	return fmt.Sprintf("%s\n\nTrước: %s\nSau: %s\n\n%s", head, before.Summary(), after.Summary(), after.Text())
}

// FormatLogs trình bày nhật ký chấm công dạng text, mỗi ngày nhiều dòng.
func FormatLogs(from, to string, es []LogEntry) string {
	var b strings.Builder
	fmt.Fprintf(&b, "📋 Nhật ký chấm công %s → %s\n", from, to)
	if len(es) == 0 {
		b.WriteString("(không có dữ liệu)")
		return b.String()
	}
	missing := 0
	for _, e := range es {
		if blank(e.In) || blank(e.Out) {
			missing++
		}
	}
	fmt.Fprintf(&b, "Tổng: %d ngày, thiếu giờ vào/ra: %d ngày\n\n", len(es), missing)
	for _, e := range es {
		mark := "•"
		if blank(e.In) || blank(e.Out) {
			mark = "⚠️"
		}
		fmt.Fprintf(&b, "%s %s\n   Vào: %s %s\n   Ra: %s %s\n   Nghỉ: %s\n",
			mark, e.Date, show(e.In), paren(e.StatusIn), show(e.Out), paren(e.StatusOut), show(e.Leave))
	}
	return strings.TrimRight(b.String(), "\n")
}

func blank(s string) bool { return s == "" || s == "-" }

func show(s string) string {
	if blank(s) {
		return "-"
	}
	return s
}

func paren(s string) string {
	if blank(s) {
		return ""
	}
	return "(" + s + ")"
}

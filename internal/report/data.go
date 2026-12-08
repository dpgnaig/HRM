package report

import (
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// Late là kết quả so giờ check-in với giờ vào làm.
type Late struct {
	Known   bool // đã biết giờ vào làm và giờ check-in
	Late    bool
	Minutes int  // số phút muộn khi Late
	Excused bool // được miễn nhờ nghỉ phép hoặc ngày lễ
}

// Day là tình trạng chấm công của một ngày (thường là hôm nay).
type Day struct {
	Name, Sub   string // họ tên và dòng phụ (mã nhân viên...)
	Now         time.Time
	WorkStart   string // "HH:MM" hoặc rỗng
	CheckIn     string // "08:39:40" hoặc rỗng
	Out         string // giờ check-out hoặc rỗng
	CanCheckIn  bool
	CanCheckOut bool
	Late        Late
	Note        string // ví dụ "Nghỉ phép 08:30-12:00", "Ngày lễ: Quốc khánh"
	StatusIn    string // trạng thái vào theo HRM (Late, On time...)
	StatusOut   string
}

// Session là trạng thái giữ session HRM.
type Session struct {
	HasCookie bool
	Alive     bool
	Now       time.Time
	Since     time.Time
	Interval  string
	LastOK    *time.Time
	NextPing  *time.Time
	LastError string
	ExpiredAt *time.Time
	Hint      string
}

var reClock = regexp.MustCompile(`(\d{1,2}):(\d{2})(?::(\d{2}))?`)

// ClockMinutes đổi "08:41:22" hoặc "08:41" thành số phút từ 00:00 (có phần lẻ giây).
func ClockMinutes(s string) (float64, bool) {
	m := reClock.FindStringSubmatch(s)
	if m == nil {
		return 0, false
	}
	h, _ := strconv.Atoi(m[1])
	min, _ := strconv.Atoi(m[2])
	sec := 0
	if m[3] != "" {
		sec, _ = strconv.Atoi(m[3])
	}
	if h > 23 || min > 59 {
		return 0, false
	}
	return float64(h*60+min) + float64(sec)/60, true
}

// EvalLate so giờ check-in với giờ vào làm, theo cùng quy tắc của biểu đồ trên web: tính theo phút nguyên,
// muộn khi phút check-in lớn hơn mốc. effective là mốc đã được dời nếu có đơn nghỉ phép bao trùm giờ vào làm (rỗng thì dùng workStart).
func EvalLate(workStart, effective, checkIn string) Late {
	start, ok1 := ClockMinutes(workStart)
	in, ok2 := ClockMinutes(checkIn)
	if !ok1 || !ok2 {
		return Late{}
	}
	limit := start
	if e, ok := ClockMinutes(effective); ok && e > start {
		limit = e
	}
	diff := int(math.Floor(in)) - int(math.Floor(limit))
	l := Late{Known: true, Excused: limit > start}
	if diff > 0 {
		l.Late, l.Minutes = true, diff
	}
	return l
}

// Worked trả về thời gian đã ở công ty: từ giờ vào đến giờ ra, hoặc đến now nếu chưa ra.
func (d Day) Worked() (time.Duration, bool) {
	in, ok := ClockMinutes(d.CheckIn)
	if !ok {
		return 0, false
	}
	end := float64(d.Now.Hour()*60+d.Now.Minute()) + float64(d.Now.Second())/60
	if out, ok := ClockMinutes(d.Out); ok {
		end = out
	}
	if end < in {
		return 0, false
	}
	return time.Duration((end - in) * float64(time.Minute)).Round(time.Minute), true
}

// FmtDur viết khoảng thời gian ngắn gọn bằng tiếng Việt: "5 giờ 12 phút", "9 phút", "45 giây".
func FmtDur(d time.Duration) string {
	if d < 0 {
		d = -d
	}
	d = d.Round(time.Second)
	switch {
	case d < time.Minute:
		return fmt.Sprintf("%d giây", int(d.Seconds()))
	case d < time.Hour:
		m, s := int(d.Minutes()), int(d.Seconds())%60
		if s == 0 || m >= 10 {
			return fmt.Sprintf("%d phút", m)
		}
		return fmt.Sprintf("%d phút %d giây", m, s)
	default:
		h, m := int(d.Hours()), int(d.Minutes())%60
		if m == 0 {
			return fmt.Sprintf("%d giờ", h)
		}
		return fmt.Sprintf("%d giờ %d phút", h, m)
	}
}

// FmtLate viết số phút muộn: "9 phút", "1 giờ 5 phút".
func FmtLate(minutes int) string { return FmtDur(time.Duration(minutes) * time.Minute) }

var weekdays = [...]string{"Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"}
var weekdaysShort = [...]string{"CN", "T2", "T3", "T4", "T5", "T6", "T7"}

func dateVN(t time.Time) string {
	return fmt.Sprintf("%s, %02d/%02d/%d", weekdays[t.Weekday()], t.Day(), int(t.Month()), t.Year())
}

func clockOnly(t time.Time) string { return t.Format("15:04:05") }

func hhmmss(s string) string {
	if m := reClock.FindStringSubmatch(s); m != nil {
		h, _ := strconv.Atoi(m[1])
		sec := m[3]
		if sec == "" {
			sec = "00"
		}
		return fmt.Sprintf("%02d:%s:%s", h, m[2], sec)
	}
	return strings.TrimSpace(s)
}

func blank(s string) bool {
	s = strings.TrimSpace(s)
	return s == "" || s == "-"
}

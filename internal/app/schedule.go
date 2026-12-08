package app

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"hash/fnv"
	"sort"
	"strings"
	"time"

	"hrmgo/internal/hrm"
	"hrmgo/internal/report"
	"hrmgo/internal/store"
)

const kSchedules = "schedules" // JSON mảng Schedule trong bảng settings

// Giới hạn và quy tắc của lịch tự động.
const (
	MaxSchedules  = 10
	MaxJitterMin  = 30
	ScheduleGrace = 10 * time.Minute // quá giờ chạy chừng này thì bỏ lượt, không chạy bù
	scheduleKind  = "schedule"       // loại sự kiện trong nhật ký
)

// Schedule là một lịch tự động check-in hoặc check-out. Days: 1 = thứ Hai ... 7 = Chủ nhật.
type Schedule struct {
	ID      string `json:"id"`
	Action  string `json:"action"` // hrm.ActionCheckIn hoặc hrm.ActionCheckOut
	Time    string `json:"time"`   // HH:MM
	Days    []int  `json:"days"`
	Jitter  int    `json:"jitter"` // phút lệch ngẫu nhiên tối đa sau giờ hẹn
	Enabled bool   `json:"enabled"`
	LastRun string `json:"lastRun,omitempty"` // YYYY-MM-DD của lần xử lý gần nhất
}

// ScheduleInput là dữ liệu người dùng gửi lên. ID rỗng nghĩa là tạo mới.
type ScheduleInput struct {
	ID      string `json:"id"`
	Action  string `json:"action"`
	Time    string `json:"time"`
	Days    []int  `json:"days"`
	Jitter  int    `json:"jitter"`
	Enabled bool   `json:"enabled"`
}

// ScheduleView là lịch kèm giờ chạy kế tiếp, dùng cho giao diện.
type ScheduleView struct {
	Schedule
	NextRun string `json:"nextRun,omitempty"` // RFC 3339, rỗng khi tắt hoặc không có ngày kế
}

// ScheduleLog là một dòng lịch sử chạy lịch.
type ScheduleLog struct {
	At      time.Time `json:"at"`
	Level   string    `json:"level"`
	Message string    `json:"message"`
}

// isoWeekday đổi sang 1 = thứ Hai ... 7 = Chủ nhật.
func isoWeekday(t time.Time) int {
	if w := int(t.Weekday()); w != 0 {
		return w
	}
	return 7
}

func (sc Schedule) onDay(t time.Time) bool {
	wd := isoWeekday(t)
	for _, d := range sc.Days {
		if d == wd {
			return true
		}
	}
	return false
}

// FireAt là thời điểm chạy trong ngày day: giờ hẹn cộng độ lệch ngẫu nhiên.
// Độ lệch suy ra từ (id, ngày) nên khởi động lại giữa chừng không làm đổi giờ chạy.
func (sc Schedule) FireAt(day time.Time) time.Time {
	t, err := time.Parse("15:04", sc.Time)
	if err != nil {
		return time.Time{}
	}
	at := time.Date(day.Year(), day.Month(), day.Day(), t.Hour(), t.Minute(), 0, 0, day.Location())
	if sc.Jitter > 0 {
		h := fnv.New32a()
		h.Write([]byte(sc.ID + "|" + day.Format("2006-01-02")))
		at = at.Add(time.Duration(h.Sum32()%uint32(sc.Jitter*60+1)) * time.Second)
	}
	return at
}

// Next là lần chạy kế tiếp sau now (tìm trong 8 ngày). ok=false khi lịch tắt.
func (sc Schedule) Next(now time.Time) (time.Time, bool) {
	if !sc.Enabled {
		return time.Time{}, false
	}
	for i := 0; i < 8; i++ {
		day := now.AddDate(0, 0, i)
		if !sc.onDay(day) {
			continue
		}
		if i == 0 && sc.LastRun == day.Format("2006-01-02") {
			continue
		}
		if at := sc.FireAt(day); at.After(now) {
			return at, true
		}
	}
	return time.Time{}, false
}

// DueSchedules chọn các lịch đến giờ chạy: bật, đúng thứ, chưa xử lý hôm nay, và now nằm trong
// [giờ chạy, giờ chạy + ScheduleGrace). Quá hạn thì bỏ lượt, không chạy bù.
func DueSchedules(list []Schedule, now time.Time) []Schedule {
	today := now.Format("2006-01-02")
	var out []Schedule
	for _, sc := range list {
		if !sc.Enabled || !sc.onDay(now) || sc.LastRun == today {
			continue
		}
		at := sc.FireAt(now)
		if !at.IsZero() && !now.Before(at) && now.Before(at.Add(ScheduleGrace)) {
			out = append(out, sc)
		}
	}
	return out
}

// Label là tên hành động để hiển thị.
func (sc Schedule) Label() string {
	if sc.Action == hrm.ActionCheckOut {
		return "Check-out"
	}
	return "Check-in"
}

// DaysText mô tả các thứ trong tuần: "T2-T6", "Mọi ngày" hoặc "T2, T4".
func (sc Schedule) DaysText() string {
	names := map[int]string{1: "T2", 2: "T3", 3: "T4", 4: "T5", 5: "T6", 6: "T7", 7: "CN"}
	switch fmt.Sprint(sc.Days) {
	case "[1 2 3 4 5 6 7]":
		return "Mọi ngày"
	case "[1 2 3 4 5]":
		return "T2-T6"
	}
	parts := make([]string, 0, len(sc.Days))
	for _, d := range sc.Days {
		parts = append(parts, names[d])
	}
	return strings.Join(parts, ", ")
}

// normalize kiểm tra và chuẩn hoá dữ liệu nhập. Lỗi là UserError với thông báo tiếng Việt.
func (in ScheduleInput) normalize() (ScheduleInput, error) {
	if in.Action != hrm.ActionCheckIn && in.Action != hrm.ActionCheckOut {
		return in, Errorf("hành động phải là check-in hoặc check-out")
	}
	t, err := time.Parse("15:04", strings.TrimSpace(in.Time))
	if err != nil {
		return in, Errorf("giờ phải có dạng HH:MM, ví dụ 08:25")
	}
	in.Time = t.Format("15:04")
	if in.Jitter < 0 || in.Jitter > MaxJitterMin {
		return in, Errorf("độ lệch ngẫu nhiên phải từ 0 đến %d phút", MaxJitterMin)
	}
	seen := map[int]bool{}
	days := make([]int, 0, 7)
	for _, d := range in.Days {
		if d < 1 || d > 7 {
			return in, Errorf("thứ trong tuần phải từ 1 (thứ Hai) đến 7 (Chủ nhật)")
		}
		if !seen[d] {
			seen[d] = true
			days = append(days, d)
		}
	}
	if len(days) == 0 {
		return in, Errorf("chọn ít nhất một ngày trong tuần")
	}
	sort.Ints(days)
	in.Days = days
	return in, nil
}

func newScheduleID() string {
	b := make([]byte, 4)
	if _, err := rand.Read(b); err != nil {
		return fmt.Sprintf("%08x", time.Now().UnixNano()&0xffffffff)
	}
	return hex.EncodeToString(b)
}

// loadSchedules đọc danh sách lịch. Dữ liệu hỏng coi như rỗng. Gọi khi đang giữ schMu.
func (s *Service) loadSchedules() []Schedule {
	raw, ok := s.st.Get(kSchedules)
	if !ok || raw == "" {
		return nil
	}
	var list []Schedule
	if err := json.Unmarshal([]byte(raw), &list); err != nil {
		return nil
	}
	return list
}

func (s *Service) storeSchedules(list []Schedule) error {
	b, err := json.Marshal(list)
	if err != nil {
		return err
	}
	return s.st.Set(kSchedules, string(b))
}

// Schedules trả về danh sách lịch hiện tại, sắp theo giờ.
func (s *Service) Schedules() []Schedule {
	s.schMu.Lock()
	defer s.schMu.Unlock()
	list := s.loadSchedules()
	sort.SliceStable(list, func(i, j int) bool { return list[i].Time < list[j].Time })
	return list
}

// ScheduleViews là danh sách lịch kèm giờ chạy kế tiếp. Luôn khác nil để JSON ra mảng rỗng.
func (s *Service) ScheduleViews(now time.Time) []ScheduleView {
	list := s.Schedules()
	out := make([]ScheduleView, 0, len(list))
	for _, sc := range list {
		v := ScheduleView{Schedule: sc}
		if at, ok := sc.Next(now); ok {
			v.NextRun = at.Format(time.RFC3339)
		}
		out = append(out, v)
	}
	return out
}

// SaveSchedule tạo mới (ID rỗng) hoặc cập nhật một lịch. Trả về lịch đã lưu và created=true nếu là tạo mới.
// Lưu lịch có giờ chạy hôm nay đã qua thì tính là đã xử lý hôm nay, để không chạy ngay lúc vừa bấm lưu.
func (s *Service) SaveSchedule(in ScheduleInput, now time.Time) (sc Schedule, created bool, err error) {
	in, err = in.normalize()
	if err != nil {
		return Schedule{}, false, err
	}
	s.schMu.Lock()
	defer s.schMu.Unlock()
	list := s.loadSchedules()

	idx := -1
	for i := range list {
		if list[i].ID == in.ID && in.ID != "" {
			idx = i
		}
	}
	timingChanged := true
	switch {
	case in.ID != "" && idx < 0:
		return Schedule{}, false, Errorf("không tìm thấy lịch này, có thể đã bị xoá")
	case idx < 0:
		if len(list) >= MaxSchedules {
			return Schedule{}, false, Errorf("tối đa %d lịch, hãy xoá bớt lịch cũ", MaxSchedules)
		}
		sc = Schedule{ID: newScheduleID()}
		created = true
	default:
		sc = list[idx]
		timingChanged = sc.Action != in.Action || sc.Time != in.Time || sc.Jitter != in.Jitter || fmt.Sprint(sc.Days) != fmt.Sprint(in.Days)
	}
	sc.Action, sc.Time, sc.Days, sc.Jitter, sc.Enabled = in.Action, in.Time, in.Days, in.Jitter, in.Enabled

	today := now.Format("2006-01-02")
	if timingChanged {
		sc.LastRun = ""
	}
	if at := sc.FireAt(now); sc.onDay(now) && !at.IsZero() && !at.After(now) {
		sc.LastRun = today
	}

	if created {
		list = append(list, sc)
	} else {
		list[idx] = sc
	}
	if err := s.storeSchedules(list); err != nil {
		return Schedule{}, false, err
	}
	verb := "cập nhật"
	if created {
		verb = "tạo"
	}
	state := "bật"
	if !sc.Enabled {
		state = "tắt"
	}
	s.note("info", scheduleKind, "đã %s lịch %s %s (%s, lệch tối đa %d phút, %s)", verb, sc.Label(), sc.Time, sc.DaysText(), sc.Jitter, state)
	return sc, created, nil
}

// DeleteSchedule xoá một lịch và trả về lịch đã xoá.
func (s *Service) DeleteSchedule(id string) (Schedule, error) {
	s.schMu.Lock()
	defer s.schMu.Unlock()
	list := s.loadSchedules()
	for i, sc := range list {
		if sc.ID != id {
			continue
		}
		list = append(list[:i], list[i+1:]...)
		if err := s.storeSchedules(list); err != nil {
			return Schedule{}, err
		}
		s.note("info", scheduleKind, "đã xoá lịch %s %s (%s)", sc.Label(), sc.Time, sc.DaysText())
		return sc, nil
	}
	return Schedule{}, Errorf("không tìm thấy lịch này, có thể đã bị xoá")
}

// MarkScheduleRun ghi nhận lịch đã được xử lý trong ngày date để không chạy lại.
func (s *Service) MarkScheduleRun(id, date string) error {
	s.schMu.Lock()
	defer s.schMu.Unlock()
	list := s.loadSchedules()
	for i := range list {
		if list[i].ID == id {
			list[i].LastRun = date
			return s.storeSchedules(list)
		}
	}
	return nil // lịch đã bị xoá giữa chừng
}

// ScheduleEvent ghi một dòng vào lịch sử chạy lịch (level: info, warn, error).
func (s *Service) ScheduleEvent(level, format string, a ...any) {
	s.note(level, scheduleKind, format, a...)
}

// ScheduleHistory trả về các dòng lịch sử chạy lịch mới nhất, mới trước.
func (s *Service) ScheduleHistory(limit int) []ScheduleLog {
	es, err := s.Events(store.EventQuery{Kind: scheduleKind, Limit: limit})
	out := make([]ScheduleLog, 0, len(es))
	if err != nil {
		return out
	}
	for _, e := range es {
		out = append(out, ScheduleLog{At: e.TS, Level: e.Level, Message: e.Message})
	}
	return out
}

// OffReason cho biết lý do hôm nay không nên chấm công tự động ("Ngày lễ: ..." hoặc "Nghỉ phép ..."),
// rỗng nếu là ngày làm việc bình thường. Lỗi khi hỏi HRM được bỏ qua, giống Day.
func (s *Service) OffReason(now time.Time) string {
	today := now.Format("2006-01-02")
	minute := float64(now.Hour()*60 + now.Minute())
	if hs, err := s.Holidays(today, today); err == nil {
		for _, h := range hs {
			if h.Date == today {
				return "Ngày lễ: " + h.Title
			}
		}
	}
	if ls, err := s.Leaves(today, today); err == nil {
		for _, l := range ls {
			if !approved(l) || len(l.Start) < 16 || len(l.End) < 16 {
				continue
			}
			sd, ed := l.Start[:10], l.End[:10]
			if sd > today || ed < today {
				continue
			}
			from, to := "00:00", "23:59"
			if sd == today {
				from = l.Start[11:16]
			}
			if ed == today {
				to = l.End[11:16]
			}
			f, ok1 := report.ClockMinutes(from)
			t, ok2 := report.ClockMinutes(to)
			if !ok1 || !ok2 || minute < f || minute > t {
				continue
			}
			if from == "00:00" && to == "23:59" {
				return "Nghỉ phép cả ngày"
			}
			return fmt.Sprintf("Nghỉ phép %s-%s", from, to)
		}
	}
	return ""
}

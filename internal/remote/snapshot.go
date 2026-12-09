package remote

import (
	"errors"
	"time"

	"hrmgo/internal/app"
	"hrmgo/internal/hrm"
)

// SchemaVersion là phiên bản định dạng snapshot. Tăng khi đổi cấu trúc không tương thích
// (đổi cùng lúc SCHEMA_VERSION trong web-remote/lib/types.ts).
const SchemaVersion = 1

// Snapshot là ảnh chụp trạng thái đẩy lên trang từ xa. Không chứa cookie, token hay mã bí mật.
type Snapshot struct {
	V       int         `json:"v"`
	At      time.Time   `json:"at"`
	OK      bool        `json:"ok"`
	Error   string      `json:"error,omitempty"`
	Name    string      `json:"name,omitempty"`
	Today   *TodayJSON  `json:"today,omitempty"`
	Session SessionJSON `json:"session"`
	Month   MonthJSON   `json:"month"`
	// Lịch tự động và lịch sử chạy. Luôn có (mảng rỗng nếu chưa đặt); trang từ xa bản cũ bỏ qua hai trường này.
	Schedules       []app.ScheduleView `json:"schedules"`
	ScheduleHistory []app.ScheduleLog  `json:"scheduleHistory"`
	// System là CPU, RAM, pin của máy chạy hrmgo (card Monitor). Bỏ nếu hệ điều hành không hỗ trợ.
	System *SystemJSON `json:"system,omitempty"`
	// Redmine là dữ liệu cho trang Log time. Bỏ nếu chưa cấu hình Redmine. Trang từ xa bản cũ bỏ qua hai trường này.
	Redmine *RedmineJSON `json:"redmine,omitempty"`
}

// TodayJSON là chấm công hôm nay.
type TodayJSON struct {
	Date        string   `json:"date"`
	CheckIn     string   `json:"checkIn"`
	CheckOut    string   `json:"checkOut"`
	CanCheckIn  bool     `json:"canCheckIn"`
	CanCheckOut bool     `json:"canCheckOut"`
	WorkStart   string   `json:"workStart"`
	Late        LateJSON `json:"late"`
	WorkedSec   int      `json:"workedSec"` // 0 nếu chưa vào; chưa ra thì tính đến lúc chụp
	Note        string   `json:"note,omitempty"`
	StatusIn    string   `json:"statusIn,omitempty"`
	StatusOut   string   `json:"statusOut,omitempty"`
}

// LateJSON là kết quả so giờ vào với giờ vào làm.
type LateJSON struct {
	Known   bool `json:"known"`
	Late    bool `json:"late"`
	Minutes int  `json:"minutes"`
	Excused bool `json:"excused"`
}

// SessionJSON là trạng thái giữ session HRM. State: alive, expired hoặc none.
type SessionJSON struct {
	State     string     `json:"state"`
	Since     *time.Time `json:"since,omitempty"`
	LastOK    *time.Time `json:"lastOk,omitempty"`
	ExpiredAt *time.Time `json:"expiredAt,omitempty"`
	LastError string     `json:"lastError,omitempty"`
	Interval  string     `json:"interval,omitempty"`
}

// MonthJSON là nhật ký chấm công từ đầu tháng đến nay.
// Leaves và Holidays phủ từ calLookback ngày trước From đến To (đơn nghỉ bắt đầu tháng trước vẫn có thể kéo sang tháng này).
// Con trỏ nil nghĩa là không hỏi được HRM (bị bỏ khỏi JSON để trang dùng cách dự phòng); con trỏ tới mảng rỗng nghĩa là chắc chắn không có.
type MonthJSON struct {
	From     string         `json:"from"`
	To       string         `json:"to"`
	Rows     []RowJSON      `json:"rows"`
	Leaves   *[]LeaveJSON   `json:"leaves,omitempty"`
	Holidays *[]HolidayJSON `json:"holidays,omitempty"`
}

// LeaveJSON là một đơn nghỉ phép. Chỉ đơn Approved làm đổi mốc đi muộn; trang tự lọc theo Status.
// Không gửi lý do và người duyệt vì trang không cần.
type LeaveJSON struct {
	Start    string `json:"start"`
	End      string `json:"end"`
	Type     string `json:"type"`
	Duration string `json:"duration"`
	Status   string `json:"status"`
}

// HolidayJSON là một ngày nghỉ lễ.
type HolidayJSON struct {
	Date  string `json:"date"`
	Title string `json:"title"`
}

// RowJSON là một ngày trong nhật ký.
type RowJSON struct {
	Date      string `json:"date"`
	In        string `json:"in"`
	Out       string `json:"out"`
	StatusIn  string `json:"statusIn,omitempty"`
	StatusOut string `json:"statusOut,omitempty"`
	Leave     string `json:"leave,omitempty"`
}

func clean(s string) string {
	if s == "-" {
		return ""
	}
	return s
}

// buildSnapshot đọc trạng thái hiện tại. Lỗi HRM không làm hỏng ảnh chụp: OK=false kèm lý do, phần session vẫn có.
func (a *Agent) buildSnapshot() *Snapshot {
	now := time.Now()
	// Rows không được null: trang từ xa kiểm tra đây là mảng.
	snap := &Snapshot{V: SchemaVersion, At: now, Session: SessionJSON{State: "none"}, Month: MonthJSON{Rows: []RowJSON{}}}
	snap.Schedules = a.svc.ScheduleViews(now)
	snap.ScheduleHistory = a.svc.ScheduleHistory(10)
	snap.Name = a.svc.State().Name
	if info, ok := a.svc.SessionInfo(); ok {
		snap.Session = SessionJSON{State: info.State, Since: &info.Since, LastOK: info.LastOK, ExpiredAt: info.ExpiredAt,
			LastError: info.LastError, Interval: info.Interval}
	}
	// Máy và Redmine không phụ thuộc HRM: vẫn gửi khi session HRM hết hạn.
	snap.System = readSystem(now)
	snap.Redmine = a.redmineSnapshot(now)

	st, err := a.svc.Status()
	if err != nil {
		snap.Error = friendly(err)
		if errors.Is(err, hrm.ErrSession) {
			snap.Session.State = "expired"
		}
		return snap
	}
	d := a.svc.Day(st, now)
	t := &TodayJSON{
		Date: now.Format("2006-01-02"), CheckIn: clean(d.CheckIn), CheckOut: clean(d.Out),
		CanCheckIn: d.CanCheckIn, CanCheckOut: d.CanCheckOut, WorkStart: d.WorkStart,
		Late: LateJSON{Known: d.Late.Known, Late: d.Late.Late, Minutes: d.Late.Minutes, Excused: d.Late.Excused},
		Note: d.Note, StatusIn: d.StatusIn, StatusOut: d.StatusOut,
	}
	if w, ok := d.Worked(); ok {
		t.WorkedSec = int(w.Seconds())
	}
	snap.OK, snap.Today = true, t

	from, to := hrm.DefaultRange()
	snap.Month.From, snap.Month.To = from, to
	snap.Month.Leaves, snap.Month.Holidays = a.calendar(from, to)
	if es, err := a.svc.Logs(from, to); err == nil {
		for _, e := range es {
			snap.Month.Rows = append(snap.Month.Rows, RowJSON{
				Date: hrm.NormalizeDate(e.Date), In: clean(e.In), Out: clean(e.Out),
				StatusIn: e.StatusIn, StatusOut: e.StatusOut, Leave: normLeave(e.Leave),
			})
		}
	}
	return snap
}

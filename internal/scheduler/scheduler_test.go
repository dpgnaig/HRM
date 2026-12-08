package scheduler

import (
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"hrmgo/internal/app"
	"hrmgo/internal/hrm"
)

type fake struct {
	mu       sync.Mutex
	list     []app.Schedule
	marked   []string
	off      string
	status   *hrm.Status
	statusEr error
	actErr   error
	afterOK  bool // sau Act nút đã khoá (HRM ghi nhận)
	acts     []string
	events   []string
	notified []string
}

func (f *fake) Schedules() []app.Schedule { return f.list }
func (f *fake) MarkScheduleRun(id, date string) error {
	f.marked = append(f.marked, id+"@"+date)
	for i := range f.list {
		if f.list[i].ID == id {
			f.list[i].LastRun = date
		}
	}
	return nil
}
func (f *fake) OffReason(time.Time) string { return f.off }
func (f *fake) Status() (*hrm.Status, error) {
	return f.status, f.statusEr
}
func (f *fake) Act(action string) (*hrm.Status, *hrm.Status, error) {
	f.acts = append(f.acts, action)
	if f.actErr != nil {
		return nil, nil, f.actErr
	}
	after := &hrm.Status{CanCheckIn: !f.afterOK, CanCheckOut: !f.afterOK}
	if action == hrm.ActionCheckIn {
		after.CanCheckOut = true
	} else {
		after.CanCheckIn = true
	}
	if f.afterOK {
		after.CanCheckIn, after.CanCheckOut = action != hrm.ActionCheckIn, action != hrm.ActionCheckOut
	}
	return f.status, after, nil
}
func (f *fake) ScheduleEvent(level, format string, a ...any) {
	f.events = append(f.events, level+": "+fmt.Sprintf(format, a...))
}
func (f *fake) Notify(text string) { f.notified = append(f.notified, text) }

func newFake() *fake {
	return &fake{
		list:    []app.Schedule{{ID: "abcd1234", Action: hrm.ActionCheckIn, Time: "08:25", Days: []int{1, 2, 3, 4, 5}, Enabled: true}},
		status:  &hrm.Status{CanCheckIn: true, CanCheckOut: false},
		afterOK: true,
	}
}

// 2026-12-07 là thứ Hai.
func mon(hhmm string) time.Time {
	t, _ := time.ParseInLocation("2006-01-02 15:04", "2026-12-07 "+hhmm, time.Local)
	return t
}

func TestRunsOnceAndNotifies(t *testing.T) {
	f := newFake()
	s := New(f)
	s.Tick(mon("08:26"))
	if len(f.acts) != 1 || f.acts[0] != hrm.ActionCheckIn {
		t.Fatalf("phải check-in đúng một lần: %v", f.acts)
	}
	if len(f.notified) != 1 || !strings.Contains(f.notified[0], "thành công") {
		t.Fatalf("phải nhắn Telegram một lần: %v", f.notified)
	}
	s.Tick(mon("08:27"))
	s.Tick(mon("08:30"))
	if len(f.acts) != 1 {
		t.Fatalf("không được chạy lại trong ngày: %v", f.acts)
	}
}

func TestNotDueDoesNothing(t *testing.T) {
	f := newFake()
	s := New(f)
	s.Tick(mon("08:20")) // chưa tới giờ
	s.Tick(mon("08:36")) // quá ân hạn, không chạy bù
	s.Tick(mon("17:00")) // lâu sau đó
	if len(f.acts) != 0 || len(f.notified) != 0 || len(f.marked) != 0 {
		t.Fatalf("không được làm gì: acts=%v notified=%v marked=%v", f.acts, f.notified, f.marked)
	}
}

func TestSkipsOffDayWithoutNotifying(t *testing.T) {
	f := newFake()
	f.off = "Ngày lễ: Quốc khánh"
	New(f).Tick(mon("08:26"))
	if len(f.acts) != 0 || len(f.notified) != 0 {
		t.Fatalf("ngày lễ phải bỏ qua và không nhắn: acts=%v notified=%v", f.acts, f.notified)
	}
	if len(f.events) != 1 || !strings.Contains(f.events[0], "Bỏ qua") || !strings.Contains(f.events[0], "Quốc khánh") {
		t.Fatalf("phải ghi lý do bỏ qua: %v", f.events)
	}
	if len(f.marked) != 1 {
		t.Fatal("lượt bỏ qua cũng tính là đã xử lý để không kiểm tra lặp lại")
	}
}

func TestSkipsWhenAlreadyDone(t *testing.T) {
	f := newFake()
	f.status = &hrm.Status{CanCheckIn: false, CanCheckOut: true} // đã check-in rồi
	New(f).Tick(mon("08:26"))
	if len(f.acts) != 0 || len(f.notified) != 0 {
		t.Fatalf("đã check-in thì không gửi lại: acts=%v notified=%v", f.acts, f.notified)
	}
	if len(f.events) != 1 || !strings.Contains(f.events[0], "Bỏ qua") {
		t.Fatalf("events=%v", f.events)
	}
}

func TestSessionErrorNotifiesOnceAndDoesNotRetry(t *testing.T) {
	f := newFake()
	f.statusEr = hrm.ErrSession
	s := New(f)
	s.Tick(mon("08:26"))
	s.Tick(mon("08:27"))
	if len(f.acts) != 0 {
		t.Fatal("không có session thì không gọi Act")
	}
	if len(f.notified) != 1 || !strings.Contains(f.notified[0], "không chạy được") || !strings.Contains(f.notified[0], "hết hạn") {
		t.Fatalf("phải nhắn đúng một lần: %v", f.notified)
	}
	if len(f.events) != 1 || !strings.HasPrefix(f.events[0], "error:") {
		t.Fatalf("events=%v", f.events)
	}
}

func TestActErrorNotifies(t *testing.T) {
	f := newFake()
	f.actErr = errors.New("HRM từ chối")
	New(f).Tick(mon("08:26"))
	if len(f.notified) != 1 || !strings.Contains(f.notified[0], "HRM từ chối") {
		t.Fatalf("notified=%v", f.notified)
	}
}

func TestButtonStillOpenIsWarning(t *testing.T) {
	f := newFake()
	f.afterOK = false // nút vẫn mở sau khi gửi
	New(f).Tick(mon("08:26"))
	if len(f.notified) != 1 || !strings.Contains(f.notified[0], "vẫn đang mở") {
		t.Fatalf("notified=%v", f.notified)
	}
	if len(f.events) != 1 || !strings.HasPrefix(f.events[0], "warn:") {
		t.Fatalf("events=%v", f.events)
	}
}

func TestCheckoutSchedule(t *testing.T) {
	f := newFake()
	f.list = []app.Schedule{{ID: "feedbeef", Action: hrm.ActionCheckOut, Time: "17:35", Days: []int{1}, Enabled: true}}
	f.status = &hrm.Status{CanCheckIn: false, CanCheckOut: true}
	New(f).Tick(mon("17:36"))
	if len(f.acts) != 1 || f.acts[0] != hrm.ActionCheckOut {
		t.Fatalf("acts=%v", f.acts)
	}
}

func TestStartStop(t *testing.T) {
	f := newFake()
	s := New(f)
	s.Start()
	s.Start() // gọi lặp không tạo thêm vòng
	s.Stop()
	s.Stop() // dừng lặp không treo
}

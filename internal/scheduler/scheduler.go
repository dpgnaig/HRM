// Package scheduler chạy các lịch tự động check-in/check-out đã đặt trong app.Service.
//
// Quy tắc: lịch chỉ chạy khi hrmgo đang mở và trong ScheduleGrace kể từ giờ hẹn, không chạy bù khi bật máy muộn.
// Ngày lễ và nghỉ phép đã duyệt được bỏ qua. Mỗi lịch chỉ được xử lý một lần mỗi ngày, kể cả khi lỗi.
// Mọi lần chạy thật (thành công hoặc lỗi) đều nhắn Telegram; lần bỏ qua chỉ ghi vào lịch sử.
package scheduler

import (
	"context"
	"log"
	"sync"
	"time"

	"hrmgo/internal/app"
	"hrmgo/internal/hrm"
)

const tick = 15 * time.Second

// Runner là phần của app.Service mà bộ chạy lịch cần. Tách ra để kiểm thử không cần HRM thật.
type Runner interface {
	Schedules() []app.Schedule
	MarkScheduleRun(id, date string) error
	OffReason(now time.Time) string
	Status() (*hrm.Status, error)
	Act(action string) (before, after *hrm.Status, err error)
	ScheduleEvent(level, format string, a ...any)
	Notify(text string)
}

// Scheduler kiểm tra lịch mỗi vài giây và chạy những lịch đến giờ.
type Scheduler struct {
	r Runner

	mu     sync.Mutex
	cancel context.CancelFunc
	done   chan struct{}
}

// New tạo Scheduler. Gọi Start để bắt đầu.
func New(r Runner) *Scheduler { return &Scheduler{r: r} }

// Start chạy vòng kiểm tra ở nền. Gọi lại khi đang chạy thì không làm gì.
func (s *Scheduler) Start() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.cancel != nil {
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	s.cancel, s.done = cancel, done
	go func() {
		defer close(done)
		t := time.NewTicker(tick)
		defer t.Stop()
		for {
			s.Tick(time.Now())
			select {
			case <-ctx.Done():
				return
			case <-t.C:
			}
		}
	}()
}

// Stop dừng vòng kiểm tra và chờ nó thoát.
func (s *Scheduler) Stop() {
	s.mu.Lock()
	cancel, done := s.cancel, s.done
	s.cancel, s.done = nil, nil
	s.mu.Unlock()
	if cancel != nil {
		cancel()
		<-done
	}
}

// Tick chạy các lịch đến giờ tại thời điểm now. Xuất ra để kiểm thử.
func (s *Scheduler) Tick(now time.Time) {
	for _, sc := range app.DueSchedules(s.r.Schedules(), now) {
		// Đánh dấu trước khi chạy: dù HRM lỗi hay lệnh treo thì lịch này không lặp lại trong ngày.
		if err := s.r.MarkScheduleRun(sc.ID, now.Format("2006-01-02")); err != nil {
			log.Printf("lịch tự động: không ghi được trạng thái đã chạy: %v", err)
			continue
		}
		s.run(sc, now)
	}
}

func (s *Scheduler) run(sc app.Schedule, now time.Time) {
	name := sc.Label() + " " + sc.Time
	skip := func(reason string) {
		s.r.ScheduleEvent("info", "Bỏ qua lịch %s: %s", name, reason)
	}
	fail := func(err error) {
		msg := app.FriendlyError(err)
		s.r.ScheduleEvent("error", "Lịch %s thất bại: %s", name, msg)
		s.r.Notify("⏰ Lịch tự động " + name + " không chạy được: " + msg)
	}

	st, err := s.r.Status()
	if err != nil {
		fail(err)
		return
	}
	if reason := s.r.OffReason(now); reason != "" {
		skip(reason)
		return
	}
	if err := st.Allowed(sc.Action); err != nil {
		skip(err.Error())
		return
	}

	_, after, err := s.r.Act(sc.Action)
	if err != nil {
		fail(err)
		return
	}
	at := time.Now().Format("15:04:05 02/01/2006")
	if !after.Done(sc.Action) {
		msg := "đã gửi " + sc.Label() + " nhưng nút vẫn đang mở, hãy kiểm tra lại"
		s.r.ScheduleEvent("warn", "Lịch %s: %s", name, msg)
		s.r.Notify("⏰ ⚠ Lịch tự động " + name + ": " + msg)
		return
	}
	s.r.ScheduleEvent("info", "Lịch %s: %s thành công lúc %s", name, sc.Label(), at)
	s.r.Notify("⏰ Lịch tự động: " + sc.Label() + " thành công lúc " + at)
}

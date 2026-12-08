package app

import (
	"errors"
	"fmt"
	"log"
	"strings"
	"sync"
	"time"

	"hrmgo/internal/hrm"
	"hrmgo/internal/store"
)

// Session là session HRM đang được giữ bằng ping định kỳ.
type Session struct {
	name   string
	client *hrm.Client
	svc    *Service

	opMu sync.Mutex // tuần tự hoá các thao tác lên HRM

	mu       sync.Mutex // bảo vệ trạng thái bên dưới
	start    time.Time
	lastOK   time.Time
	lastErr  string
	expired  bool
	expireAt time.Time
	stopped  bool
	nextAt   time.Time // thời điểm dự kiến ping tiếp theo, đặt lại mỗi vòng

	wake chan struct{} // đánh thức vòng ping khi chu kỳ đổi
	quit chan struct{} // đóng khi session bị thay thế
}

// SessionInfo là ảnh chụp trạng thái giữ session.
type SessionInfo struct {
	State     string // "alive" hoặc "expired"
	Since     time.Time
	LastOK    *time.Time
	LastError string
	ExpiredAt *time.Time
	Interval  string
	NextPing  *time.Time // nil khi hết hạn hoặc chưa lên lịch
}

// Info chụp trạng thái hiện tại.
func (s *Session) Info(interval time.Duration) SessionInfo {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := SessionInfo{State: "alive", Since: s.start, LastError: s.lastErr, Interval: interval.String()}
	if !s.lastOK.IsZero() {
		t := s.lastOK
		out.LastOK = &t
	}
	if !s.nextAt.IsZero() {
		t := s.nextAt
		out.NextPing = &t
	}
	if s.expired {
		t := s.expireAt
		out.State, out.ExpiredAt = "expired", &t
		out.NextPing = nil
	}
	return out
}

func (s *Session) setNext(t time.Time) {
	s.mu.Lock()
	s.nextAt = t
	s.mu.Unlock()
}

func (s *Session) markExpired() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.expired {
		s.expired, s.expireAt = true, time.Now()
	}
}

func (s *Session) stop() {
	s.mu.Lock()
	if !s.stopped {
		s.stopped = true
		close(s.quit)
	}
	s.mu.Unlock()
}

func (s *Session) wakeUp() {
	select {
	case s.wake <- struct{}{}:
	default:
	}
}

// startSession tạo session mới và ping theo chu kỳ. Session cũ (nếu có) bị dừng.
func (s *Service) startSession(name, cookie string) error {
	c, err := hrm.New(cookie)
	if err != nil {
		return err
	}
	sess := &Session{name: name, client: c, svc: s, start: time.Now(), lastOK: time.Now(),
		wake: make(chan struct{}, 1), quit: make(chan struct{})}
	s.mu.Lock()
	if old := s.sess; old != nil {
		old.stop()
	}
	s.sess = sess
	s.mu.Unlock()
	go sess.keepAlive()
	return nil
}

func (s *Service) session() *Session {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.sess
}

// SessionInfo trả về trạng thái session, ok=false nếu chưa có cookie.
func (s *Service) SessionInfo() (SessionInfo, bool) {
	sess := s.session()
	if sess == nil {
		return SessionInfo{}, false
	}
	return sess.Info(s.Interval()), true
}

// with chạy fn với client HRM, tuần tự hoá thao tác và đánh dấu hết hạn nếu cần.
func (s *Service) with(fn func(*hrm.Client) error) error {
	sess := s.session()
	if sess == nil {
		return ErrNoSession
	}
	sess.opMu.Lock()
	err := fn(sess.client)
	sess.opMu.Unlock()
	if errors.Is(err, hrm.ErrSession) {
		sess.markExpired()
	}
	return err
}

// Status đọc trạng thái chấm công hôm nay.
func (s *Service) Status() (st *hrm.Status, err error) {
	err = s.with(func(c *hrm.Client) (e error) { st, e = c.Status(); return })
	return
}

// Identity trả về tên, mã nhân viên và username từ HRM.
func (s *Service) Identity() (txt string, err error) {
	err = s.with(func(c *hrm.Client) (e error) { txt, e = c.Identity(); return })
	return
}

// Logs đọc nhật ký chấm công trực tiếp từ HRM (không lưu).
func (s *Service) Logs(from, to string) (es []hrm.LogEntry, err error) {
	err = s.with(func(c *hrm.Client) (e error) { es, e = c.Logs(from, to); return })
	return
}

// Leaves đọc các đơn nghỉ phép của chính mình trong [from, to] (YYYY-MM-DD) trực tiếp từ HRM (không lưu).
func (s *Service) Leaves(from, to string) (ls []hrm.Leave, err error) {
	if err := checkRange(from, to); err != nil {
		return nil, err
	}
	err = s.with(func(c *hrm.Client) (e error) { ls, e = c.Leaves(from, to); return })
	return
}

func checkRange(from, to string) error {
	if !hrm.ValidDate(from) || !hrm.ValidDate(to) {
		return Errorf("ngày phải có dạng YYYY-MM-DD")
	}
	if from > to {
		return Errorf("ngày bắt đầu phải trước ngày kết thúc")
	}
	return nil
}

// Holidays đọc ngày nghỉ lễ trong [from, to] (YYYY-MM-DD) trực tiếp từ HRM (không lưu).
func (s *Service) Holidays(from, to string) (hs []hrm.Holiday, err error) {
	if err := checkRange(from, to); err != nil {
		return nil, err
	}
	err = s.with(func(c *hrm.Client) (e error) { hs, e = c.Holidays(from, to); return })
	return
}

// CheckSession gọi HRM một lần để kiểm tra session còn sống, rồi trả về trạng thái.
func (s *Service) CheckSession() (SessionInfo, error) {
	err := s.with(func(c *hrm.Client) error { return c.Ping() })
	if errors.Is(err, ErrNoSession) {
		return SessionInfo{}, err
	}
	if err != nil && !errors.Is(err, hrm.ErrSession) {
		log.Printf("kiểm tra session lỗi: %v", err)
	}
	info, _ := s.SessionInfo()
	return info, nil
}

// userRejected và submitFailed phân biệt hai nguồn lỗi trong Act. Unwrap giữ nguyên hrm.ErrSession
// để with() vẫn đánh dấu session hết hạn.
type userRejected struct{ error }
type submitFailed struct{ error }

func (e userRejected) Unwrap() error { return e.error }
func (e submitFailed) Unwrap() error { return e.error }

// Act kiểm tra nút, gửi action lên HRM và trả về trạng thái trước và sau (không hỏi xác nhận).
func (s *Service) Act(action string) (before, after *hrm.Status, err error) {
	kind := "check_in"
	if action == hrm.ActionCheckOut {
		kind = "check_out"
	}
	err = s.with(func(c *hrm.Client) error {
		b, e := c.Status()
		if e != nil {
			return e
		}
		if e := b.Allowed(action); e != nil {
			return userRejected{e}
		}
		a, e := c.Submit(action, b)
		if e != nil {
			return submitFailed{e}
		}
		before, after = b, a
		return nil
	})
	var rej userRejected
	var sub submitFailed
	switch {
	case err == nil:
		log.Printf("%s: đã gửi lên HRM, trước: %s, sau: %s", action, before.Summary(), after.Summary())
		s.note("info", kind, "đã gửi lên HRM. Trước: %s. Sau: %s", before.Summary(), after.Summary())
	case errors.As(err, &rej):
		s.note("warn", kind, "không thực hiện được: %v", rej.error)
		err = rej.error
	case errors.As(err, &sub):
		s.note("error", kind, "gửi lên HRM lỗi: %v", sub.error)
		err = sub.error
	case errors.Is(err, ErrNoSession):
	default:
		s.note("warn", kind, "không thực hiện được: %v", err)
	}
	return
}

// AttendanceResult là chấm công theo ngày. Stale=true nghĩa là dữ liệu đã lưu, không lấy trực tiếp từ HRM.
type AttendanceResult struct {
	Rows    []store.Attendance
	Stale   bool
	Warning string
}

// Attendance lấy chấm công trong [from, to] (YYYY-MM-DD). Ưu tiên dữ liệu trực tiếp từ HRM và lưu lại;
// khi chưa có session hoặc HRM lỗi thì trả về dữ liệu đã lưu kèm cảnh báo.
func (s *Service) Attendance(from, to string) (AttendanceResult, error) {
	if !hrm.ValidDate(from) || !hrm.ValidDate(to) {
		return AttendanceResult{}, Errorf("ngày phải có dạng YYYY-MM-DD")
	}
	if from > to {
		return AttendanceResult{}, Errorf("ngày bắt đầu phải trước ngày kết thúc")
	}
	cached := func(warning string) (AttendanceResult, error) {
		rows, err := s.st.LoadAttendance(from, to)
		return AttendanceResult{Rows: rows, Stale: true, Warning: warning}, err
	}

	es, err := s.Logs(from, to)
	switch {
	case errors.Is(err, ErrNoSession):
		return cached("chưa có session HRM đang chạy, hiển thị dữ liệu đã lưu")
	case errors.Is(err, hrm.ErrSession):
		return cached("session HRM đã hết hạn, hiển thị dữ liệu đã lưu. Hãy đổi cookie để cập nhật")
	case err != nil:
		return cached("không lấy được dữ liệu từ HRM (" + err.Error() + "), hiển thị dữ liệu đã lưu")
	}

	now := time.Now()
	rows := make([]store.Attendance, len(es))
	for i, e := range es {
		rows[i] = store.Attendance{Day: hrm.NormalizeDate(e.Date), Date: e.Date, In: e.In, StatusIn: e.StatusIn,
			Out: e.Out, StatusOut: e.StatusOut, Leave: e.Leave, FetchedAt: now}
	}
	if err := s.st.SaveAttendance(rows); err != nil {
		log.Printf("lưu chấm công lỗi: %v", err)
	}
	return AttendanceResult{Rows: rows}, nil
}

// ApplyCookie kiểm tra cookie với HRM rồi lưu (mã hoá) và bắt đầu ping theo chu kỳ.
// Mọi lỗi trả về là UserError (hiển thị nguyên văn), trừ lỗi hệ thống.
func (s *Service) ApplyCookie(cookie string) (name, code string, err error) {
	fail := func(format string, a ...any) (string, string, error) {
		msg := fmt.Sprintf(format, a...)
		log.Printf("cookie: từ chối, %s", msg)
		s.note("warn", "cookie", "từ chối: %s", msg)
		return "", "", UserError{msg}
	}

	cookie = strings.Trim(cookie, "\"' \t")
	if cookie == "" {
		return fail("chưa nhập cookie")
	}
	if len(cookie) > 4096 || strings.ContainsAny(cookie, "\r\n") {
		return fail("cookie sai định dạng")
	}
	if !s.throttle("cookie", 5*time.Second) {
		return fail("thao tác quá nhanh, thử lại sau ít giây")
	}

	probe, perr := hrm.New(cookie)
	if perr != nil {
		return fail("cookie sai định dạng")
	}
	name, code, perr = probe.Whoami()
	if errors.Is(perr, hrm.ErrSession) {
		return fail("HRM báo cookie không dùng được hoặc đã hết hạn, hãy đăng nhập lại HRM rồi lấy cookie mới")
	}
	if perr != nil {
		return fail("không đọc được hồ sơ HRM: %v", perr)
	}

	if prev, _ := s.st.Get(kEmployeeCode); prev != "" && prev != code {
		// Đổi sang nhân viên khác: chấm công đã lưu của người cũ không còn đúng.
		s.st.ClearAttendance()
		s.note("warn", "cookie", "đổi từ nhân viên %s sang %s, đã xoá chấm công đã lưu", prev, code)
	}
	if perr := s.st.SetSecret(kCookie, cookie); perr != nil {
		log.Printf("cookie: lưu lỗi: %v", perr)
		s.note("error", "cookie", "lưu lỗi: %v", perr)
		return "", "", errors.New("lỗi hệ thống khi lưu, thử lại sau")
	}
	s.st.Set(kName, name)
	s.st.Set(kEmployeeCode, code)
	if perr := s.startSession(name, cookie); perr != nil {
		return "", "", errors.New("lỗi khởi động ping: " + perr.Error())
	}
	log.Printf("cookie: đã lưu cho %s (mã NV %s), bắt đầu ping mỗi %s", name, code, s.Interval())
	s.note("info", "cookie", "đã lưu cookie cho %s (mã NV %s), bắt đầu ping mỗi %s", name, code, s.Interval())
	return name, code, nil
}

// keepAlive ping nền theo chu kỳ hiện tại; báo cho chủ một lần khi session hết hạn.
func (sess *Session) keepAlive() {
	s := sess.svc
	lastCookie := sess.client.CookieString()
	var oks, fails int
	log.Printf("ping %s: bắt đầu, chu kỳ %s", sess.name, s.Interval())
	s.note("info", "keepalive", "bắt đầu giữ session, ping mỗi %s", s.Interval())
	for {
		wait := s.Interval()
		sess.setNext(time.Now().Add(wait))
		select {
		case <-time.After(wait):
		case <-sess.wake:
			continue // chu kỳ đổi: tính lại thời gian chờ
		case <-sess.quit:
			log.Printf("ping %s: dừng (đã thay bằng cookie mới)", sess.name)
			return
		}
		sess.mu.Lock()
		expired := sess.expired
		sess.mu.Unlock()
		if expired {
			log.Printf("ping %s: dừng (session hết hạn)", sess.name)
			return
		}

		sess.opMu.Lock()
		err := sess.client.Ping()
		cookie := sess.client.CookieString()
		sess.opMu.Unlock()

		switch {
		case errors.Is(err, hrm.ErrSession):
			sess.markExpired()
			alive := time.Since(sess.start).Round(time.Second)
			log.Printf("ping %s: SESSION HẾT HẠN sau %s (%d ping OK)", sess.name, alive, oks)
			s.note("error", "keepalive", "session hết hạn sau %s (%d ping OK)", alive, oks)
			s.notifyExpired(alive)
			return
		case err != nil:
			fails++
			sess.mu.Lock()
			sess.lastErr = fmt.Sprintf("%s %v", time.Now().Format("15:04:05"), err)
			sess.mu.Unlock()
			log.Printf("ping %s: lỗi (liên tiếp %d lần): %v", sess.name, fails, err)
			if fails == 1 || fails%10 == 0 {
				s.note("warn", "keepalive", "ping lỗi (liên tiếp %d lần): %v", fails, err)
			}
		default:
			oks++
			sess.mu.Lock()
			sess.lastOK, sess.lastErr = time.Now(), ""
			sess.mu.Unlock()
			if fails > 0 {
				log.Printf("ping %s: hoạt động lại sau %d lần lỗi", sess.name, fails)
				s.note("info", "keepalive", "ping hoạt động lại sau %d lần lỗi", fails)
				fails = 0
			}
			select {
			case <-sess.quit: // đã bị thay hoặc xoá trong lúc ping: không được ghi đè dữ liệu mới
				return
			default:
			}
			if cookie != lastCookie {
				if e := s.st.SetSecret(kCookie, cookie); e != nil {
					log.Printf("ping %s: server cấp cookie mới nhưng lưu lỗi: %v", sess.name, e)
				} else {
					log.Printf("ping %s: server cấp cookie mới, đã lưu", sess.name)
					s.note("info", "keepalive", "server cấp cookie mới, đã lưu")
				}
				lastCookie = cookie
			}
		}
	}
}

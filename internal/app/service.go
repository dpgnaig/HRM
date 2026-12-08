// Package app là lớp nghiệp vụ dùng chung cho giao diện web và bot Telegram: cài đặt, đăng nhập,
// cookie HRM, giữ session bằng ping định kỳ, check-in/out và chấm công.
// Package này không biết gì về HTTP hay Telegram; việc báo tin đi qua Notifier.
package app

import (
	"fmt"
	"log"
	"strconv"
	"strings"
	"sync"
	"time"

	"hrmgo/internal/redmine"
	"hrmgo/internal/store"
)

// Notifier gửi tin cho chủ tài khoản (ví dụ qua Telegram). Trả lỗi nếu chưa cấu hình.
type Notifier interface {
	Notify(text string) error
}

// Các khoá trong bảng settings.
const (
	kPassword     = "password_hash"
	kSetupDone    = "setup_done"
	kBotToken     = "bot_token" // bí mật, mã hoá
	kBotUsername  = "bot_username"
	kChatID       = "chat_id"
	kInterval     = "interval_sec"
	kCookie       = "cookie" // bí mật, mã hoá
	kName         = "name"
	kEmployeeCode = "employee_code"
	kWorkStart    = "work_start" // "HH:MM", giờ vào làm; rỗng là chưa đặt
)

// Giới hạn chu kỳ ping.
const (
	MinInterval     = 10 * time.Second
	MaxInterval     = 24 * time.Hour
	DefaultInterval = 2 * time.Minute
)

// eventRetention là thời gian giữ sự kiện trong DB.
const eventRetention = 30 * 24 * time.Hour

// Options là tuỳ chọn khi tạo Service.
type Options struct {
	// RequireSetupCode bắt buộc nhập mã cài đặt (in ra log của server) khi tạo mật khẩu lần đầu.
	// Bật khi web mở cho cả mạng, để người khác vào trước không chiếm được bản cài đặt.
	RequireSetupCode bool
}

// Service giữ trạng thái và thực hiện mọi thao tác nghiệp vụ của một người dùng.
type Service struct {
	st   *store.Store
	opts Options

	mu             sync.Mutex // bảo vệ các trường dưới đây
	notifier       Notifier
	onBotChange    func()
	onRemoteChange func()
	sess           *Session
	last           map[string]time.Time
	setupCode      string

	schMu sync.Mutex // bảo vệ đọc-sửa-ghi danh sách lịch tự động

	catMu         sync.Mutex // bảo vệ cache field Activity_Category của Redmine
	catLoaded     bool
	cat           *redmine.CategoryField
	catAt         time.Time
	catRefreshing bool
}

// New tạo Service. Gọi Start để khôi phục session từ cookie đã lưu.
func New(st *store.Store, opts Options) *Service {
	s := &Service{st: st, opts: opts, last: map[string]time.Time{}}
	if !s.PasswordSet() && opts.RequireSetupCode {
		s.setupCode = randomCode()
	}
	return s
}

// SetNotifier đặt nơi nhận thông báo (bot Telegram).
func (s *Service) SetNotifier(n Notifier) {
	s.mu.Lock()
	s.notifier = n
	s.mu.Unlock()
}

// OnBotChange đăng ký hàm được gọi khi token hoặc chat ID của bot đổi (để bot nạp lại cấu hình).
func (s *Service) OnBotChange(f func()) {
	s.mu.Lock()
	s.onBotChange = f
	s.mu.Unlock()
}

func (s *Service) botChanged() {
	s.mu.Lock()
	f := s.onBotChange
	s.mu.Unlock()
	if f != nil {
		f()
	}
}

// note ghi một sự kiện. Không bao giờ truyền cookie, token hay mật khẩu vào đây.
func (s *Service) note(level, kind, format string, a ...any) {
	s.st.AddEvent(level, kind, fmt.Sprintf(format, a...))
}

// Notify gửi tin cho chủ tài khoản; lỗi chỉ được ghi log.
func (s *Service) Notify(text string) {
	s.mu.Lock()
	n := s.notifier
	s.mu.Unlock()
	if n == nil {
		return
	}
	if err := n.Notify(text); err != nil {
		log.Printf("gửi thông báo lỗi: %v", err)
	}
}

// throttle trả về false nếu thao tác cùng loại vừa chạy trong vòng d.
func (s *Service) throttle(kind string, d time.Duration) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if t, ok := s.last[kind]; ok && time.Since(t) < d {
		return false
	}
	s.last[kind] = time.Now()
	return true
}

// Start khôi phục session từ cookie đã lưu (nếu có) và bắt đầu ping theo chu kỳ.
func (s *Service) Start() {
	s.WarmRedmine()
	cookie, ok, err := s.st.GetSecret(kCookie)
	if err != nil {
		log.Printf("không đọc được cookie đã lưu: %v", err)
		s.note("error", "system", "không đọc được cookie đã lưu: %v", err)
		return
	}
	if !ok {
		return
	}
	name, _ := s.st.Get(kName)
	if err := s.startSession(name, cookie); err != nil {
		log.Printf("khôi phục session thất bại: %v", err)
		s.note("error", "system", "khôi phục session khi khởi động thất bại: %v", err)
		return
	}
	log.Printf("khôi phục session cho %s", name)
}

// Maintain dọn sự kiện quá hạn và phiên web hết hạn mỗi giờ. Chạy trong goroutine.
func (s *Service) Maintain() {
	for {
		s.st.PruneAuth()
		if n, err := s.st.PruneEvents(time.Now().Add(-eventRetention)); err != nil {
			log.Printf("dọn log lỗi: %v", err)
		} else if n > 0 {
			log.Printf("đã xoá %d sự kiện quá %d ngày", n, int(eventRetention.Hours()/24))
		}
		time.Sleep(time.Hour)
	}
}

// ---- cài đặt ----

// State là toàn bộ cài đặt hiển thị cho giao diện. Không chứa bí mật.
type State struct {
	PasswordSet   bool
	SetupDone     bool
	BotConfigured bool
	BotUsername   string
	TokenHint     string // ví dụ "123456:••••"
	ChatID        int64  // 0 nếu chưa đặt
	IntervalSec   int
	WorkStart     string // "HH:MM" hoặc rỗng
	HasCookie     bool
	Name          string
	EmployeeCode  string
	Session       *SessionInfo
	Redmine       RedmineState
}

// State đọc toàn bộ cài đặt hiện tại.
func (s *Service) State() State {
	st := State{PasswordSet: s.PasswordSet(), SetupDone: s.SetupDone(), IntervalSec: int(s.Interval().Seconds())}
	st.WorkStart, _ = s.st.Get(kWorkStart)
	if tok, ok, _ := s.st.GetSecret(kBotToken); ok {
		st.BotConfigured = true
		st.TokenHint = maskToken(tok)
		st.BotUsername, _ = s.st.Get(kBotUsername)
	}
	st.ChatID = s.ChatID()
	st.Redmine = s.RedmineState()
	st.Name, _ = s.st.Get(kName)
	st.EmployeeCode, _ = s.st.Get(kEmployeeCode)
	if info, ok := s.SessionInfo(); ok {
		st.HasCookie = true
		st.Session = &info
	} else {
		_, st.HasCookie = s.st.Get(kCookie)
	}
	return st
}

func maskToken(tok string) string {
	if id, _, ok := strings.Cut(tok, ":"); ok {
		return id + ":••••••••"
	}
	return "••••••••"
}

// Interval là chu kỳ ping hiện tại.
func (s *Service) Interval() time.Duration {
	if v, ok := s.st.Get(kInterval); ok {
		if n, err := strconv.Atoi(v); err == nil && time.Duration(n)*time.Second >= MinInterval {
			return time.Duration(n) * time.Second
		}
	}
	return DefaultInterval
}

// SetInterval đổi chu kỳ ping; session đang chạy áp dụng ngay.
func (s *Service) SetInterval(d time.Duration) error {
	if d < MinInterval || d > MaxInterval {
		return Errorf("chu kỳ ping phải từ %s đến %s", MinInterval, MaxInterval)
	}
	if err := s.st.Set(kInterval, strconv.Itoa(int(d.Seconds()))); err != nil {
		return err
	}
	s.note("info", "settings", "đổi chu kỳ ping thành %s", d)
	if sess := s.session(); sess != nil {
		sess.wakeUp()
	}
	return nil
}

// SetWorkStart đặt giờ vào làm dạng "HH:MM" (dùng để xác định ngày đi muộn). Rỗng là xoá.
func (s *Service) SetWorkStart(v string) error {
	v = strings.TrimSpace(v)
	if v == "" {
		return s.st.Delete(kWorkStart)
	}
	t, err := time.Parse("15:04", v)
	if err != nil {
		return Errorf("giờ vào làm phải có dạng HH:MM, ví dụ 08:30")
	}
	if err := s.st.Set(kWorkStart, t.Format("15:04")); err != nil {
		return err
	}
	s.note("info", "settings", "đặt giờ vào làm là %s", t.Format("15:04"))
	return nil
}

// ChatID là chat Telegram của chủ tài khoản, 0 nếu chưa đặt.
func (s *Service) ChatID() int64 {
	v, _ := s.st.Get(kChatID)
	id, _ := strconv.ParseInt(v, 10, 64)
	return id
}

// BotToken trả về token bot đã lưu.
func (s *Service) BotToken() (string, bool) {
	tok, ok, _ := s.st.GetSecret(kBotToken)
	return tok, ok
}

// SaveBot lưu token bot (đã được kiểm tra với Telegram) và username của bot.
func (s *Service) SaveBot(token, username string) error {
	if err := s.st.SetSecret(kBotToken, token); err != nil {
		return err
	}
	if err := s.st.Set(kBotUsername, username); err != nil {
		return err
	}
	s.note("info", "settings", "đã lưu token bot @%s", username)
	s.botChanged()
	return nil
}

// SetChatID đặt chat Telegram nhận thông báo và được phép ra lệnh cho bot. 0 là xoá.
func (s *Service) SetChatID(id int64) error {
	var err error
	if id == 0 {
		err = s.st.Delete(kChatID)
	} else {
		err = s.st.Set(kChatID, strconv.FormatInt(id, 10))
	}
	if err != nil {
		return err
	}
	s.note("info", "settings", "đổi chat ID Telegram thành %d", id)
	s.botChanged()
	return nil
}

// ClearBot xoá token, username và chat ID của bot.
func (s *Service) ClearBot() error {
	for _, k := range []string{kBotToken, kBotUsername, kChatID} {
		if err := s.st.Delete(k); err != nil {
			return err
		}
	}
	s.note("info", "settings", "đã xoá cấu hình bot Telegram")
	s.botChanged()
	return nil
}

// SetupDone cho biết màn hình cài đặt ban đầu đã hoàn tất chưa.
func (s *Service) SetupDone() bool {
	v, _ := s.st.Get(kSetupDone)
	return v == "1"
}

// FinishSetup đánh dấu hoàn tất cài đặt ban đầu (cần đã có mật khẩu).
func (s *Service) FinishSetup() error {
	if !s.PasswordSet() {
		return Errorf("chưa tạo mật khẩu")
	}
	if !s.RedmineConfigured() {
		return Errorf("cần nhập API key Redmine trước khi hoàn tất cài đặt")
	}
	if err := s.st.Set(kSetupDone, "1"); err != nil {
		return err
	}
	s.note("info", "settings", "hoàn tất cài đặt ban đầu")
	return nil
}

// Events trả về sự kiện theo bộ lọc.
func (s *Service) Events(q store.EventQuery) ([]store.Event, error) { return s.st.Events(q) }

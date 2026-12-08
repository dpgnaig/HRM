package app

import (
	"errors"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"hrmgo/internal/redmine/fakeredmine"
	"hrmgo/internal/store"
)

func init() { pbkdf2Iter = 1000 } // test chạy nhanh; mã sản phẩm dùng 600000

type fakeNotifier struct {
	mu   sync.Mutex
	sent []string
}

func (f *fakeNotifier) Notify(text string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.sent = append(f.sent, text)
	return nil
}

func newSvc(t *testing.T, opts Options) *Service {
	t.Helper()
	dir := t.TempDir()
	key, err := store.LoadOrCreateKey(filepath.Join(dir, "k"))
	if err != nil {
		t.Fatal(err)
	}
	st, err := store.Open(filepath.Join(dir, "t.db"), key)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	return New(st, opts)
}

func TestSetupPasswordAndLogin(t *testing.T) {
	s := newSvc(t, Options{})
	if s.PasswordSet() || s.SetupDone() {
		t.Fatal("bản cài mới chưa có mật khẩu")
	}
	if _, err := s.SetupPassword("", "ngắn"); err == nil {
		t.Fatal("mật khẩu quá ngắn phải bị từ chối")
	}
	tok, err := s.SetupPassword("", "mat-khau-tot-1")
	if valid, _ := s.Authenticate(tok); err != nil || !valid {
		t.Fatalf("SetupPassword = %q, %v", tok, err)
	}
	// Chỉ tạo mật khẩu được một lần, nếu không ai cũng chiếm được bản cài đặt.
	if _, err := s.SetupPassword("", "mat-khau-khac-2"); err == nil {
		t.Fatal("tạo mật khẩu lần hai phải bị từ chối")
	}
	if _, err := s.Login("sai-mat-khau", "ip"); !errors.Is(err, ErrBadLogin) {
		t.Fatalf("mật khẩu sai phải ErrBadLogin, được %v", err)
	}
	tok2, err := s.Login("mat-khau-tot-1", "ip")
	if valid, _ := s.Authenticate(tok2); err != nil || !valid {
		t.Fatalf("Login = %v", err)
	}
}

func TestSetupCodeRequired(t *testing.T) {
	s := newSvc(t, Options{RequireSetupCode: true})
	code := s.SetupCode()
	if len(code) != 8 || !s.SetupCodeRequired() {
		t.Fatalf("phải có mã cài đặt 8 số, được %q", code)
	}
	if _, err := s.SetupPassword("00000000", "mat-khau-tot-1"); err == nil && code != "00000000" {
		t.Fatal("mã cài đặt sai phải bị từ chối")
	}
	if s.PasswordSet() {
		t.Fatal("mật khẩu không được lưu khi mã sai")
	}
	if _, err := s.SetupPassword(" "+code+" ", "mat-khau-tot-1"); err != nil {
		t.Fatalf("mã đúng phải được chấp nhận: %v", err)
	}
	if s.SetupCode() != "" || s.SetupCodeRequired() {
		t.Fatal("sau khi tạo mật khẩu không còn cần mã")
	}
}

func TestChangePasswordRevokesOldSessions(t *testing.T) {
	s := newSvc(t, Options{})
	old, _ := s.SetupPassword("", "mat-khau-tot-1")
	if _, err := s.ChangePassword("sai", "mat-khau-moi-2"); err == nil {
		t.Fatal("mật khẩu hiện tại sai phải bị từ chối")
	}
	if _, err := s.ChangePassword("mat-khau-tot-1", "ngắn"); err == nil {
		t.Fatal("mật khẩu mới quá ngắn phải bị từ chối")
	}
	fresh, err := s.ChangePassword("mat-khau-tot-1", "mat-khau-moi-2")
	if err != nil {
		t.Fatal(err)
	}
	if v, _ := s.Authenticate(old); v {
		t.Fatal("phiên cũ vẫn dùng được sau khi đổi mật khẩu")
	}
	if v, _ := s.Authenticate(fresh); !v {
		t.Fatal("phiên mới phải dùng được")
	}
	if _, err := s.Login("mat-khau-tot-1", "ip"); err == nil {
		t.Fatal("mật khẩu cũ không được dùng nữa")
	}
	if _, err := s.Login("mat-khau-moi-2", "ip"); err != nil {
		t.Fatal(err)
	}
}

func TestPasswordHashFormat(t *testing.T) {
	h, err := hashPassword("abc12345")
	if err != nil || !strings.HasPrefix(h, "pbkdf2-sha256$") || strings.Contains(h, "abc12345") {
		t.Fatalf("hash = %q, %v", h, err)
	}
	h2, _ := hashPassword("abc12345")
	if h == h2 {
		t.Fatal("hai lần băm phải khác nhau (salt ngẫu nhiên)")
	}
	if !checkPassword(h, "abc12345") || checkPassword(h, "abc12346") || checkPassword("rác", "abc12345") {
		t.Fatal("kiểm tra mật khẩu sai")
	}
}

func TestIntervalValidationAndPersistence(t *testing.T) {
	s := newSvc(t, Options{})
	if s.Interval() != DefaultInterval {
		t.Fatalf("mặc định phải %s, được %s", DefaultInterval, s.Interval())
	}
	for _, bad := range []time.Duration{0, 5 * time.Second, 25 * time.Hour} {
		if err := s.SetInterval(bad); err == nil {
			t.Errorf("chu kỳ %s phải bị từ chối", bad)
		}
	}
	if err := s.SetInterval(45 * time.Second); err != nil || s.Interval() != 45*time.Second {
		t.Fatalf("SetInterval = %v, interval = %s", err, s.Interval())
	}
	if s.State().IntervalSec != 45 {
		t.Fatal("State phải phản ánh chu kỳ mới")
	}
}

func TestBotSettingsNotifyAndMaskToken(t *testing.T) {
	s := newSvc(t, Options{})
	changes := 0
	s.OnBotChange(func() { changes++ })

	if err := s.SaveBot("123456:SECRET-TOKEN-VALUE", "hrm_bot"); err != nil {
		t.Fatal(err)
	}
	if err := s.SetChatID(-100123); err != nil {
		t.Fatal(err)
	}
	if changes != 2 {
		t.Fatalf("mỗi thay đổi phải báo cho bot nạp lại, được %d lần", changes)
	}
	st := s.State()
	if !st.BotConfigured || st.BotUsername != "hrm_bot" || st.ChatID != -100123 {
		t.Fatalf("State = %+v", st)
	}
	if strings.Contains(st.TokenHint, "SECRET") || !strings.HasPrefix(st.TokenHint, "123456:") {
		t.Fatalf("token hint lộ bí mật hoặc sai: %q", st.TokenHint)
	}
	if tok, ok := s.BotToken(); !ok || tok != "123456:SECRET-TOKEN-VALUE" {
		t.Fatal("phải đọc lại được token đã lưu")
	}
	if err := s.ClearBot(); err != nil {
		t.Fatal(err)
	}
	if st := s.State(); st.BotConfigured || st.ChatID != 0 {
		t.Fatalf("sau ClearBot: %+v", st)
	}
}

func TestFinishSetupNeedsPassword(t *testing.T) {
	s := newSvc(t, Options{})
	if err := s.FinishSetup(); err == nil {
		t.Fatal("chưa có mật khẩu thì không hoàn tất được")
	}
	s.SetupPassword("", "mat-khau-tot-1")
	if err := s.FinishSetup(); err == nil {
		t.Fatal("chưa có API key Redmine thì không hoàn tất được")
	}
	if _, err := s.SetRedmine(fakeredmine.New(t).URL, fakeredmine.GoodKey); err != nil {
		t.Fatal(err)
	}
	if err := s.FinishSetup(); err != nil || !s.SetupDone() {
		t.Fatalf("FinishSetup = %v", err)
	}
}

func TestNoSessionErrors(t *testing.T) {
	s := newSvc(t, Options{})
	if _, err := s.Status(); !errors.Is(err, ErrNoSession) {
		t.Fatalf("Status = %v", err)
	}
	if _, _, err := s.Act("checkin"); !errors.Is(err, ErrNoSession) {
		t.Fatalf("Act = %v", err)
	}
	if _, err := s.CheckSession(); !errors.Is(err, ErrNoSession) {
		t.Fatalf("CheckSession = %v", err)
	}
	if _, ok := s.SessionInfo(); ok || s.State().HasCookie {
		t.Fatal("chưa có cookie thì không có session")
	}
}

func TestApplyCookieRejectsBadInputWithoutNetwork(t *testing.T) {
	s := newSvc(t, Options{})
	for _, bad := range []string{"", "   ", "\"\"", "a=1\nb=2", strings.Repeat("x", 5000)} {
		_, _, err := s.ApplyCookie(bad)
		if _, ok := IsUserError(err); !ok {
			t.Errorf("ApplyCookie(%.20q) = %v, muốn UserError", bad, err)
		}
	}
	if s.State().HasCookie {
		t.Fatal("cookie bị từ chối không được lưu")
	}
}

func TestAttendanceFallsBackToStoredData(t *testing.T) {
	s := newSvc(t, Options{})
	s.st.SaveAttendance([]store.Attendance{{Day: "2026-11-02", Date: "2026-11-02", In: "08:00"}})
	res, err := s.Attendance("2026-11-01", "2026-11-30")
	if err != nil || !res.Stale || res.Warning == "" || len(res.Rows) != 1 {
		t.Fatalf("res = %+v, err = %v", res, err)
	}
	if _, err := s.Attendance("bad", "2026-11-30"); err == nil {
		t.Fatal("ngày sai phải báo lỗi")
	}
	if _, err := s.Attendance("2026-12-01", "2026-11-01"); err == nil {
		t.Fatal("khoảng ngày ngược phải báo lỗi")
	}
}

func TestNotifyGoesToNotifier(t *testing.T) {
	s := newSvc(t, Options{})
	s.Notify("không có ai nhận, không được panic")
	n := &fakeNotifier{}
	s.SetNotifier(n)
	s.Notify("xin chào")
	if len(n.sent) != 1 || n.sent[0] != "xin chào" {
		t.Fatalf("sent = %v", n.sent)
	}
}

func TestWorkStart(t *testing.T) {
	s := newSvc(t, Options{})
	if s.State().WorkStart != "" {
		t.Fatal("mặc định chưa đặt giờ vào làm")
	}
	for _, bad := range []string{"25:00", "8h30", "08:60", "abc"} {
		if _, ok := IsUserError(s.SetWorkStart(bad)); !ok {
			t.Errorf("giờ %q phải bị từ chối bằng UserError", bad)
		}
	}
	// "8:30" được chấp nhận và chuẩn hoá thành "08:30".
	if err := s.SetWorkStart(" 8:30 "); err != nil || s.State().WorkStart != "08:30" {
		t.Fatalf("SetWorkStart(8:30) = %v, state = %q", err, s.State().WorkStart)
	}
	if err := s.SetWorkStart("09:15"); err != nil || s.State().WorkStart != "09:15" {
		t.Fatalf("SetWorkStart = %v, state = %q", err, s.State().WorkStart)
	}
	if err := s.SetWorkStart(""); err != nil || s.State().WorkStart != "" {
		t.Fatal("chuỗi rỗng phải xoá giờ vào làm")
	}
}

func TestClearData(t *testing.T) {
	s := newSvc(t, Options{})
	s.st.SaveAttendance([]store.Attendance{{Day: "2026-11-02", Date: "2026-11-02", In: "08:00"}})
	s.st.SetSecret(kCookie, "a=1")
	s.st.Set(kName, "An")
	s.st.Set(kEmployeeCode, "E1")
	s.note("info", "system", "một sự kiện")

	if err := s.ClearAttendance(); err != nil {
		t.Fatal(err)
	}
	if rows, _ := s.st.LoadAttendance("2026-01-01", "2026-12-31"); len(rows) != 0 {
		t.Fatal("chấm công chưa bị xoá")
	}
	if err := s.ClearCookie(); err != nil {
		t.Fatal(err)
	}
	if _, ok, _ := s.st.GetSecret(kCookie); ok || s.State().HasCookie || s.State().Name != "" {
		t.Fatal("cookie và thông tin nhân viên phải bị xoá")
	}
	if err := s.ClearLogs(); err != nil {
		t.Fatal(err)
	}
	// ClearLogs ghi một sự kiện báo việc vừa xoá; chỉ còn đúng sự kiện đó.
	if ev, _ := s.Events(store.EventQuery{}); len(ev) != 1 {
		t.Fatalf("còn %d sự kiện", len(ev))
	}
}

func TestResetRequiresPasswordAndWipesEverything(t *testing.T) {
	s := newSvc(t, Options{RequireSetupCode: true})
	tok, err := s.SetupPassword(s.SetupCode(), "mat-khau-tot-1")
	if err != nil {
		t.Fatal(err)
	}
	s.SetRedmine(fakeredmine.New(t).URL, fakeredmine.GoodKey)
	s.FinishSetup()
	s.SetInterval(30 * time.Second)
	s.SaveBot("123:abc", "bot")
	s.SetChatID(5)
	changes := 0
	s.OnBotChange(func() { changes++ })

	if err := s.Reset("sai-mat-khau"); err == nil {
		t.Fatal("sai mật khẩu thì không được reset")
	}
	if !s.PasswordSet() {
		t.Fatal("reset thất bại không được xoá gì")
	}
	if err := s.Reset("mat-khau-tot-1"); err != nil {
		t.Fatal(err)
	}
	st := s.State()
	if st.PasswordSet || st.SetupDone || st.BotConfigured || st.ChatID != 0 || st.IntervalSec != int(DefaultInterval.Seconds()) {
		t.Fatalf("State sau reset = %+v", st)
	}
	if v, _ := s.Authenticate(tok); v {
		t.Fatal("phiên cũ phải mất hiệu lực sau reset")
	}
	if changes != 1 {
		t.Fatalf("bot phải được báo nạp lại, được %d lần", changes)
	}
	// Quay về chưa cài đặt: cần mã cài đặt mới.
	if !s.SetupCodeRequired() || s.SetupCode() == "" {
		t.Fatal("sau reset phải có mã cài đặt mới")
	}
}

package bot

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"hrmgo/internal/app"
	"hrmgo/internal/store"
	"hrmgo/internal/telegram"
)

const token = "123:abc"

// fakeAPI là Bot API giả ghi lại các lệnh gọi.
type fakeAPI struct {
	mu       sync.Mutex
	calls    []string
	texts    []string // nội dung các sendMessage
	chats    []int64  // chat nhận từng sendMessage
	remain   []telegram.Update
	badPhoto int // số ảnh gửi lên không phải PNG
}

func (f *fakeAPI) method(m string) int {
	f.mu.Lock()
	defer f.mu.Unlock()
	n := 0
	for _, c := range f.calls {
		if c == m {
			n++
		}
	}
	return n
}

// sent đếm mọi tin bot gửi, cả chữ lẫn ảnh.
func (f *fakeAPI) sent() int { return f.method("sendMessage") + f.method("sendPhoto") }

func (f *fakeAPI) lastText() string {
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.texts) == 0 {
		return ""
	}
	return f.texts[len(f.texts)-1]
}

func newFake(t *testing.T) (*fakeAPI, *httptest.Server) {
	t.Helper()
	f := &fakeAPI{}
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		m := strings.TrimPrefix(r.URL.Path, "/bot"+token+"/")
		var body map[string]any
		if m == "sendPhoto" {
			_ = r.ParseMultipartForm(10 << 20)
			body = map[string]any{"caption": r.FormValue("caption")}
			if f, _, err := r.FormFile("photo"); err == nil {
				buf := make([]byte, 8)
				_, _ = f.Read(buf)
				body["png"] = string(buf[1:4]) == "PNG"
			}
		} else {
			_ = json.NewDecoder(r.Body).Decode(&body)
		}
		f.mu.Lock()
		f.calls = append(f.calls, m)
		if m == "sendMessage" {
			f.texts = append(f.texts, body["text"].(string))
			f.chats = append(f.chats, 0)
		}
		if m == "sendPhoto" {
			f.texts = append(f.texts, body["caption"].(string))
			f.chats = append(f.chats, 0)
			if ok, _ := body["png"].(bool); !ok {
				f.badPhoto++
			}
		}
		var ups []telegram.Update
		if m == "getUpdates" {
			// Giống Telegram: tin chỉ mất đi khi được xác nhận bằng offset (> ID của tin, hoặc -1).
			off, _ := body["offset"].(float64)
			if off == -1 {
				if n := len(f.remain); n > 0 {
					ups = f.remain[n-1:]
				}
				f.remain = nil
			} else {
				kept := f.remain[:0]
				for _, u := range f.remain {
					if off <= 0 || u.ID >= int64(off) {
						kept = append(kept, u)
					}
				}
				f.remain = kept
				ups = append(ups, kept...)
			}
		}
		f.mu.Unlock()
		if m == "getUpdates" {
			if len(ups) == 0 {
				time.Sleep(50 * time.Millisecond) // giả lập long polling
			}
			json.NewEncoder(w).Encode(map[string]any{"ok": true, "result": ups})
			return
		}
		json.NewEncoder(w).Encode(map[string]any{"ok": true, "result": true})
	}))
	t.Cleanup(ts.Close)
	return f, ts
}

func newSvc(t *testing.T) *app.Service {
	t.Helper()
	dir := t.TempDir()
	key, _ := store.LoadOrCreateKey(filepath.Join(dir, "k"))
	st, err := store.Open(filepath.Join(dir, "t.db"), key)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	return app.New(st, app.Options{})
}

func update(chat int64, text string) telegram.Update {
	var u telegram.Update
	u.Message.MessageID = 9
	u.Message.Text = text
	u.Message.Chat.ID = chat
	return u
}

func TestCommandsAnsweredOnlyForConfiguredChat(t *testing.T) {
	f, ts := newFake(t)
	m := NewManager(newSvc(t))
	m.api = ts.URL
	c := &telegram.Client{Token: token, API: ts.URL}

	m.handle(c, 42, update(999, "/help")) // chat lạ
	if f.sent() != 0 {
		t.Fatal("chat lạ không được nhận phản hồi")
	}
	m.handle(c, 42, update(42, "/help"))
	if f.sent() != 1 || !strings.Contains(f.lastText(), "/check_in") {
		t.Fatalf("phải trả lời bảng lệnh: %q", f.lastText())
	}
	m.handle(c, 42, update(42, "không phải lệnh"))
	if f.sent() != 1 {
		t.Fatal("tin không phải lệnh phải bị bỏ qua")
	}
	m.handle(c, 42, update(42, "/khong-co"))
	if !strings.HasPrefix(f.lastText(), "Lệnh không hỗ trợ") {
		t.Fatalf("lệnh lạ: %q", f.lastText())
	}
	// Hậu tố @tenbot trong nhóm được bỏ qua.
	m.handle(c, 42, update(42, "/HELP@hrm_bot"))
	if !strings.Contains(f.lastText(), "/check_in") {
		t.Fatalf("lệnh có @bot: %q", f.lastText())
	}
}

func TestHRMCommandsWithoutCookie(t *testing.T) {
	f, ts := newFake(t)
	m := NewManager(newSvc(t))
	c := &telegram.Client{Token: token, API: ts.URL}
	for _, cmd := range []string{"/status", "/check_in", "/check_out", "/logs", "/session"} {
		m.handle(c, 42, update(42, cmd))
		if !strings.Contains(f.lastText(), "Chưa có cookie HRM") {
			t.Errorf("%s khi chưa có cookie: %q", cmd, f.lastText())
		}
	}
}

func TestLogsRejectsBadArguments(t *testing.T) {
	f, ts := newFake(t)
	m := NewManager(newSvc(t))
	c := &telegram.Client{Token: token, API: ts.URL}
	m.handle(c, 42, update(42, "/logs 2026-11-01"))
	if !strings.HasPrefix(f.lastText(), "Cú pháp") {
		t.Fatalf("thiếu tham số: %q", f.lastText())
	}
	m.handle(c, 42, update(42, "/logs 2026-13-45 2026-11-01"))
	if !strings.Contains(f.lastText(), "không đúng định dạng") {
		t.Fatalf("ngày sai: %q", f.lastText())
	}
}

// Tin chứa cookie phải bị xoá trước mọi bước khác, kể cả khi cookie bị từ chối.
func TestCookieMessageAlwaysDeleted(t *testing.T) {
	f, ts := newFake(t)
	m := NewManager(newSvc(t))
	c := &telegram.Client{Token: token, API: ts.URL}

	m.handle(c, 42, update(42, "/cookie"))
	if f.method("deleteMessage") != 1 || !strings.Contains(f.lastText(), "/cookie <cookie HRM>") {
		t.Fatalf("không kèm cookie: deleted=%d text=%q", f.method("deleteMessage"), f.lastText())
	}
	m.handle(c, 42, update(42, "/cookie a=1\nb=2")) // định dạng sai, bị từ chối trước khi gọi HRM
	if f.method("deleteMessage") != 2 || !strings.HasPrefix(f.lastText(), "❌") {
		t.Fatalf("cookie sai: deleted=%d text=%q", f.method("deleteMessage"), f.lastText())
	}
	for _, tx := range f.texts {
		if strings.Contains(tx, "a=1") {
			t.Fatal("phản hồi không được lặp lại nội dung cookie")
		}
	}
}

func TestReloadStartsAndStopsPolling(t *testing.T) {
	f, ts := newFake(t)
	svc := newSvc(t)
	m := NewManager(svc)
	m.api = ts.URL
	svc.OnBotChange(m.Reload)
	t.Cleanup(m.Stop) // dừng trước khi máy chủ giả đóng

	m.Reload()
	if m.Running() {
		t.Fatal("chưa có token và chat thì không chạy")
	}
	svc.SaveBot(token, "hrm_bot")
	if m.Running() {
		t.Fatal("chưa có chat ID thì không chạy")
	}
	svc.SetChatID(42)
	if !m.Running() {
		t.Fatal("đủ token và chat ID thì phải chạy")
	}

	// Chờ vòng lặp qua bước bỏ tin cũ rồi mới gửi tin mới, nếu không tin mới bị coi là tin cũ.
	deadline := time.Now().Add(3 * time.Second)
	for f.method("getUpdates") < 2 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	f.mu.Lock()
	f.remain = []telegram.Update{update(42, "/help")}
	f.mu.Unlock()
	deadline = time.Now().Add(3 * time.Second)
	for f.sent() == 0 && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if f.sent() == 0 {
		t.Fatal("vòng nhận lệnh không xử lý tin mới")
	}

	svc.ClearBot()
	if m.Running() {
		t.Fatal("xoá cấu hình bot phải dừng vòng nhận lệnh")
	}
	m.Stop() // gọi lại không được treo hay panic
}

func TestNotifyNeedsConfiguration(t *testing.T) {
	f, ts := newFake(t)
	svc := newSvc(t)
	m := NewManager(svc)
	m.api = ts.URL
	if err := m.Notify("x"); err == nil {
		t.Fatal("chưa cấu hình phải báo lỗi")
	}
	svc.SaveBot(token, "hrm_bot")
	svc.SetChatID(42)
	if err := m.Notify("xin chào"); err != nil || f.lastText() != "xin chào" {
		t.Fatalf("Notify = %v, text = %q", err, f.lastText())
	}
}

func TestDetectWaitsForNewMessage(t *testing.T) {
	f, ts := newFake(t)
	svc := newSvc(t)
	m := NewManager(svc)
	m.api = ts.URL
	ctx := context.Background()

	if _, err := m.Detect(ctx, "", 0); err == nil {
		t.Fatal("chưa có token phải báo lỗi")
	}
	// Chưa có tin và không chờ: trả về rỗng ngay.
	if chats, err := m.Detect(ctx, token, 0); err != nil || len(chats) != 0 {
		t.Fatalf("Detect không chờ = %v, %v", chats, err)
	}
	// Người dùng bấm tìm rồi mới nhắn cho bot: Detect phải chờ và bắt được tin mới.
	go func() {
		time.Sleep(150 * time.Millisecond)
		u := update(77, "hi")
		u.Message.Chat.FirstName = "An"
		u.Message.Chat.Type = "private"
		f.mu.Lock()
		f.remain = []telegram.Update{u}
		f.mu.Unlock()
	}()
	start := time.Now()
	chats, err := m.Detect(ctx, token, 5*time.Second)
	if err != nil || len(chats) != 1 || chats[0].ID != 77 {
		t.Fatalf("Detect có chờ = %v, %v", chats, err)
	}
	if time.Since(start) > 3*time.Second {
		t.Fatalf("phải trả về ngay khi có tin, mất %s", time.Since(start))
	}
	// Tìm lại vẫn thấy (getUpdates không xác nhận tin).
	if chats, _ := m.Detect(ctx, token, 0); len(chats) != 1 {
		t.Fatal("tin chưa xác nhận phải còn thấy ở lần tìm sau")
	}
}

func TestDetectWhileRunningUsesSeenChats(t *testing.T) {
	f, ts := newFake(t)
	svc := newSvc(t)
	m := NewManager(svc)
	m.api = ts.URL
	svc.OnBotChange(m.Reload)
	t.Cleanup(m.Stop)
	svc.SaveBot(token, "hrm_bot")
	svc.SetChatID(42)

	deadline := time.Now().Add(3 * time.Second)
	for f.method("getUpdates") < 2 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	// Tin từ chat khác (chưa được phép) vẫn được ghi nhận để gợi ý chat ID.
	u := update(99, "hello")
	u.ID = 5
	u.Message.Chat.Title = "Nhóm mới"
	f.mu.Lock()
	f.remain = []telegram.Update{u}
	f.mu.Unlock()

	chats, err := m.Detect(context.Background(), "", 3*time.Second)
	if err != nil || len(chats) == 0 {
		t.Fatalf("Detect khi đang chạy = %v, %v", chats, err)
	}
	found := false
	for _, c := range chats {
		found = found || c.ID == 99
	}
	if !found {
		t.Fatalf("phải thấy chat 99: %v", chats)
	}
}

// Báo cáo phải được gửi dưới dạng ảnh PNG kèm chú thích chữ.
func TestRepliesAreSentAsPNGPhotos(t *testing.T) {
	f, ts := newFake(t)
	m := NewManager(newSvc(t))
	c := &telegram.Client{Token: token, API: ts.URL}

	m.handle(c, 42, update(42, "/help"))
	m.handle(c, 42, update(42, "/status")) // chưa có cookie: ảnh thông báo
	if f.method("sendPhoto") != 2 || f.method("sendMessage") != 0 {
		t.Fatalf("muốn 2 ảnh và 0 tin chữ, được %d ảnh, %d chữ", f.method("sendPhoto"), f.method("sendMessage"))
	}
	f.mu.Lock()
	bad := f.badPhoto
	f.mu.Unlock()
	if bad != 0 {
		t.Fatalf("%d ảnh gửi lên không phải PNG", bad)
	}
}

func TestLoginCommand(t *testing.T) {
	f, ts := newFake(t)
	m := NewManager(newSvc(t))
	c := &telegram.Client{Token: token, API: ts.URL}

	m.handle(c, 42, update(42, "/login"))
	if !strings.Contains(f.lastText(), "Chưa bật điều khiển từ xa") {
		t.Fatalf("chưa cấu hình: %q", f.lastText())
	}

	m.Login = func(context.Context) (string, error) { return "https://x.vercel.app/login#tok", nil }
	m.handle(c, 42, update(42, "/login"))
	if !strings.Contains(f.lastText(), "https://x.vercel.app/login#tok") {
		t.Fatalf("phải gửi link: %q", f.lastText())
	}

	m.Login = func(context.Context) (string, error) { return "", app.Errorf("mã bí mật sai") }
	m.handle(c, 42, update(42, "/login"))
	if !strings.Contains(f.lastText(), "Mã bí mật sai") {
		t.Fatalf("lỗi người dùng phải hiện rõ: %q", f.lastText())
	}

	// Chat lạ không bao giờ nhận được link.
	before := f.sent()
	called := false
	m.Login = func(context.Context) (string, error) { called = true; return "link", nil }
	m.handle(c, 42, update(99, "/login"))
	if called || f.sent() != before {
		t.Fatal("chat lạ không được tạo hay nhận link đăng nhập")
	}
}

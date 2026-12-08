package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"hrmgo/internal/app"
	"hrmgo/internal/redmine/fakeredmine"
	"hrmgo/internal/store"
	"hrmgo/internal/telegram"
	"hrmgo/internal/webui"
)

const goodToken = "123456:GOOD-TOKEN-VALUE"

// fakeBot thay Manager: ghi nhận lời gọi mà không chạm mạng.
type fakeBot struct {
	lastWait time.Duration
	chats    []telegram.Chat
	notified []string
	running  bool
}

func (f *fakeBot) Detect(_ context.Context, _ string, wait time.Duration) ([]telegram.Chat, error) {
	f.lastWait = wait
	return f.chats, nil
}
func (f *fakeBot) Notify(t string) error { f.notified = append(f.notified, t); return nil }
func (f *fakeBot) Running() bool         { return f.running }

type env struct {
	svc *app.Service
	bot *fakeBot
	rm  *fakeredmine.Server // Redmine giả
	h   http.Handler
}

// setRedmine lưu API key Redmine hợp lệ (trỏ về Redmine giả), điều kiện để hoàn tất cài đặt.
func (e *env) setRedmine(t *testing.T, c *client) {
	t.Helper()
	if w := c.do("PUT", "/api/settings/redmine", map[string]any{"url": e.rm.URL, "key": fakeredmine.GoodKey}, true); w.Code != 200 {
		t.Fatalf("lưu Redmine = %d %s", w.Code, w.Body)
	}
}

// newEnv tạo Server với Bot API giả (chỉ token goodToken hợp lệ).
func newEnv(t *testing.T, opts app.Options) *env {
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

	tg := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/bot"+goodToken+"/getMe") {
			json.NewEncoder(w).Encode(map[string]any{"ok": true, "result": map[string]any{"username": "hrm_bot"}})
			return
		}
		w.WriteHeader(401)
		json.NewEncoder(w).Encode(map[string]any{"ok": false, "description": "Unauthorized"})
	}))
	t.Cleanup(tg.Close)

	svc := app.New(st, opts)
	bot := &fakeBot{}
	srv := New(svc, bot, webui.Dist())
	srv.tgAPI = tg.URL
	return &env{svc: svc, bot: bot, rm: fakeredmine.New(t), h: srv.Handler()}
}

type client struct {
	t      *testing.T
	h      http.Handler
	cookie *http.Cookie
}

func (c *client) do(method, path string, body any, csrf bool) *httptest.ResponseRecorder {
	var rd *bytes.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	} else {
		rd = bytes.NewReader(nil)
	}
	req := httptest.NewRequest(method, path, rd)
	req.Header.Set("Content-Type", "application/json")
	if csrf {
		req.Header.Set(csrfHeader, csrfValue)
	}
	if c.cookie != nil {
		req.AddCookie(c.cookie)
	}
	w := httptest.NewRecorder()
	c.h.ServeHTTP(w, req)
	return w
}

// keepSession ghi nhớ cookie phiên mà server vừa đặt.
func (c *client) keepSession(w *httptest.ResponseRecorder) {
	for _, ck := range w.Result().Cookies() {
		if ck.Name == sessionCookie {
			if ck.MaxAge >= 0 && (!ck.HttpOnly || ck.SameSite != http.SameSiteStrictMode) {
				c.t.Fatal("cookie phiên thiếu HttpOnly hoặc SameSite=Strict")
			}
			c.cookie = ck
		}
	}
}

func (e *env) anon(t *testing.T) *client { return &client{t: t, h: e.h} }

// owner tạo mật khẩu và trả về client đã đăng nhập.
func (e *env) owner(t *testing.T) *client {
	t.Helper()
	c := e.anon(t)
	w := c.do("POST", "/api/setup/password", map[string]any{"password": "mat-khau-tot-1"}, true)
	if w.Code != 200 {
		t.Fatalf("setup password: %d %s", w.Code, w.Body)
	}
	c.keepSession(w)
	if c.cookie == nil {
		t.Fatal("không có cookie phiên sau khi tạo mật khẩu")
	}
	return c
}

func jsonBody(t *testing.T, w *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &m); err != nil {
		t.Fatalf("không phải JSON: %s", w.Body)
	}
	return m
}

func TestSetupFlowAndAuth(t *testing.T) {
	e := newEnv(t, app.Options{})
	anon := e.anon(t)

	info := jsonBody(t, anon.do("GET", "/api/setup", nil, false))
	if info["password_set"] != false || info["setup_done"] != false || info["setup_code_required"] != false {
		t.Fatalf("setup info = %v", info)
	}
	if w := anon.do("GET", "/api/state", nil, false); w.Code != 401 {
		t.Fatalf("chưa đăng nhập phải 401, được %d", w.Code)
	}
	if w := anon.do("POST", "/api/setup/password", map[string]any{"password": "mat-khau-tot-1"}, false); w.Code != 403 {
		t.Fatalf("thiếu header CSRF phải 403, được %d", w.Code)
	}
	if w := anon.do("POST", "/api/setup/password", map[string]any{"password": "ngắn"}, true); w.Code != 400 {
		t.Fatalf("mật khẩu ngắn phải 400, được %d", w.Code)
	}

	owner := e.owner(t)
	if w := owner.do("GET", "/api/state", nil, false); w.Code != 200 {
		t.Fatalf("state = %d %s", w.Code, w.Body)
	}
	// Đã có mật khẩu thì không tạo lại được, kể cả khi đang đăng nhập.
	if w := anon.do("POST", "/api/setup/password", map[string]any{"password": "mat-khau-khac-2"}, true); w.Code != 400 {
		t.Fatalf("tạo mật khẩu lần hai phải 400, được %d", w.Code)
	}
	if info := jsonBody(t, anon.do("GET", "/api/setup", nil, false)); info["password_set"] != true {
		t.Fatalf("setup info sau khi tạo = %v", info)
	}

	// Hoàn tất cài đặt cần API key Redmine.
	if w := owner.do("POST", "/api/setup/finish", nil, true); w.Code != 400 || !strings.Contains(w.Body.String(), "Redmine") {
		t.Fatalf("chưa có Redmine thì finish phải 400, được %d %s", w.Code, w.Body)
	}
	e.setRedmine(t, owner)
	if w := owner.do("POST", "/api/setup/finish", nil, true); w.Code != 200 {
		t.Fatalf("finish = %d %s", w.Code, w.Body)
	}
	if info := jsonBody(t, anon.do("GET", "/api/setup", nil, false)); info["setup_done"] != true {
		t.Fatal("setup_done phải true")
	}

	// Đăng nhập lại bằng mật khẩu.
	if w := anon.do("POST", "/api/login", map[string]any{"password": "sai-mat-khau"}, true); w.Code != 401 {
		t.Fatalf("mật khẩu sai phải 401, được %d", w.Code)
	}
	w := anon.do("POST", "/api/login", map[string]any{"password": "mat-khau-tot-1"}, true)
	if w.Code != 200 {
		t.Fatalf("login = %d %s", w.Code, w.Body)
	}
	again := e.anon(t)
	again.keepSession(w)
	if w := again.do("GET", "/api/state", nil, false); w.Code != 200 {
		t.Fatalf("state sau login = %d", w.Code)
	}
	// Không còn chức năng đăng xuất.
	if w := again.do("POST", "/api/logout", nil, true); w.Code != 404 {
		t.Fatalf("/api/logout không còn tồn tại, được %d", w.Code)
	}
}

func TestSetupCodeRequiredOverHTTP(t *testing.T) {
	e := newEnv(t, app.Options{RequireSetupCode: true})
	anon := e.anon(t)
	if info := jsonBody(t, anon.do("GET", "/api/setup", nil, false)); info["setup_code_required"] != true {
		t.Fatalf("phải đòi mã cài đặt: %v", info)
	}
	if w := anon.do("POST", "/api/setup/password", map[string]any{"password": "mat-khau-tot-1", "setup_code": "00000000"}, true); w.Code != 400 && e.svc.SetupCode() != "00000000" {
		t.Fatalf("mã sai phải 400, được %d", w.Code)
	}
	if e.svc.PasswordSet() {
		t.Fatal("mật khẩu không được tạo khi mã sai")
	}
	code := e.svc.SetupCode()
	if w := anon.do("POST", "/api/setup/password", map[string]any{"password": "mat-khau-tot-1", "setup_code": code}, true); w.Code != 200 {
		t.Fatalf("mã đúng phải 200, được %d %s", w.Code, w.Body)
	}
}

func TestLoginRateLimit(t *testing.T) {
	e := newEnv(t, app.Options{})
	e.owner(t)
	anon := e.anon(t)
	var last int
	for i := 0; i < loginFailLimit+2; i++ {
		last = anon.do("POST", "/api/login", map[string]any{"password": "sai-mat-khau"}, true).Code
	}
	if last != 429 {
		t.Fatalf("sau nhiều lần sai phải 429, được %d", last)
	}
	// Bị khoá thì đúng mật khẩu cũng chưa vào được.
	if w := anon.do("POST", "/api/login", map[string]any{"password": "mat-khau-tot-1"}, true); w.Code != 429 {
		t.Fatalf("đang bị khoá phải 429, được %d", w.Code)
	}
}

func TestCSRFOriginCheck(t *testing.T) {
	e := newEnv(t, app.Options{})
	post := func(host, origin, fetchSite string, withHeader bool) int {
		req := httptest.NewRequest("POST", "/api/login", strings.NewReader(`{"password":"x"}`))
		if host != "" {
			req.Host = host
		}
		if withHeader {
			req.Header.Set(csrfHeader, csrfValue)
		}
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		if fetchSite != "" {
			req.Header.Set("Sec-Fetch-Site", fetchSite)
		}
		w := httptest.NewRecorder()
		e.h.ServeHTTP(w, req)
		return w.Code
	}
	// 400 nghĩa là qua được CSRF (thân yêu cầu cố tình không hợp lệ ở bước sau); 403 là bị chặn.
	cases := []struct {
		name                    string
		host, origin, fetchSite string
		header                  bool
		want403                 bool
	}{
		{"thiếu header tuỳ biến", "127.0.0.1:8080", "", "", false, true},
		{"không có Origin, client không phải trình duyệt", "127.0.0.1:8080", "", "", true, false},
		{"Origin trùng Host", "127.0.0.1:8080", "http://127.0.0.1:8080", "", true, false},
		{"Origin khác Host, trình duyệt cũ không có Sec-Fetch-Site", "127.0.0.1:8080", "http://evil.example", "", true, true},
		// Dev qua Vite hoặc reverse proxy: proxy đổi Host nhưng trình duyệt vẫn báo same-origin.
		{"proxy đổi Host, trình duyệt báo same-origin", "127.0.0.1:8080", "http://localhost:5173", "same-origin", true, false},
		{"cross-site bị chặn dù Origin trùng Host", "127.0.0.1:8080", "http://127.0.0.1:8080", "cross-site", true, true},
		{"same-site (cổng khác) bị chặn", "127.0.0.1:8080", "http://127.0.0.1:5173", "same-site", true, true},
	}
	for _, c := range cases {
		code := post(c.host, c.origin, c.fetchSite, c.header)
		if c.want403 && code != 403 || !c.want403 && code == 403 {
			t.Errorf("%s: được %d, want403=%v", c.name, code, c.want403)
		}
	}
}
func TestTelegramSettings(t *testing.T) {
	e := newEnv(t, app.Options{})
	o := e.owner(t)

	// Token sai bị từ chối ở cả verify và save.
	if w := o.do("POST", "/api/telegram/verify", map[string]any{"token": "000:bad"}, true); w.Code != 400 {
		t.Fatalf("verify token sai = %d", w.Code)
	}
	if w := o.do("PUT", "/api/settings/telegram", map[string]any{"token": "000:bad"}, true); w.Code != 400 {
		t.Fatalf("save token sai = %d", w.Code)
	}
	// Chat ID đặt trước token thì bị từ chối.
	if w := o.do("PUT", "/api/settings/telegram", map[string]any{"chat_id": "42"}, true); w.Code != 400 {
		t.Fatalf("chat ID trước token phải 400, được %d", w.Code)
	}

	w := o.do("POST", "/api/telegram/verify", map[string]any{"token": goodToken}, true)
	if w.Code != 200 || jsonBody(t, w)["username"] != "hrm_bot" {
		t.Fatalf("verify = %d %s", w.Code, w.Body)
	}
	if w := o.do("PUT", "/api/settings/telegram", map[string]any{"token": goodToken}, true); w.Code != 200 {
		t.Fatalf("save token = %d %s", w.Code, w.Body)
	}
	if w := o.do("PUT", "/api/settings/telegram", map[string]any{"chat_id": "abc"}, true); w.Code != 400 {
		t.Fatalf("chat ID không phải số phải 400, được %d", w.Code)
	}
	// Chat ID là số âm lớn (nhóm), truyền dạng chuỗi.
	if w := o.do("PUT", "/api/settings/telegram", map[string]any{"chat_id": "-1001234567890"}, true); w.Code != 200 {
		t.Fatalf("save chat ID = %d %s", w.Code, w.Body)
	}

	w = o.do("GET", "/api/state", nil, false)
	if strings.Contains(w.Body.String(), "GOOD-TOKEN-VALUE") {
		t.Fatalf("state không được lộ token: %s", w.Body)
	}
	bot := jsonBody(t, w)["bot"].(map[string]any)
	if bot["configured"] != true || bot["username"] != "hrm_bot" || bot["chat_id"] != "-1001234567890" ||
		!strings.HasPrefix(bot["token_hint"].(string), "123456:") {
		t.Fatalf("bot state = %v", bot)
	}

	// Gợi ý chat và gửi tin thử đi qua Bot.
	e.bot.chats = []telegram.Chat{{ID: 77, Type: "private", FirstName: "An"}}
	w = o.do("POST", "/api/telegram/chats", map[string]any{"wait_seconds": 45}, true)
	if e.bot.lastWait != 45*time.Second {
		t.Fatalf("wait_seconds phải được truyền cho bot, được %s", e.bot.lastWait)
	}
	o.do("POST", "/api/telegram/chats", map[string]any{"wait_seconds": 9999}, true)
	if e.bot.lastWait != 60*time.Second {
		t.Fatalf("thời gian chờ phải bị giới hạn 60s, được %s", e.bot.lastWait)
	}
	o.do("POST", "/api/telegram/chats", map[string]any{"wait_seconds": -5}, true)
	if e.bot.lastWait != 0 {
		t.Fatalf("số âm phải thành 0, được %s", e.bot.lastWait)
	}
	w = o.do("POST", "/api/telegram/chats", map[string]any{}, true)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"id":"77"`) || !strings.Contains(w.Body.String(), `"name":"An"`) {
		t.Fatalf("chats = %d %s", w.Code, w.Body)
	}
	if w := o.do("POST", "/api/telegram/test", nil, true); w.Code != 200 || len(e.bot.notified) != 1 {
		t.Fatalf("test = %d, notified = %v", w.Code, e.bot.notified)
	}

	// Xoá cấu hình bot.
	if w := o.do("DELETE", "/api/settings/telegram", nil, true); w.Code != 200 {
		t.Fatalf("clear = %d", w.Code)
	}
	bot = jsonBody(t, o.do("GET", "/api/state", nil, false))["bot"].(map[string]any)
	if bot["configured"] != false || bot["chat_id"] != "" {
		t.Fatalf("sau khi xoá: %v", bot)
	}
}

func TestIntervalAndCookieValidation(t *testing.T) {
	e := newEnv(t, app.Options{})
	o := e.owner(t)

	if w := o.do("PUT", "/api/settings/interval", map[string]any{"seconds": 3}, true); w.Code != 400 {
		t.Fatalf("chu kỳ 3s phải 400, được %d", w.Code)
	}
	if w := o.do("PUT", "/api/settings/interval", map[string]any{"seconds": 90}, true); w.Code != 200 {
		t.Fatalf("chu kỳ 90s phải 200, được %d %s", w.Code, w.Body)
	}
	if got := jsonBody(t, o.do("GET", "/api/state", nil, false))["interval_sec"]; got != float64(90) {
		t.Fatalf("interval_sec = %v", got)
	}

	w := o.do("PUT", "/api/cookie", map[string]any{"cookie": "  "}, true)
	if w.Code != 400 || !strings.Contains(w.Body.String(), "chưa nhập cookie") {
		t.Fatalf("cookie rỗng = %d %s", w.Code, w.Body)
	}
	if w := o.do("PUT", "/api/cookie", map[string]any{"cookie": "a=1"}, false); w.Code != 403 {
		t.Fatalf("PUT thiếu CSRF phải 403, được %d", w.Code)
	}
}

func TestChangePassword(t *testing.T) {
	e := newEnv(t, app.Options{})
	o := e.owner(t)
	if w := o.do("PUT", "/api/password", map[string]any{"current": "sai", "new": "mat-khau-moi-2"}, true); w.Code != 400 {
		t.Fatalf("mật khẩu hiện tại sai phải 400, được %d", w.Code)
	}
	w := o.do("PUT", "/api/password", map[string]any{"current": "mat-khau-tot-1", "new": "mat-khau-moi-2"}, true)
	if w.Code != 200 {
		t.Fatalf("đổi mật khẩu = %d %s", w.Code, w.Body)
	}
	// Phiên cũ mất hiệu lực, phiên mới (cookie vừa đặt) dùng được.
	if w2 := o.do("GET", "/api/state", nil, false); w2.Code != 401 {
		t.Fatalf("phiên cũ phải 401, được %d", w2.Code)
	}
	o.keepSession(w)
	if w2 := o.do("GET", "/api/state", nil, false); w2.Code != 200 {
		t.Fatalf("phiên mới phải 200, được %d", w2.Code)
	}
}

func TestHRMEndpointsWithoutSession(t *testing.T) {
	e := newEnv(t, app.Options{})
	o := e.owner(t)
	for _, p := range []string{"/api/status", "/api/session"} {
		if w := o.do("GET", p, nil, false); w.Code != 409 || !strings.Contains(w.Body.String(), "no_session") {
			t.Fatalf("%s = %d %s", p, w.Code, w.Body)
		}
	}
	for _, p := range []string{"/api/check_in", "/api/check_out"} {
		if w := o.do("POST", p, nil, true); w.Code != 409 {
			t.Fatalf("%s = %d", p, w.Code)
		}
	}
	// Chấm công vẫn xem được dữ liệu đã lưu khi chưa có session.
	w := o.do("GET", "/api/attendance?from=2026-11-01&to=2026-11-30", nil, false)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"stale":true`) || !strings.Contains(w.Body.String(), `"rows":[]`) {
		t.Fatalf("attendance = %d %s", w.Code, w.Body)
	}
	if w := o.do("GET", "/api/attendance?from=bad", nil, false); w.Code != 400 {
		t.Fatalf("ngày sai phải 400, được %d", w.Code)
	}
	if w := o.do("GET", "/api/leaves", nil, false); w.Code != 409 || !strings.Contains(w.Body.String(), "no_session") {
		t.Fatalf("leaves khi chưa có session = %d %s", w.Code, w.Body)
	}
	if w := o.do("GET", "/api/leaves?from=bad", nil, false); w.Code != 400 {
		t.Fatalf("leaves ngày sai phải 400, được %d", w.Code)
	}
	if w := o.do("GET", "/api/holidays?from=bad", nil, false); w.Code != 400 {
		t.Fatalf("holidays ngày sai phải 400, được %d", w.Code)
	}
	if w := o.do("GET", "/api/holidays", nil, false); w.Code != 409 {
		t.Fatalf("holidays khi chưa có session = %d %s", w.Code, w.Body)
	}
}

func TestEventsEndpoint(t *testing.T) {
	e := newEnv(t, app.Options{})
	o := e.owner(t) // việc tạo mật khẩu tự ghi một sự kiện
	w := o.do("GET", "/api/events?kind=settings", nil, false)
	var out struct{ Events []store.Event }
	json.Unmarshal(w.Body.Bytes(), &out)
	if w.Code != 200 || len(out.Events) == 0 || out.Events[0].Kind != "settings" {
		t.Fatalf("events = %d %s", w.Code, w.Body)
	}
	if strings.Contains(w.Body.String(), "mat-khau") {
		t.Fatal("log không được chứa mật khẩu")
	}
	if w := o.do("GET", "/api/events?from=xx", nil, false); w.Code != 400 {
		t.Fatalf("from sai phải 400, được %d", w.Code)
	}
}

func TestSPAFallbackAndHeaders(t *testing.T) {
	e := newEnv(t, app.Options{})
	anon := e.anon(t)
	w := anon.do("GET", "/settings", nil, false)
	if w.Code != 200 || !strings.Contains(w.Header().Get("Content-Type"), "text/html") {
		t.Fatalf("route SPA = %d %s", w.Code, w.Header().Get("Content-Type"))
	}
	if w.Header().Get("X-Frame-Options") != "DENY" || w.Header().Get("Content-Security-Policy") == "" {
		t.Fatal("thiếu header bảo mật")
	}
	if w := anon.do("GET", "/api/khong-co", nil, false); w.Code != 404 || !strings.Contains(w.Body.String(), `"error"`) {
		t.Fatalf("API lạ = %d %s", w.Code, w.Body)
	}
}

func TestWorkStartSetting(t *testing.T) {
	e := newEnv(t, app.Options{})
	o := e.owner(t)
	if w := o.do("PUT", "/api/settings/work-start", map[string]any{"time": "25:99"}, true); w.Code != 400 {
		t.Fatalf("giờ sai phải 400, được %d", w.Code)
	}
	if w := o.do("PUT", "/api/settings/work-start", map[string]any{"time": "08:30"}, true); w.Code != 200 {
		t.Fatalf("giờ đúng phải 200, được %d %s", w.Code, w.Body)
	}
	if got := jsonBody(t, o.do("GET", "/api/state", nil, false))["work_start"]; got != "08:30" {
		t.Fatalf("work_start = %v", got)
	}
}

func TestDataDeletion(t *testing.T) {
	e := newEnv(t, app.Options{})
	o := e.owner(t)
	for _, p := range []string{"/api/data/logs", "/api/data/attendance", "/api/data/cookie"} {
		if w := o.do("DELETE", p, nil, true); w.Code != 200 {
			t.Fatalf("DELETE %s = %d %s", p, w.Code, w.Body)
		}
		if w := o.do("DELETE", p, nil, false); w.Code != 403 {
			t.Fatalf("DELETE %s thiếu CSRF phải 403, được %d", p, w.Code)
		}
	}
	if w := e.anon(t).do("DELETE", "/api/data/logs", nil, true); w.Code != 401 {
		t.Fatalf("chưa đăng nhập không được xoá, được %d", w.Code)
	}
}

func TestResetRequiresPasswordThenReturnsToSetup(t *testing.T) {
	e := newEnv(t, app.Options{})
	o := e.owner(t)
	e.setRedmine(t, o)
	o.do("POST", "/api/setup/finish", nil, true)

	if w := o.do("POST", "/api/data/reset", map[string]any{"password": "sai-mat-khau"}, true); w.Code != 400 {
		t.Fatalf("sai mật khẩu phải 400, được %d", w.Code)
	}
	if !e.svc.PasswordSet() {
		t.Fatal("reset thất bại không được xoá gì")
	}
	if w := o.do("POST", "/api/data/reset", map[string]any{"password": "mat-khau-tot-1"}, true); w.Code != 200 {
		t.Fatalf("reset = %d %s", w.Code, w.Body)
	}
	anon := e.anon(t)
	if info := jsonBody(t, anon.do("GET", "/api/setup", nil, false)); info["password_set"] != false || info["setup_done"] != false {
		t.Fatalf("sau reset phải quay về chưa cài đặt: %v", info)
	}
	if w := o.do("GET", "/api/state", nil, false); w.Code != 401 {
		t.Fatalf("phiên cũ phải mất hiệu lực, được %d", w.Code)
	}
	// Cài đặt lại từ đầu được.
	if w := anon.do("POST", "/api/setup/password", map[string]any{"password": "mat-khau-moi-9"}, true); w.Code != 200 {
		t.Fatalf("cài đặt lại = %d %s", w.Code, w.Body)
	}
}

// Người chỉ cần mật khẩu để mở web: phiên sống lâu và không đặt lại cookie ở mọi request.
func TestSessionIsLongLived(t *testing.T) {
	e := newEnv(t, app.Options{})
	o := e.owner(t)
	w := o.do("GET", "/api/state", nil, false)
	for _, ck := range w.Result().Cookies() {
		if ck.Name == sessionCookie {
			t.Fatal("phiên còn mới không cần đặt lại cookie ở mọi request")
		}
	}
	if o.cookie.MaxAge < 29*24*3600 {
		t.Fatalf("cookie phiên phải sống ~30 ngày, được %ds", o.cookie.MaxAge)
	}
}

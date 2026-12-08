package remote

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"hrmgo/internal/app"
	"hrmgo/internal/store"
)

const secret = "0123456789abcdef-secret"

func newSvc(t *testing.T) (*app.Service, string) {
	t.Helper()
	dir := t.TempDir()
	key, err := store.LoadOrCreateKey(filepath.Join(dir, "k"))
	if err != nil {
		t.Fatal(err)
	}
	st, err := store.Open(filepath.Join(dir, "db"), key)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	return app.New(st, app.Options{}), dir
}

// fakeSite giả lập trang Vercel: kiểm tra mã bí mật, ghi lại những gì agent gửi.
type fakeSite struct {
	mu      sync.Mutex
	syncs   []syncRequest
	tokens  []string
	pending []Command
	loginRq int // số lần phản hồi sync còn báo có yêu cầu link đăng nhập
}

func (f *fakeSite) handler() http.Handler {
	mux := http.NewServeMux()
	auth := func(h http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if r.Header.Get("Authorization") != "Bearer "+secret {
				http.Error(w, "no", http.StatusUnauthorized)
				return
			}
			h(w, r)
		}
	}
	mux.HandleFunc("/api/agent/sync", auth(func(w http.ResponseWriter, r *http.Request) {
		var in syncRequest
		_ = json.NewDecoder(r.Body).Decode(&in)
		f.mu.Lock()
		f.syncs = append(f.syncs, in)
		out := syncResponse{Commands: f.pending, Active: true, LoginRequest: f.loginRq > 0}
		if f.loginRq > 0 {
			f.loginRq--
		}
		f.pending = nil
		f.mu.Unlock()
		_ = json.NewEncoder(w).Encode(out)
	}))
	mux.HandleFunc("/api/agent/login", auth(func(w http.ResponseWriter, r *http.Request) {
		var in struct{ Token string }
		_ = json.NewDecoder(r.Body).Decode(&in)
		f.mu.Lock()
		f.tokens = append(f.tokens, in.Token)
		f.mu.Unlock()
		w.Write([]byte(`{"ok":true}`))
	}))
	return mux
}

func TestSetRemoteValidation(t *testing.T) {
	svc, _ := newSvc(t)
	for _, bad := range []string{"", "http://example.com", "https://x.vercel.app/path", "ftp://x"} {
		if err := svc.SetRemote(bad, secret, true); err == nil {
			t.Errorf("%q phải bị từ chối", bad)
		}
	}
	if err := svc.SetRemote("https://x.vercel.app/", "short", true); err == nil {
		t.Error("mã bí mật ngắn phải bị từ chối")
	}
	if err := svc.SetRemote("https://x.vercel.app/", "", true); err == nil {
		t.Error("lần đầu không có mã bí mật phải bị từ chối")
	}
	if err := svc.SetRemote("https://x.vercel.app/", secret, true); err != nil {
		t.Fatal(err)
	}
	// Bỏ trống mã bí mật là giữ mã cũ.
	if err := svc.SetRemote("https://y.vercel.app", "", true); err != nil {
		t.Fatal(err)
	}
	if c := svc.RemoteConfig(); c.URL != "https://y.vercel.app" || c.Secret != secret || !c.Enabled {
		t.Fatalf("cấu hình sai: %+v", c)
	}
}

func TestTestAndLoginLink(t *testing.T) {
	svc, _ := newSvc(t)
	site := &fakeSite{}
	ts := httptest.NewServer(site.handler())
	defer ts.Close()
	a := New(svc)

	if err := a.Test(context.Background()); err == nil {
		t.Fatal("chưa cấu hình phải báo lỗi")
	}
	if err := svc.SetRemote(ts.URL, "wrong-secret-wrong-secret", true); err != nil {
		t.Fatal(err)
	}
	if err := a.Test(context.Background()); err == nil || !strings.Contains(err.Error(), "AGENT_SECRET") {
		t.Fatalf("sai mã bí mật phải báo rõ: %v", err)
	}
	if err := svc.SetRemote(ts.URL, secret, true); err != nil {
		t.Fatal(err)
	}
	if err := a.Test(context.Background()); err != nil {
		t.Fatal(err)
	}
	link, err := a.LoginLink(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	pre := ts.URL + "/login#"
	if !strings.HasPrefix(link, pre) || len(site.tokens) != 1 || link != pre+site.tokens[0] {
		t.Fatalf("link %q, token đã gửi %v", link, site.tokens)
	}
	if len(site.tokens[0]) < 40 {
		t.Fatalf("token quá ngắn: %q", site.tokens[0])
	}
}

func TestExecRejectsStaleDuplicateAndUnknown(t *testing.T) {
	svc, _ := newSvc(t)
	a := New(svc)
	now := time.Now().UnixMilli()

	if r := a.exec(Command{ID: "1", Action: "checkin", At: now - 5*60*1000}); r.OK || !strings.Contains(r.Message, "quá hạn") {
		t.Errorf("lệnh cũ phải bị bỏ: %+v", r)
	}
	if r := a.exec(Command{ID: "2", Action: "rm -rf", At: now}); r.OK || !strings.Contains(r.Message, "không được hỗ trợ") {
		t.Errorf("hành động lạ phải bị từ chối: %+v", r)
	}
	if r := a.exec(Command{ID: "2", Action: "refresh", At: now}); r.OK || !strings.Contains(r.Message, "đã được xử lý") {
		t.Errorf("lệnh trùng id phải bị từ chối: %+v", r)
	}
	// Chưa có cookie: check-in báo lỗi thân thiện, không chạy.
	if r := a.exec(Command{ID: "3", Action: "checkin", At: now}); r.OK || !strings.Contains(r.Message, "cookie") {
		t.Errorf("chưa có session: %+v", r)
	}
}

func TestSyncLoopDeliversSnapshotAndResults(t *testing.T) {
	svc, dir := newSvc(t)
	site := &fakeSite{pending: []Command{{ID: "c1", Action: "bogus", At: time.Now().UnixMilli()}}}
	ts := httptest.NewServer(site.handler())
	defer ts.Close()
	if err := svc.SetRemote(ts.URL, secret, true); err != nil {
		t.Fatal(err)
	}
	a := New(svc)
	a.Reload()
	defer a.Stop()

	deadline := time.Now().Add(5 * time.Second)
	var got Result
	for time.Now().Before(deadline) && got.ID == "" {
		site.mu.Lock()
		for _, s := range site.syncs {
			for _, r := range s.Results {
				got = r
			}
		}
		site.mu.Unlock()
		time.Sleep(50 * time.Millisecond)
	}
	if got.ID != "c1" || got.OK {
		t.Fatalf("kết quả lệnh chưa được gửi lại: %+v", got)
	}
	site.mu.Lock()
	first := site.syncs[0]
	site.mu.Unlock()
	if raw, _ := json.Marshal(first); strings.Contains(string(raw), secret) {
		t.Fatal("snapshot không được chứa mã bí mật")
	}
	if first.Snapshot != nil && first.Snapshot.Month.Rows == nil {
		t.Fatal("month.rows phải là mảng rỗng, không phải null (trang từ xa từ chối null)")
	}
	if first.Snapshot == nil || first.Snapshot.V != SchemaVersion || first.Snapshot.OK || first.Snapshot.Session.State != "none" {
		t.Fatalf("snapshot đầu tiên sai: %+v", first.Snapshot)
	}
	if st := a.Status(); !st.Connected || !st.Enabled {
		t.Fatalf("trạng thái sai: %+v", st)
	}
	// Agent không ghi file nào vào thư mục dữ liệu (chỉ có DB và khoá của test).
	if _, err := os.Stat(filepath.Join(dir, "data.json")); !os.IsNotExist(err) {
		t.Fatal("agent không được ghi data.json")
	}
}

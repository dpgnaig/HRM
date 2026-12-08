package store

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func newTestStore(t *testing.T) (*Store, string, []byte) {
	t.Helper()
	dir := t.TempDir()
	key, err := LoadOrCreateKey(filepath.Join(dir, "k"))
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "test.db")
	s, err := Open(path, key)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s, path, key
}

func TestKeyFileCreatedOnceAndReused(t *testing.T) {
	p := filepath.Join(t.TempDir(), "hrmgo.key")
	k1, err := LoadOrCreateKey(p)
	if err != nil || len(k1) != KeySize {
		t.Fatalf("key = %d byte, %v", len(k1), err)
	}
	k2, _ := LoadOrCreateKey(p)
	if string(k1) != string(k2) {
		t.Fatal("khoá phải giữ nguyên giữa các lần chạy")
	}
	os.WriteFile(p, []byte("hỏng"), 0o600)
	if _, err := LoadOrCreateKey(p); err == nil {
		t.Fatal("file khoá hỏng phải báo lỗi")
	}
	if _, err := Open(filepath.Join(t.TempDir(), "x.db"), []byte("ngắn")); err == nil {
		t.Fatal("khoá sai độ dài phải bị từ chối")
	}
}

func TestSettingsAndSecrets(t *testing.T) {
	s, path, key := newTestStore(t)
	if _, ok := s.Get("a"); ok {
		t.Fatal("khoá chưa có phải trả ok=false")
	}
	s.Set("a", "1")
	s.Set("a", "2")
	if v, _ := s.Get("a"); v != "2" {
		t.Fatalf("a = %q", v)
	}

	if err := s.SetSecret("cookie", "HRM-EXTREMEVN=secret"); err != nil {
		t.Fatal(err)
	}
	if raw, _ := s.Get("cookie"); strings.Contains(raw, "secret") {
		t.Fatal("bí mật lưu dạng rõ")
	}
	s.Close()
	if raw, _ := os.ReadFile(path); strings.Contains(string(raw), "HRM-EXTREMEVN=secret") {
		t.Fatal("bí mật rõ nằm trong file DB")
	}

	s2, err := Open(path, key)
	if err != nil {
		t.Fatal(err)
	}
	defer s2.Close()
	if v, ok, err := s2.GetSecret("cookie"); err != nil || !ok || v != "HRM-EXTREMEVN=secret" {
		t.Fatalf("GetSecret = %q %v %v", v, ok, err)
	}
	if _, ok, _ := s2.GetSecret("khong-co"); ok {
		t.Fatal("bí mật chưa có phải trả ok=false")
	}

	// Bản mã của khoá này không dùng được cho khoá khác (AAD).
	enc, _ := s2.Get("cookie")
	s2.Set("bot_token", enc)
	if _, _, err := s2.GetSecret("bot_token"); err == nil {
		t.Fatal("bản mã chép sang khoá khác vẫn giải mã được")
	}

	// Sai khoá thì không đọc được.
	s2.Close()
	other := make([]byte, KeySize)
	s3, _ := Open(path, other)
	defer s3.Close()
	if _, _, err := s3.GetSecret("cookie"); err == nil {
		t.Fatal("sai khoá mà vẫn giải mã được")
	}
}

func TestEvents(t *testing.T) {
	s, _, _ := newTestStore(t)
	s.AddEvent("info", "cookie", "a")
	s.AddEvent("warn", "keepalive", "b")
	s.AddEvent("info", "system", "c")

	all, _ := s.Events(EventQuery{})
	if len(all) != 3 || all[0].Message != "c" {
		t.Fatalf("all = %+v", all)
	}
	if w, _ := s.Events(EventQuery{Level: "warn"}); len(w) != 1 || w[0].Kind != "keepalive" {
		t.Fatal("lọc level sai")
	}
	if k, _ := s.Events(EventQuery{Kind: "cookie"}); len(k) != 1 {
		t.Fatal("lọc kind sai")
	}
	if p, _ := s.Events(EventQuery{Before: all[0].ID}); len(p) != 2 {
		t.Fatal("phân trang sai")
	}
	if l, _ := s.Events(EventQuery{Limit: 1}); len(l) != 1 {
		t.Fatal("limit sai")
	}
	if n, _ := s.PruneEvents(time.Now().Add(time.Hour)); n != 3 {
		t.Fatalf("prune xoá %d", n)
	}
}

func TestWebSessions(t *testing.T) {
	s, _, _ := newTestStore(t)
	tok, err := s.NewWebSession()
	if err != nil {
		t.Fatal(err)
	}
	if !s.WebSessionValid(tok) || s.WebSessionValid(tok+"x") || s.WebSessionValid("") {
		t.Fatal("kiểm tra token sai")
	}
	a, _ := s.NewWebSession()
	b, _ := s.NewWebSession()
	s.DeleteAllWebSessions()
	if s.WebSessionValid(a) || s.WebSessionValid(b) || s.WebSessionValid(tok) {
		t.Fatal("DeleteAllWebSessions chưa xoá hết")
	}
}

func TestWebSessionSlidingExpiry(t *testing.T) {
	s, _, _ := newTestStore(t)
	tok, _ := s.NewWebSession()
	if valid, refreshed := s.RefreshWebSession(tok); !valid || refreshed {
		t.Fatalf("phiên mới chưa cần gia hạn: valid=%v refreshed=%v", valid, refreshed)
	}
	// Giả lập phiên đã dùng lâu: còn 10 ngày thì phải được gia hạn lên đủ 30 ngày.
	soon := time.Now().Add(10 * 24 * time.Hour).Unix()
	s.db.Exec("UPDATE web_sessions SET expires_at = ?", soon)
	valid, refreshed := s.RefreshWebSession(tok)
	if !valid || !refreshed {
		t.Fatalf("phiên cũ phải được gia hạn: valid=%v refreshed=%v", valid, refreshed)
	}
	var exp int64
	s.db.QueryRow("SELECT expires_at FROM web_sessions").Scan(&exp)
	if time.Unix(exp, 0).Sub(time.Now()) < WebSessionTTL-time.Minute {
		t.Fatal("thời hạn chưa được kéo dài đủ")
	}
	// Phiên đã hết hạn thì không dùng được.
	s.db.Exec("UPDATE web_sessions SET expires_at = ?", time.Now().Add(-time.Minute).Unix())
	if valid, _ := s.RefreshWebSession(tok); valid {
		t.Fatal("phiên hết hạn vẫn dùng được")
	}
}

func TestClearAndResetAll(t *testing.T) {
	s, _, _ := newTestStore(t)
	s.Set("password_hash", "x")
	s.SetSecret("cookie", "c=1")
	s.AddEvent("info", "system", "a")
	s.SaveAttendance([]Attendance{{Day: "2026-11-02", Date: "2026-11-02", In: "08:00"}})
	tok, _ := s.NewWebSession()

	s.ClearEvents()
	if ev, _ := s.Events(EventQuery{}); len(ev) != 0 {
		t.Fatal("ClearEvents chưa xoá")
	}
	if a, _ := s.LoadAttendance("2026-01-01", "2026-12-31"); len(a) != 1 {
		t.Fatal("ClearEvents không được đụng tới chấm công")
	}

	s.AddEvent("info", "system", "b")
	if err := s.ResetAll(); err != nil {
		t.Fatal(err)
	}
	if _, ok := s.Get("password_hash"); ok {
		t.Fatal("cài đặt chưa bị xoá")
	}
	if _, ok, _ := s.GetSecret("cookie"); ok {
		t.Fatal("bí mật chưa bị xoá")
	}
	if ev, _ := s.Events(EventQuery{}); len(ev) != 0 {
		t.Fatal("sự kiện chưa bị xoá")
	}
	if a, _ := s.LoadAttendance("2026-01-01", "2026-12-31"); len(a) != 0 {
		t.Fatal("chấm công chưa bị xoá")
	}
	if s.WebSessionValid(tok) {
		t.Fatal("phiên web chưa bị xoá")
	}
}
func TestAttendance(t *testing.T) {
	s, _, _ := newTestStore(t)
	s.SaveAttendance([]Attendance{
		{Day: "2026-11-03", Date: "03/11/2026", In: "08:00", StatusIn: "ok"},
		{Day: "2026-11-02", Date: "2026-11-02", In: "09:00"},
	})
	// Ghi lại cùng ngày thì cập nhật, không nhân đôi.
	s.SaveAttendance([]Attendance{{Day: "2026-11-02", Date: "2026-11-02", In: "08:30", Out: "17:30"}})
	got, err := s.LoadAttendance("2026-11-01", "2026-11-30")
	if err != nil || len(got) != 2 {
		t.Fatalf("got = %+v, %v", got, err)
	}
	if got[0].Day != "2026-11-02" || got[0].In != "08:30" || got[1].Day != "2026-11-03" || got[1].Date != "03/11/2026" {
		t.Fatalf("sai thứ tự hoặc dữ liệu: %+v", got)
	}
	if out, _ := s.LoadAttendance("2026-12-01", "2026-12-31"); len(out) != 0 {
		t.Fatal("khoảng ngoài dữ liệu phải rỗng")
	}
}

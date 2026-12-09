package remote

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"hrmgo/internal/app"
)

func TestRevokeSessions(t *testing.T) {
	svc, _ := newSvc(t)
	a := New(svc)
	ctx := context.Background()

	// Chưa cấu hình: lỗi dành cho người dùng, không gọi ra ngoài.
	err := a.RevokeSessions(ctx)
	if err == nil {
		t.Fatal("chưa cấu hình phải báo lỗi")
	}
	if _, ok := app.IsUserError(err); !ok {
		t.Fatalf("phải là lỗi người dùng: %v", err)
	}

	var calls atomic.Int32
	mux := http.NewServeMux()
	mux.HandleFunc("/api/agent/revoke", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || r.Header.Get("Authorization") != "Bearer "+secret {
			http.Error(w, "no", http.StatusUnauthorized)
			return
		}
		calls.Add(1)
		w.Write([]byte(`{"ok":true,"notBefore":1}`))
	})
	ts := httptest.NewTLSServer(mux)
	defer ts.Close()
	a.hc = ts.Client()

	// Đang tắt điều khiển từ xa vẫn phải thu hồi được.
	if err := svc.SetRemote(ts.URL, secret, false); err != nil {
		t.Fatal(err)
	}
	if err := a.RevokeSessions(ctx); err != nil {
		t.Fatal(err)
	}
	if n := calls.Load(); n != 1 {
		t.Fatalf("phải gọi /api/agent/revoke đúng 1 lần, gọi %d", n)
	}

	// Trang cũ chưa có route: lỗi chỉ rõ đường dẫn để biết cần deploy lại.
	old := httptest.NewTLSServer(http.NotFoundHandler())
	defer old.Close()
	a.hc = old.Client()
	if err := svc.SetRemote(old.URL, "", false); err != nil {
		t.Fatal(err)
	}
	if err := a.RevokeSessions(ctx); err == nil || !strings.Contains(err.Error(), "/api/agent/revoke") {
		t.Fatalf("trang cũ phải báo thiếu route: %v", err)
	}
}

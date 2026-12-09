package bot

import (
	"context"
	"strings"
	"testing"

	"hrmgo/internal/app"
	"hrmgo/internal/telegram"
)

func TestLogoutAllCommand(t *testing.T) {
	f, ts := newFake(t)
	m := NewManager(newSvc(t))
	c := &telegram.Client{Token: token, API: ts.URL}

	m.handle(c, 42, update(42, "/logout_all"))
	if !strings.Contains(f.lastText(), "Chưa bật điều khiển từ xa") {
		t.Fatalf("chưa cấu hình: %q", f.lastText())
	}

	calls := 0
	m.Revoke = func(context.Context) error { calls++; return nil }
	m.handle(c, 42, update(42, "/logout_all"))
	if calls != 1 || !strings.Contains(f.lastText(), "Đã đăng xuất mọi thiết bị") {
		t.Fatalf("phải thu hồi và báo thành công: calls=%d %q", calls, f.lastText())
	}
	m.handle(c, 42, update(42, "/logoutall"))
	if calls != 2 {
		t.Fatalf("/logoutall cũng phải chạy: calls=%d", calls)
	}

	m.Revoke = func(context.Context) error { return app.Errorf("mã bí mật sai") }
	m.handle(c, 42, update(42, "/logout_all"))
	if !strings.Contains(f.lastText(), "Mã bí mật sai") {
		t.Fatalf("lỗi người dùng phải hiện rõ: %q", f.lastText())
	}

	// Chat lạ không được đăng xuất thiết bị của chủ.
	before := f.sent()
	called := false
	m.Revoke = func(context.Context) error { called = true; return nil }
	m.handle(c, 42, update(99, "/logout_all"))
	if called || f.sent() != before {
		t.Fatal("chat lạ không được thu hồi phiên")
	}
}

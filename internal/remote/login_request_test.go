package remote

import (
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

type captureNotifier struct {
	mu   sync.Mutex
	sent []string
}

func (c *captureNotifier) Notify(text string) error {
	c.mu.Lock()
	c.sent = append(c.sent, text)
	c.mu.Unlock()
	return nil
}

func (c *captureNotifier) all() []string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return append([]string(nil), c.sent...)
}

// Trang đăng nhập báo có yêu cầu: agent tạo token, đăng ký với trang và gửi link vào Telegram, không gửi lại ở lần sync kế.
func TestLoginRequestPushesLinkToTelegram(t *testing.T) {
	svc, _ := newSvc(t)
	n := &captureNotifier{}
	svc.SetNotifier(n)
	site := &fakeSite{loginRq: 3} // ba lần sync liên tiếp đều báo có yêu cầu (người dùng bấm nhiều lần)
	ts := httptest.NewServer(site.handler())
	defer ts.Close()
	if err := svc.SetRemote(ts.URL, secret, true); err != nil {
		t.Fatal(err)
	}
	a := New(svc)
	a.Reload()
	defer a.Stop()

	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) && len(n.all()) == 0 {
		time.Sleep(20 * time.Millisecond)
	}
	sent := n.all()
	if len(sent) != 1 {
		t.Fatalf("phải có đúng một tin Telegram, có %d: %v", len(sent), sent)
	}
	site.mu.Lock()
	tokens := append([]string(nil), site.tokens...)
	site.mu.Unlock()
	if len(tokens) != 1 {
		t.Fatalf("phải đăng ký đúng một token với trang, có %d", len(tokens))
	}
	if !strings.Contains(sent[0], ts.URL+"/login#"+tokens[0]) || !strings.Contains(sent[0], "hết hạn sau 3 phút") {
		t.Fatalf("tin nhắn thiếu link hoặc hạn dùng: %q", sent[0])
	}
	time.Sleep(300 * time.Millisecond)
	if got := len(n.all()); got != 1 {
		t.Fatalf("các yêu cầu dồn trong %s chỉ được gửi một tin, có %d", loginPushGap, got)
	}
}

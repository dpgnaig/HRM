package remote

import (
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"strings"
	"testing"
	"time"
)

const renewPassword = "mat-khau-hrmgo-2026"

// sealForTest niêm phong giống web-remote/lib/seal.ts.
func sealForTest(t *testing.T, sec, id, pw string) json.RawMessage {
	t.Helper()
	gcm, err := renewAEAD(sec)
	if err != nil {
		t.Fatal(err)
	}
	nonce := make([]byte, 12)
	if _, err := rand.Read(nonce); err != nil {
		t.Fatal(err)
	}
	enc := base64.RawURLEncoding
	b, _ := json.Marshal(sealed{N: enc.EncodeToString(nonce), C: enc.EncodeToString(gcm.Seal(nil, nonce, []byte(pw), []byte(id)))})
	return b
}

func newCmdID(t *testing.T) string {
	t.Helper()
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		t.Fatal(err)
	}
	return hex.EncodeToString(b)
}

func renewCmd(t *testing.T, sec, pw string) Command {
	id := newCmdID(t)
	return Command{ID: id, Action: actAuthRenew, At: time.Now().UnixMilli(), Payload: sealForTest(t, sec, id, pw)}
}

func renewAgent(t *testing.T) (*Agent, *captureNotifier) {
	t.Helper()
	svc, _ := newSvc(t)
	if _, err := svc.SetupPassword("", renewPassword); err != nil {
		t.Fatal(err)
	}
	n := &captureNotifier{}
	svc.SetNotifier(n)
	if err := svc.SetRemote("https://x.vercel.app", secret, false); err != nil {
		t.Fatal(err)
	}
	return New(svc), n
}

// waitSent chờ đủ want tin (Notify có thể chạy nền) rồi trả về toàn bộ.
func waitSent(n *captureNotifier, want int) []string {
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) && len(n.all()) < want {
		time.Sleep(10 * time.Millisecond)
	}
	time.Sleep(50 * time.Millisecond)
	return n.all()
}

func TestRenewChecksPassword(t *testing.T) {
	a, n := renewAgent(t)
	if r := a.exec(renewCmd(t, secret, "sai-mat-khau-123")); r.OK || !strings.Contains(r.Message, "không đúng") {
		t.Fatalf("sai mật khẩu phải bị từ chối: %+v", r)
	}
	if r := a.exec(renewCmd(t, secret, renewPassword)); !r.OK {
		t.Fatalf("đúng mật khẩu phải được chấp nhận: %+v", r)
	}
	sent := waitSent(n, 2)
	if len(sent) != 2 {
		t.Fatalf("phải có một cảnh báo và một thông báo thành công, có %d: %v", len(sent), sent)
	}
	for _, s := range sent {
		if strings.Contains(s, renewPassword) || strings.Contains(s, "sai-mat-khau") {
			t.Fatalf("tin Telegram không được chứa mật khẩu: %q", s)
		}
	}
}

// Gói niêm phong gắn với id lệnh: đem sang lệnh khác, hoặc niêm phong bằng mã bí mật khác, đều bị từ chối.
func TestRenewRejectsForeignPayload(t *testing.T) {
	a, _ := renewAgent(t)
	c := renewCmd(t, secret, renewPassword)
	c.ID = newCmdID(t)
	if r := a.exec(c); r.OK || !strings.Contains(r.Message, "AGENT_SECRET") {
		t.Fatalf("gói của lệnh khác phải bị từ chối: %+v", r)
	}
	if r := a.exec(renewCmd(t, "mot-ma-bi-mat-khac-hoan-toan", renewPassword)); r.OK {
		t.Fatalf("gói niêm phong bằng mã khác phải bị từ chối: %+v", r)
	}
	bad := Command{ID: newCmdID(t), Action: actAuthRenew, At: time.Now().UnixMilli(), Payload: json.RawMessage(`{"n":"x","c":"y"}`)}
	if r := a.exec(bad); r.OK {
		t.Fatal("gói sai định dạng phải bị từ chối")
	}
}

func TestRenewLockout(t *testing.T) {
	a, n := renewAgent(t)
	for i := 0; i < renewFailLimit; i++ {
		if r := a.exec(renewCmd(t, secret, "sai-mat-khau-123")); r.OK {
			t.Fatal("sai mật khẩu phải bị từ chối")
		}
	}
	if r := a.exec(renewCmd(t, secret, renewPassword)); r.OK || !strings.Contains(r.Message, "quá nhiều") {
		t.Fatalf("đang khoá thì mật khẩu đúng cũng bị từ chối: %+v", r)
	}
	// Chỉ cảnh báo ở lần sai đầu và lần chạm giới hạn, không spam mỗi lần.
	if sent := waitSent(n, 2); len(sent) != 2 {
		t.Fatalf("phải có đúng 2 cảnh báo, có %d: %v", len(sent), sent)
	}
}

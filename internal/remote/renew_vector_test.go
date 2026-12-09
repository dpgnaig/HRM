package remote

import (
	"encoding/hex"
	"encoding/json"
	"strings"
	"testing"
)

// Vector sinh bằng Node (crypto.hkdfSync + aes-256-gcm), cùng vector với web-remote/test/seal.test.ts.
// Đổi cách niêm phong ở một bên phải đổi cả bên kia.
func TestRenewSealMatchesNode(t *testing.T) {
	const (
		secret = "hrmgo-test-agent-secret-0123456789"
		id     = "0123456789abcdef0123456789abcdef"
	)
	key, err := renewKey(secret)
	if err != nil {
		t.Fatal(err)
	}
	if got := hex.EncodeToString(key); got != "28b4e95edef98a51a69848ff43b50c6f5e85321606b917629545fcd02e63ef8e" {
		t.Fatalf("khoá HKDF khác Node: %s", got)
	}
	raw, _ := json.Marshal(sealed{N: "AQIDBAUGBwgJCgsM", C: "fbN7hSjJSUBTmym8qWVDBs89oLOHGePAH5Xr5tkHoTo"})
	pw, err := unsealPassword(secret, id, raw)
	if err != nil {
		t.Fatal(err)
	}
	if pw != "mật khẩu-123" {
		t.Fatalf("giải mã ra %q", pw)
	}
	if _, err := unsealPassword(secret, strings.Repeat("f", 32), raw); err == nil {
		t.Fatal("gói phải gắn với đúng id lệnh")
	}
	if _, err := unsealPassword("mot-ma-bi-mat-khac-0123456789", id, raw); err == nil {
		t.Fatal("sai AGENT_SECRET phải không mở được")
	}
}

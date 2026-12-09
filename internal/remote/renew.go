package remote

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"sync"
	"time"
)

// Gia hạn đăng nhập trang từ xa bằng mật khẩu hrmgo.
//
// Phiên trên trang từ xa kéo dài 30 ngày. Hết hạn (trong thời gian ân hạn) thì trang hỏi mật khẩu hrmgo, niêm phong nó bằng
// AES-256-GCM với khoá dẫn xuất HKDF-SHA256 từ AGENT_SECRET (info = renewInfo, salt rỗng) và id lệnh làm dữ liệu gắn kèm (AAD),
// rồi gửi qua hàng đợi lệnh như mọi lệnh khác. Redis chỉ thấy bản mã; gói của lệnh này không dùng lại được cho lệnh khác.
// Phía TypeScript: web-remote/lib/seal.ts. Đổi một bên phải đổi cả bên kia.
const (
	actAuthRenew   = "auth.renew"
	renewInfo      = "hrmgo remote renew v1"
	renewFailLimit = 5
	renewFailWin   = 15 * time.Minute
	maxSealed      = 1024
)

// sealed là payload của lệnh auth.renew: nonce 12 byte và bản mã (kèm tag), đều base64url không đệm.
type sealed struct {
	N string `json:"n"`
	C string `json:"c"`
}

func renewKey(secret string) ([]byte, error) {
	return hkdf.Key(sha256.New, []byte(secret), nil, renewInfo, 32)
}

func renewAEAD(secret string) (cipher.AEAD, error) {
	key, err := renewKey(secret)
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

// unsealPassword mở gói mật khẩu của lệnh id. Lỗi không bao giờ chứa nội dung gói.
func unsealPassword(secret, id string, raw json.RawMessage) (string, error) {
	if secret == "" {
		return "", errors.New("chưa có mã bí mật")
	}
	var p sealed
	if err := json.Unmarshal(raw, &p); err != nil {
		return "", errors.New("gói mật khẩu sai định dạng")
	}
	enc := base64.RawURLEncoding
	nonce, err1 := enc.DecodeString(p.N)
	ct, err2 := enc.DecodeString(p.C)
	if err1 != nil || err2 != nil || len(nonce) != 12 || len(ct) < 16 || len(ct) > maxSealed {
		return "", errors.New("gói mật khẩu sai định dạng")
	}
	gcm, err := renewAEAD(secret)
	if err != nil {
		return "", err
	}
	pt, err := gcm.Open(nil, nonce, ct, []byte(id))
	if err != nil {
		return "", errors.New("không giải mã được gói mật khẩu")
	}
	return string(pt), nil
}

// renewLimiter đếm lần nhập sai mật khẩu trong cửa sổ trượt. Giá trị rỗng dùng được ngay.
type renewLimiter struct {
	mu    sync.Mutex
	fails []time.Time
}

func (l *renewLimiter) pruneLocked() {
	cut := time.Now().Add(-renewFailWin)
	kept := l.fails[:0]
	for _, t := range l.fails {
		if t.After(cut) {
			kept = append(kept, t)
		}
	}
	l.fails = kept
}

func (l *renewLimiter) blocked() bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.pruneLocked()
	return len(l.fails) >= renewFailLimit
}

// fail ghi một lần sai và trả số lần sai trong cửa sổ.
func (l *renewLimiter) fail() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.pruneLocked()
	l.fails = append(l.fails, time.Now())
	return len(l.fails)
}

func (l *renewLimiter) reset() {
	l.mu.Lock()
	l.fails = nil
	l.mu.Unlock()
}

// execRenew kiểm tra mật khẩu hrmgo mà trang từ xa gửi lên để gia hạn đăng nhập.
// Không bao giờ ghi mật khẩu ra log, sự kiện hay tin Telegram.
func (a *Agent) execRenew(c Command, res Result) Result {
	if a.renew.blocked() {
		res.Message = "Nhập sai mật khẩu quá nhiều lần, thử lại sau 15 phút"
		a.svc.Audit("login", "từ chối gia hạn đăng nhập trang từ xa: đang tạm khoá vì sai mật khẩu nhiều lần")
		return res
	}
	pw, err := unsealPassword(a.svc.RemoteConfig().Secret, c.ID, c.Payload)
	if err != nil {
		res.Message = "Không đọc được mật khẩu gửi lên. Kiểm tra AGENT_SECRET trên Vercel có khớp với hrmgo không"
		a.svc.Audit("login", "gia hạn đăng nhập trang từ xa thất bại: %v", err)
		return res
	}
	if !a.svc.VerifyPassword(pw) {
		n := a.renew.fail()
		a.svc.Audit("login", "gia hạn đăng nhập trang từ xa: sai mật khẩu (lần %d trong 15 phút)", n)
		switch n {
		case 1:
			a.svc.Notify("⚠️ Có người nhập sai mật khẩu hrmgo khi gia hạn đăng nhập trang điều khiển từ xa. Nếu không phải bạn, hãy đổi mật khẩu.")
		case renewFailLimit:
			a.svc.Notify(fmt.Sprintf("⛔ Sai mật khẩu %d lần khi gia hạn đăng nhập trang điều khiển từ xa, tạm khoá 15 phút.", n))
		}
		res.Message = "Mật khẩu không đúng"
		if n >= renewFailLimit {
			res.Message = "Mật khẩu không đúng. Sai quá nhiều lần, thử lại sau 15 phút"
		}
		return res
	}
	a.renew.reset()
	a.svc.Audit("login", "gia hạn đăng nhập trang điều khiển từ xa bằng mật khẩu hrmgo")
	a.svc.Notify("🔐 Đã gia hạn đăng nhập trang điều khiển từ xa bằng mật khẩu hrmgo.")
	res.OK, res.Message = true, "Đã xác nhận mật khẩu"
	return res
}

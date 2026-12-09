package app

import (
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"fmt"
	"log"
	"math/big"
	"strconv"
	"strings"
)

// pbkdf2Iter là số vòng băm mật khẩu (khuyến nghị OWASP cho PBKDF2-HMAC-SHA256). Test hạ xuống cho nhanh.
var pbkdf2Iter = 600_000

const (
	minPassword = 8
	maxPassword = 128
)

func randomCode() string {
	n, err := rand.Int(rand.Reader, big.NewInt(100_000_000))
	if err != nil {
		panic(err) // không đọc được nguồn ngẫu nhiên của hệ điều hành
	}
	return fmt.Sprintf("%08d", n.Int64())
}

func hashPassword(pw string) (string, error) {
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	h, err := pbkdf2.Key(sha256.New, pw, salt, pbkdf2Iter, 32)
	if err != nil {
		return "", err
	}
	enc := base64.RawStdEncoding
	return fmt.Sprintf("pbkdf2-sha256$%d$%s$%s", pbkdf2Iter, enc.EncodeToString(salt), enc.EncodeToString(h)), nil
}

func checkPassword(stored, pw string) bool {
	parts := strings.Split(stored, "$")
	if len(parts) != 4 || parts[0] != "pbkdf2-sha256" {
		return false
	}
	iter, err := strconv.Atoi(parts[1])
	if err != nil || iter < 1 {
		return false
	}
	enc := base64.RawStdEncoding
	salt, err1 := enc.DecodeString(parts[2])
	want, err2 := enc.DecodeString(parts[3])
	if err1 != nil || err2 != nil {
		return false
	}
	got, err := pbkdf2.Key(sha256.New, pw, salt, iter, len(want))
	if err != nil {
		return false
	}
	return subtle.ConstantTimeCompare(got, want) == 1
}

func validPassword(pw string) error {
	if n := len([]rune(pw)); n < minPassword || n > maxPassword {
		return Errorf("mật khẩu phải dài từ %d đến %d ký tự", minPassword, maxPassword)
	}
	return nil
}

// PasswordSet cho biết đã tạo mật khẩu chưa.
func (s *Service) PasswordSet() bool {
	v, ok := s.st.Get(kPassword)
	return ok && v != ""
}

// SetupCodeRequired cho biết bước tạo mật khẩu có đòi mã cài đặt không.
func (s *Service) SetupCodeRequired() bool { return s.opts.RequireSetupCode && !s.PasswordSet() }

// SetupCode là mã cài đặt (để server in ra log). Rỗng nếu không cần.
func (s *Service) SetupCode() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.SetupCodeRequired() {
		return ""
	}
	return s.setupCode
}

// SetupPassword tạo mật khẩu lần đầu và đăng nhập luôn. Chỉ làm được khi chưa có mật khẩu.
func (s *Service) SetupPassword(code, password string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.PasswordSet() {
		return "", Errorf("đã cài đặt rồi, hãy đăng nhập")
	}
	if s.opts.RequireSetupCode && subtle.ConstantTimeCompare([]byte(strings.TrimSpace(code)), []byte(s.setupCode)) != 1 {
		s.note("warn", "login", "nhập sai mã cài đặt")
		return "", Errorf("mã cài đặt không đúng (xem trong log của server)")
	}
	if err := validPassword(password); err != nil {
		return "", err
	}
	h, err := hashPassword(password)
	if err != nil {
		return "", err
	}
	if err := s.st.Set(kPassword, h); err != nil {
		return "", err
	}
	s.setupCode = ""
	s.note("info", "settings", "đã tạo mật khẩu đăng nhập")
	return s.st.NewWebSession()
}

// Login kiểm tra mật khẩu và tạo phiên web. ip chỉ để ghi log.
func (s *Service) Login(password, ip string) (string, error) {
	stored, _ := s.st.Get(kPassword)
	if stored == "" || !checkPassword(stored, password) {
		log.Printf("web đăng nhập thất bại: ip=%s", ip)
		s.note("warn", "login", "đăng nhập web thất bại từ %s", ip)
		return "", ErrBadLogin
	}
	tok, err := s.st.NewWebSession()
	if err != nil {
		return "", err
	}
	s.note("info", "login", "đăng nhập web từ %s", ip)
	return tok, nil
}

// VerifyPassword chỉ kiểm tra mật khẩu web, không tạo phiên. Dùng khi trang điều khiển từ xa xin gia hạn đăng nhập.
func (s *Service) VerifyPassword(pw string) bool {
	stored, _ := s.st.Get(kPassword)
	return stored != "" && pw != "" && checkPassword(stored, pw)
}

// ChangePassword đổi mật khẩu, huỷ mọi phiên cũ và trả về phiên mới cho người vừa đổi.
func (s *Service) ChangePassword(current, next string) (string, error) {
	stored, _ := s.st.Get(kPassword)
	if stored == "" || !checkPassword(stored, current) {
		return "", Errorf("mật khẩu hiện tại không đúng")
	}
	if err := validPassword(next); err != nil {
		return "", err
	}
	h, err := hashPassword(next)
	if err != nil {
		return "", err
	}
	if err := s.st.Set(kPassword, h); err != nil {
		return "", err
	}
	s.st.DeleteAllWebSessions()
	s.note("info", "settings", "đã đổi mật khẩu, mọi phiên đăng nhập cũ bị huỷ")
	return s.st.NewWebSession()
}

// Authenticate kiểm tra token phiên web và gia hạn phiên nếu cần. refreshed=true khi nên đặt lại cookie.
func (s *Service) Authenticate(token string) (valid, refreshed bool) {
	return s.st.RefreshWebSession(token)
}

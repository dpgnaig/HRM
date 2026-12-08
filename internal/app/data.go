package app

import (
	"log"
	"time"
)

// ClearLogs xoá toàn bộ sự kiện.
func (s *Service) ClearLogs() error {
	if err := s.st.ClearEvents(); err != nil {
		return err
	}
	log.Printf("đã xoá logs")
	s.note("info", "settings", "đã xoá toàn bộ logs trước đó")
	return nil
}

// ClearAttendance xoá chấm công đã lưu. Dữ liệu trên HRM không bị ảnh hưởng và sẽ được lấy lại khi cần.
func (s *Service) ClearAttendance() error {
	if err := s.st.ClearAttendance(); err != nil {
		return err
	}
	s.note("info", "settings", "đã xoá chấm công đã lưu")
	return nil
}

// ClearCookie xoá cookie HRM và dừng ping.
func (s *Service) ClearCookie() error {
	for _, k := range []string{kCookie, kName, kEmployeeCode} {
		if err := s.st.Delete(k); err != nil {
			return err
		}
	}
	s.mu.Lock()
	if s.sess != nil {
		s.sess.stop()
		s.sess = nil
	}
	s.mu.Unlock()
	log.Printf("đã xoá cookie HRM, dừng ping")
	s.note("info", "settings", "đã xoá cookie HRM, dừng ping")
	return nil
}

// Reset xoá mọi dữ liệu và đưa ứng dụng về trạng thái chưa cài đặt. Cần nhập đúng mật khẩu.
func (s *Service) Reset(password string) error {
	stored, _ := s.st.Get(kPassword)
	if stored == "" || !checkPassword(stored, password) {
		return Errorf("mật khẩu không đúng")
	}
	s.mu.Lock()
	if s.sess != nil {
		s.sess.stop()
		s.sess = nil
	}
	s.last = map[string]time.Time{}
	s.mu.Unlock()
	s.resetCategory()
	if err := s.st.ResetAll(); err != nil {
		return err
	}
	if s.opts.RequireSetupCode {
		s.mu.Lock()
		s.setupCode = randomCode()
		code := s.setupCode
		s.mu.Unlock()
		log.Printf("MÃ CÀI ĐẶT (nhập ở bước tạo mật khẩu): %s", code)
	}
	log.Printf("đã xoá toàn bộ dữ liệu, quay về trạng thái chưa cài đặt")
	s.botChanged() // bot dừng vì token và chat ID đã bị xoá
	s.remoteChanged()
	return nil
}

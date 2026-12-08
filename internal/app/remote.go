package app

import (
	"net/url"
	"strings"
)

// Các khoá cài đặt điều khiển từ xa.
const (
	kRemoteURL    = "remote_url"
	kRemoteSecret = "remote_secret" // bí mật, mã hoá
	kRemoteOn     = "remote_on"
)

// MinRemoteSecret là độ dài tối thiểu của mã bí mật dùng chung với trang điều khiển từ xa.
const MinRemoteSecret = 16

// RemoteConfig là cấu hình đầy đủ (kể cả bí mật) để agent gọi trang điều khiển từ xa.
type RemoteConfig struct {
	URL     string
	Secret  string
	Enabled bool
}

// RemoteState là cấu hình hiển thị cho giao diện. Không chứa bí mật.
type RemoteState struct {
	URL        string
	Enabled    bool
	HasSecret  bool
	SecretHint string
}

// RemoteConfig đọc cấu hình điều khiển từ xa. Chưa đủ URL và bí mật thì Enabled luôn false.
func (s *Service) RemoteConfig() RemoteConfig {
	c := RemoteConfig{}
	c.URL, _ = s.st.Get(kRemoteURL)
	c.Secret, _, _ = s.st.GetSecret(kRemoteSecret)
	on, _ := s.st.Get(kRemoteOn)
	c.Enabled = on == "1" && c.URL != "" && c.Secret != ""
	return c
}

// RemoteState đọc cấu hình để hiển thị.
func (s *Service) RemoteState() RemoteState {
	c := s.RemoteConfig()
	on, _ := s.st.Get(kRemoteOn)
	st := RemoteState{URL: c.URL, Enabled: on == "1", HasSecret: c.Secret != ""}
	if st.HasSecret {
		st.SecretHint = "" + tail(c.Secret, 4)
	}
	return st
}

// NormalizeRemoteURL kiểm tra địa chỉ trang điều khiển từ xa: phải là https (http chỉ cho máy này) và không có đường dẫn.
func NormalizeRemoteURL(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return "", Errorf("địa chỉ trang từ xa không hợp lệ, ví dụ https://ten-project.vercel.app")
	}
	local := u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1"
	if u.Scheme != "https" && !(u.Scheme == "http" && local) {
		return "", Errorf("địa chỉ trang từ xa phải dùng https")
	}
	if p := strings.Trim(u.Path, "/"); p != "" || u.RawQuery != "" || u.User != nil {
		return "", Errorf("chỉ nhập địa chỉ gốc, ví dụ https://ten-project.vercel.app")
	}
	return u.Scheme + "://" + u.Host, nil
}

// SetRemote lưu cấu hình điều khiển từ xa. secret rỗng là giữ bí mật cũ.
func (s *Service) SetRemote(rawURL, secret string, enabled bool) error {
	u, err := NormalizeRemoteURL(rawURL)
	if err != nil {
		return err
	}
	secret = strings.TrimSpace(secret)
	if secret != "" {
		if len(secret) < MinRemoteSecret {
			return Errorf("mã bí mật phải dài ít nhất %d ký tự", MinRemoteSecret)
		}
	} else if _, ok, _ := s.st.GetSecret(kRemoteSecret); !ok {
		return Errorf("cần nhập mã bí mật (AGENT_SECRET đã đặt trên Vercel)")
	}
	if err := s.st.Set(kRemoteURL, u); err != nil {
		return err
	}
	if secret != "" {
		if err := s.st.SetSecret(kRemoteSecret, secret); err != nil {
			return err
		}
	}
	on := "0"
	if enabled {
		on = "1"
	}
	if err := s.st.Set(kRemoteOn, on); err != nil {
		return err
	}
	if enabled {
		s.note("info", "settings", "bật điều khiển từ xa tại %s", u)
	} else {
		s.note("info", "settings", "lưu cấu hình điều khiển từ xa (đang tắt)")
	}
	s.remoteChanged()
	return nil
}

// ClearRemote xoá cấu hình điều khiển từ xa.
func (s *Service) ClearRemote() error {
	for _, k := range []string{kRemoteURL, kRemoteSecret, kRemoteOn} {
		if err := s.st.Delete(k); err != nil {
			return err
		}
	}
	s.note("info", "settings", "đã xoá cấu hình điều khiển từ xa")
	s.remoteChanged()
	return nil
}

// OnRemoteChange đăng ký hàm được gọi khi cấu hình điều khiển từ xa đổi.
func (s *Service) OnRemoteChange(f func()) {
	s.mu.Lock()
	s.onRemoteChange = f
	s.mu.Unlock()
}

func (s *Service) remoteChanged() {
	s.mu.Lock()
	f := s.onRemoteChange
	s.mu.Unlock()
	if f != nil {
		f()
	}
}

// Audit ghi một sự kiện hệ thống (ví dụ lệnh nhận từ trang điều khiển từ xa). Không truyền bí mật vào đây.
func (s *Service) Audit(kind, format string, a ...any) {
	s.note("info", kind, format, a...)
}

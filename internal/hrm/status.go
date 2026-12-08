package hrm

import (
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strings"
)

// Các action gửi lên HRM.
const (
	ActionCheckIn  = "checkin"
	ActionCheckOut = "checkout"
)

var (
	reCSRF     = regexp.MustCompile(`name="_csrfToken"[^>]*value="([^"]+)"`)
	reTime     = regexp.MustCompile(`Check-In Time:\s*([0-9:]+)`)
	reCheckIn  = regexp.MustCompile(`(?s)<button[^>]*\bcheck-in\b[^>]*>`)
	reCheckOut = regexp.MustCompile(`(?s)<button[^>]*\bcheck-out\b[^>]*>`)
)

// Status là trạng thái chấm công hôm nay đọc từ trang /checkin_online.
type Status struct {
	CheckInTime string
	CanCheckIn  bool
	CanCheckOut bool
	CSRF        string
}

// Status đọc trạng thái chấm công hôm nay.
func (c *Client) Status() (*Status, error) {
	body, err := c.Get("/checkin_online")
	if err != nil {
		return nil, err
	}
	s := &Status{}
	if m := reTime.FindStringSubmatch(body); m != nil {
		s.CheckInTime = m[1]
	}
	if m := reCSRF.FindStringSubmatch(body); m != nil {
		s.CSRF = m[1]
	}
	bi, bo := reCheckIn.FindString(body), reCheckOut.FindString(body)
	if bi == "" || bo == "" || s.CSRF == "" {
		return nil, errors.New("không đọc được trang check-in (giao diện có thể đã đổi)")
	}
	s.CanCheckIn = !strings.Contains(bi, "disabled")
	s.CanCheckOut = !strings.Contains(bo, "disabled")
	return s, nil
}

// Allowed kiểm tra nút tương ứng với action có đang mở không.
func (s *Status) Allowed(action string) error {
	if action == ActionCheckIn && !s.CanCheckIn {
		return errors.New("nút Check-In đang bị khóa, không thể check-in")
	}
	if action == ActionCheckOut && !s.CanCheckOut {
		return errors.New("nút Check-Out đang bị khóa, không thể check-out")
	}
	return nil
}

// Done cho biết nút của action đã khoá lại, tức server đã ghi nhận.
func (s *Status) Done(action string) bool {
	if action == ActionCheckOut {
		return !s.CanCheckOut
	}
	return !s.CanCheckIn
}

// Submit gửi action lên HRM và trả về trạng thái sau đó.
func (c *Client) Submit(action string, s *Status) (*Status, error) {
	// Bước kiểm tra session giống trang web.
	_, out, err := c.postForm("/checksessioncheckin", url.Values{"_csrfToken": {s.CSRF}}, true)
	if err != nil {
		return nil, err
	}
	if !strings.Contains(out, "true") {
		return nil, fmt.Errorf("checksession không hợp lệ: %s", strings.TrimSpace(out))
	}

	resp, _, err := c.postForm("/checkin_online", url.Values{
		"_csrfToken":    {s.CSRF},
		"requestAction": {action},
	}, false)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("POST /checkin_online: %s", resp.Status)
	}
	return c.Status()
}

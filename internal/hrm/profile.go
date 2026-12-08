package hrm

import (
	"errors"
	"fmt"
	"regexp"
	"strings"
)

var (
	reProfile = regexp.MustCompile(`(?s)<label[^>]*>\s*([^<]*?)\s*</label>\s*:\s*([^<]*)`)
	reName    = regexp.MustCompile(`(?s)<div class="profile-head">.*?<h1>([^<]*)</h1>`)
)

// Field là một cặp "nhãn: giá trị" trong hồ sơ.
type Field struct{ Key, Value string }

// ProfileFields trả về tên hiển thị và các cặp "nhãn: giá trị" không rỗng.
func (c *Client) ProfileFields() (string, []Field, error) {
	body, err := c.Get("/users/profile")
	if err != nil {
		return "", nil, err
	}
	name := ""
	if m := reName.FindStringSubmatch(body); m != nil {
		name = plain(m[1])
	}
	var fs []Field
	for _, m := range reProfile.FindAllStringSubmatch(body, -1) {
		if k, v := plain(m[1]), plain(m[2]); k != "" && v != "" {
			fs = append(fs, Field{k, v})
		}
	}
	if name == "" && len(fs) == 0 {
		return "", nil, errors.New("không đọc được hồ sơ (giao diện có thể đã đổi)")
	}
	return name, fs, nil
}

// Identity trả về tên, mã nhân viên và username dạng text.
func (c *Client) Identity() (string, error) {
	name, fs, err := c.ProfileFields()
	if err != nil {
		return "", err
	}
	get := func(label string) string {
		for _, f := range fs {
			if strings.EqualFold(f.Key, label) {
				return f.Value
			}
		}
		return "-"
	}
	if name == "" {
		name = get("Full name")
	}
	return fmt.Sprintf("Tên: %s\nMã nhân viên: %s\nUsername: %s", name, get("Employee code"), get("User Name")), nil
}

// Whoami trả về tên và mã nhân viên của tài khoản đang đăng nhập.
func (c *Client) Whoami() (name, code string, err error) {
	n, fs, err := c.ProfileFields()
	if err != nil {
		return "", "", err
	}
	for _, f := range fs {
		switch {
		case strings.EqualFold(f.Key, "Employee code"):
			code = f.Value
		case n == "" && strings.EqualFold(f.Key, "Full name"):
			n = f.Value
		}
	}
	if code == "" {
		return "", "", errors.New("không đọc được mã nhân viên từ hồ sơ")
	}
	return n, code, nil
}

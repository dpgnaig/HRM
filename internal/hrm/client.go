// Package hrm là client cho HRM Extreme Việt Nam (https://hrm.extremevn.vn).
// HRM không có API công khai và đăng nhập bằng Google, nên client dùng session cookie lấy từ trình duyệt.
package hrm

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"sort"
	"strings"
	"time"
)

// BaseURL là địa chỉ HRM.
const BaseURL = "https://hrm.extremevn.vn"

// ErrSession cho biết HRM đã chuyển hướng về trang đăng nhập: session hết hạn.
var ErrSession = errors.New("session HRM hết hạn, cần đăng nhập lại và đổi cookie")

// Client gọi HRM bằng một session cookie. An toàn khi dùng từ nhiều goroutine ở mức HTTP,
// nhưng người gọi nên tuần tự hoá các thao tác thay đổi dữ liệu (check-in, check-out).
type Client struct {
	c   *http.Client
	jar *cookiejar.Jar
	u   *url.URL
}

// New tạo client từ chuỗi cookie dạng "a=1; b=2".
func New(cookieHeader string) (*Client, error) {
	jar, err := cookiejar.New(nil)
	if err != nil {
		return nil, err
	}
	u, _ := url.Parse(BaseURL)
	// Dùng http.Request để tận dụng parser cookie của thư viện chuẩn.
	r := &http.Request{Header: http.Header{"Cookie": {cookieHeader}}}
	jar.SetCookies(u, r.Cookies())
	return &Client{jar: jar, u: u, c: &http.Client{
		Timeout: 30 * time.Second,
		Jar:     jar,
		// Không tự theo redirect để phát hiện session hết hạn.
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}, nil
}

// CookieString trả về cookie hiện tại trong jar dạng "a=1; b=2", sắp xếp theo tên.
// Giá trị đổi khi server cấp cookie mới.
func (c *Client) CookieString() string {
	cs := c.jar.Cookies(c.u)
	sort.Slice(cs, func(i, j int) bool { return cs[i].Name < cs[j].Name })
	parts := make([]string, len(cs))
	for i, ck := range cs {
		parts[i] = ck.Name + "=" + ck.Value
	}
	return strings.Join(parts, "; ")
}

func (c *Client) do(req *http.Request) (*http.Response, string, error) {
	req.Header.Set("User-Agent", "hrmgo/0.2")
	resp, err := c.c.Do(req)
	if err != nil {
		return nil, "", err
	}
	defer resp.Body.Close()
	if strings.Contains(resp.Header.Get("Location"), "/users/login") {
		return resp, "", ErrSession
	}
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 5<<20))
	return resp, string(b), nil
}

// Get tải một trang. Trả về ErrSession nếu session hết hạn.
func (c *Client) Get(path string) (string, error) {
	req, err := http.NewRequest("GET", BaseURL+path, nil)
	if err != nil {
		return "", err
	}
	resp, body, err := c.do(req)
	if err != nil {
		return "", err
	}
	if resp.StatusCode != 200 {
		return "", fmt.Errorf("GET %s: %s", path, resp.Status)
	}
	return body, nil
}

func (c *Client) postForm(path string, form url.Values, ajax bool) (*http.Response, string, error) {
	req, err := http.NewRequest("POST", BaseURL+path, strings.NewReader(form.Encode()))
	if err != nil {
		return nil, "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Referer", BaseURL+"/checkin_online")
	if ajax {
		req.Header.Set("X-Requested-With", "XMLHttpRequest")
	}
	return c.do(req)
}

// Ping gọi một trang nhẹ để giữ session và kiểm tra còn sống không.
func (c *Client) Ping() error {
	_, err := c.Get("/checkin_online")
	return err
}

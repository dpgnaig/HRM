// Package config đọc cấu hình khởi động từ tham số dòng lệnh. Mọi cài đặt khác (bot, chu kỳ ping,
// cookie, mật khẩu) nằm trong cơ sở dữ liệu và được đặt qua giao diện web.
package config

import (
	"flag"
	"net"
	"path/filepath"
)

// Config là cấu hình khởi động.
type Config struct {
	Addr    string // địa chỉ web lắng nghe
	DataDir string // thư mục chứa DB và file khoá
}

// Parse đọc tham số dòng lệnh (không gồm tên chương trình).
func Parse(args []string) (Config, error) {
	var c Config
	fs := flag.NewFlagSet("hrmgo", flag.ContinueOnError)
	fs.StringVar(&c.Addr, "addr", "127.0.0.1:8080", "địa chỉ giao diện web; dùng 0.0.0.0:8080 để máy khác trong mạng truy cập")
	fs.StringVar(&c.DataDir, "data", "data", "thư mục lưu dữ liệu (hrmgo.db và hrmgo.key)")
	if err := fs.Parse(args); err != nil {
		return c, err
	}
	return c, nil
}

// DBPath là đường dẫn file SQLite.
func (c Config) DBPath() string { return filepath.Join(c.DataDir, "hrmgo.db") }

// KeyPath là đường dẫn file khoá mã hoá bí mật.
func (c Config) KeyPath() string { return filepath.Join(c.DataDir, "hrmgo.key") }

// Loopback cho biết web chỉ lắng nghe trên máy này.
func (c Config) Loopback() bool {
	host, _, err := net.SplitHostPort(c.Addr)
	if err != nil {
		return false
	}
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

package config

import (
	"path/filepath"
	"testing"
)

func TestParseDefaultsAndOverrides(t *testing.T) {
	c, err := Parse(nil)
	if err != nil || c.Addr != "127.0.0.1:8080" || c.DataDir != "data" {
		t.Fatalf("mặc định sai: %+v, %v", c, err)
	}
	c, err = Parse([]string{"-addr", "0.0.0.0:9000", "-data", "/opt/x"})
	if err != nil || c.Addr != "0.0.0.0:9000" || c.DataDir != "/opt/x" {
		t.Fatalf("ghi đè sai: %+v, %v", c, err)
	}
	if filepath.ToSlash(c.DBPath()) != "/opt/x/hrmgo.db" || filepath.ToSlash(c.KeyPath()) != "/opt/x/hrmgo.key" {
		t.Fatalf("đường dẫn sai: %s %s", c.DBPath(), c.KeyPath())
	}
	if _, err := Parse([]string{"-khong-co"}); err == nil {
		t.Fatal("tham số lạ phải báo lỗi")
	}
}

func TestLoopback(t *testing.T) {
	for addr, want := range map[string]bool{
		"127.0.0.1:8080": true, "localhost:8080": true, "[::1]:8080": true,
		"0.0.0.0:8080": false, "192.168.1.10:8080": false, ":8080": false,
	} {
		if got := (Config{Addr: addr}).Loopback(); got != want {
			t.Errorf("Loopback(%q) = %v, muốn %v", addr, got, want)
		}
	}
}

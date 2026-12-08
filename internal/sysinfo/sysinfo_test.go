package sysinfo

import "testing"

func TestUsage(t *testing.T) {
	a := &cpuSample{idle: 100, total: 200}
	cases := []struct {
		name string
		b    *cpuSample
		want float64
	}{
		{"nửa tải", &cpuSample{idle: 150, total: 300}, 50},
		{"rảnh hoàn toàn", &cpuSample{idle: 200, total: 300}, 0},
		{"kín tải", &cpuSample{idle: 100, total: 300}, 100},
		{"bộ đếm không đổi", &cpuSample{idle: 100, total: 200}, 0},
		{"bộ đếm lùi", &cpuSample{idle: 50, total: 100}, 0},
	}
	for _, c := range cases {
		if got := usage(a, c.b); got != c.want {
			t.Errorf("%s: usage = %v, want %v", c.name, got, c.want)
		}
	}
}

func TestRead(t *testing.T) {
	in, err := Read()
	if err != nil {
		t.Skipf("không đọc được trên máy này: %v", err)
	}
	if in.MemTotal == 0 || in.MemUsed > in.MemTotal {
		t.Errorf("RAM bất thường: %+v", in)
	}
	if in.CPUPercent < 0 || in.CPUPercent > 100 || in.MemPercent < 0 || in.MemPercent > 100 {
		t.Errorf("phần trăm ngoài [0,100]: %+v", in)
	}
	if b := in.Battery; b != nil && (b.Percent < 0 || b.Percent > 100) {
		t.Errorf("pin bất thường: %+v", b)
	}
}

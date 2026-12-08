// Package sysinfo đọc thông tin máy đang chạy hrmgo: CPU, RAM, pin.
// Không dùng thư viện ngoài. Windows gọi kernel32, Linux đọc /proc và /sys.
package sysinfo

import (
	"errors"
	"sync"
	"time"
)

// Battery là trạng thái pin. Máy bàn hoặc VM không có pin thì Info.Battery là nil.
type Battery struct {
	Percent  int  `json:"percent"`
	Charging bool `json:"charging"`
	// PluggedIn là true khi đang cắm sạc (kể cả pin đã đầy).
	PluggedIn bool `json:"plugged_in"`
}

// Info là một lần đo.
type Info struct {
	CPUPercent float64  `json:"cpu_percent"`
	MemTotal   uint64   `json:"mem_total"`
	MemUsed    uint64   `json:"mem_used"`
	MemPercent float64  `json:"mem_percent"`
	Battery    *Battery `json:"battery"`
}

// ErrUnsupported báo hệ điều hành này chưa được hỗ trợ.
var ErrUnsupported = errors.New("sysinfo: hệ điều hành chưa được hỗ trợ")

// sampleGap là khoảng giữa hai lần đọc bộ đếm CPU. Quá ngắn thì số nhiễu.
const sampleGap = 250 * time.Millisecond

var (
	mu   sync.Mutex
	last *cpuSample
)

type cpuSample struct {
	idle, total uint64
	at          time.Time
}

// Read đo CPU, RAM và pin. CPU lấy theo chênh lệch giữa hai lần đọc nên một lần gọi tốn khoảng 250ms.
// Các lần gọi đồng thời được xếp hàng, nên gọi dày cũng không làm tăng tải.
func Read() (Info, error) {
	mu.Lock()
	defer mu.Unlock()

	var in Info
	cpu, err := cpuPercent()
	if err != nil {
		return in, err
	}
	in.CPUPercent = cpu
	if in.MemTotal, in.MemUsed, err = memory(); err != nil {
		return in, err
	}
	if in.MemTotal > 0 {
		in.MemPercent = round1(float64(in.MemUsed) * 100 / float64(in.MemTotal))
	}
	in.Battery = battery() // lỗi hoặc không có pin đều cho nil
	return in, nil
}

func cpuPercent() (float64, error) {
	prev := last
	if prev == nil || time.Since(prev.at) > 5*time.Second {
		idle, total, err := cpuTimes()
		if err != nil {
			return 0, err
		}
		prev = &cpuSample{idle, total, time.Now()}
		time.Sleep(sampleGap)
	}
	idle, total, err := cpuTimes()
	if err != nil {
		return 0, err
	}
	cur := &cpuSample{idle, total, time.Now()}
	last = cur
	return usage(prev, cur), nil
}

func usage(a, b *cpuSample) float64 {
	if b.total <= a.total || b.idle < a.idle {
		return 0
	}
	dt := float64(b.total - a.total)
	di := float64(b.idle - a.idle)
	p := (dt - di) * 100 / dt
	if p < 0 {
		p = 0
	}
	if p > 100 {
		p = 100
	}
	return round1(p)
}

func round1(f float64) float64 {
	return float64(int(f*10+0.5)) / 10
}

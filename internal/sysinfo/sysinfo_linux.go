//go:build linux

package sysinfo

import (
	"bufio"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// cpuTimes đọc dòng "cpu" đầu tiên của /proc/stat. idle gồm cả iowait.
func cpuTimes() (idle, total uint64, err error) {
	b, err := os.ReadFile("/proc/stat")
	if err != nil {
		return 0, 0, err
	}
	line, _, _ := strings.Cut(string(b), "\n")
	f := strings.Fields(line)
	if len(f) < 5 || f[0] != "cpu" {
		return 0, 0, errors.New("sysinfo: /proc/stat không đúng định dạng")
	}
	for i, s := range f[1:] {
		v, err := strconv.ParseUint(s, 10, 64)
		if err != nil {
			return 0, 0, err
		}
		// Bỏ guest (cột 9, 10) vì đã nằm trong user và nice.
		if i < 8 {
			total += v
		}
		if i == 3 || i == 4 {
			idle += v
		}
	}
	return idle, total, nil
}

func memory() (total, used uint64, err error) {
	f, err := os.Open("/proc/meminfo")
	if err != nil {
		return 0, 0, err
	}
	defer f.Close()
	var avail uint64
	var haveAvail bool
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		k, v, ok := strings.Cut(sc.Text(), ":")
		if !ok {
			continue
		}
		fs := strings.Fields(v)
		if len(fs) == 0 {
			continue
		}
		n, err := strconv.ParseUint(fs[0], 10, 64)
		if err != nil {
			continue
		}
		switch k {
		case "MemTotal":
			total = n * 1024
		case "MemAvailable":
			avail, haveAvail = n*1024, true
		}
	}
	if total == 0 || !haveAvail || avail > total {
		return 0, 0, errors.New("sysinfo: /proc/meminfo thiếu MemTotal hoặc MemAvailable")
	}
	return total, total - avail, nil
}

func battery() *Battery {
	dirs, _ := filepath.Glob("/sys/class/power_supply/BAT*")
	for _, d := range dirs {
		c, err := os.ReadFile(filepath.Join(d, "capacity"))
		if err != nil {
			continue
		}
		pct, err := strconv.Atoi(strings.TrimSpace(string(c)))
		if err != nil || pct < 0 || pct > 100 {
			continue
		}
		st, _ := os.ReadFile(filepath.Join(d, "status"))
		s := strings.TrimSpace(string(st))
		return &Battery{Percent: pct, Charging: s == "Charging", PluggedIn: s == "Charging" || s == "Full"}
	}
	return nil
}

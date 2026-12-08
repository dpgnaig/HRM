//go:build windows

package sysinfo

import (
	"syscall"
	"unsafe"
)

var (
	kernel32             = syscall.NewLazyDLL("kernel32.dll")
	procGetSystemTimes   = kernel32.NewProc("GetSystemTimes")
	procGlobalMemory     = kernel32.NewProc("GlobalMemoryStatusEx")
	procGetSystemPowerSt = kernel32.NewProc("GetSystemPowerStatus")
)

func ft(f syscall.Filetime) uint64 { return uint64(f.HighDateTime)<<32 | uint64(f.LowDateTime) }

// cpuTimes trả về thời gian rảnh và tổng thời gian CPU. Kernel time đã gồm cả idle.
func cpuTimes() (idle, total uint64, err error) {
	var i, k, u syscall.Filetime
	r, _, e := procGetSystemTimes.Call(uintptr(unsafe.Pointer(&i)), uintptr(unsafe.Pointer(&k)), uintptr(unsafe.Pointer(&u)))
	if r == 0 {
		return 0, 0, e
	}
	return ft(i), ft(k) + ft(u), nil
}

type memoryStatusEx struct {
	Length               uint32
	MemoryLoad           uint32
	TotalPhys            uint64
	AvailPhys            uint64
	TotalPageFile        uint64
	AvailPageFile        uint64
	TotalVirtual         uint64
	AvailVirtual         uint64
	AvailExtendedVirtual uint64
}

func memory() (total, used uint64, err error) {
	m := memoryStatusEx{Length: uint32(unsafe.Sizeof(memoryStatusEx{}))}
	r, _, e := procGlobalMemory.Call(uintptr(unsafe.Pointer(&m)))
	if r == 0 {
		return 0, 0, e
	}
	return m.TotalPhys, m.TotalPhys - m.AvailPhys, nil
}

type powerStatus struct {
	ACLineStatus        byte
	BatteryFlag         byte
	BatteryLifePercent  byte
	SystemStatusFlag    byte
	BatteryLifeTime     uint32
	BatteryFullLifeTime uint32
}

func battery() *Battery {
	var p powerStatus
	r, _, _ := procGetSystemPowerSt.Call(uintptr(unsafe.Pointer(&p)))
	// BatteryFlag 128 = không có pin, 255 = không rõ. Percent 255 = không rõ.
	if r == 0 || p.BatteryFlag&128 != 0 || p.BatteryFlag == 255 || p.BatteryLifePercent > 100 {
		return nil
	}
	return &Battery{
		Percent:   int(p.BatteryLifePercent),
		Charging:  p.BatteryFlag&8 != 0,
		PluggedIn: p.ACLineStatus == 1,
	}
}

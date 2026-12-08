//go:build !windows && !linux

package sysinfo

func cpuTimes() (idle, total uint64, err error) { return 0, 0, ErrUnsupported }
func memory() (total, used uint64, err error)   { return 0, 0, ErrUnsupported }
func battery() *Battery                         { return nil }

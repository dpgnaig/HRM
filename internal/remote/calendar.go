package remote

import (
	"sync"
	"time"

	"hrmgo/internal/hrm"
)

const (
	calLookback = 31               // lấy cả đơn nghỉ bắt đầu trước đầu tháng nhưng kéo sang tháng này, như app web
	calTTL      = 10 * time.Minute // đơn nghỉ và ngày lễ hiếm khi đổi, không cần hỏi HRM mỗi lần chụp ảnh (30 giây khi có người xem)
	maxLeaves   = 200              // trang từ xa từ chối mảng lớn hơn
	maxHolidays = 100
)

// calCache nhớ đơn nghỉ phép và ngày lễ đã lấy từ HRM.
type calCache struct {
	mu       sync.Mutex
	key      string
	at       time.Time
	leaves   *[]LeaveJSON
	holidays *[]HolidayJSON
}

// calendar trả về đơn nghỉ phép và ngày lễ phủ [from-calLookback, to]. Mỗi phần được hỏi riêng và lỗi riêng:
// hỏi lỗi thì dùng bản đã nhớ của cùng khoảng (nếu có), không thì nil để trang dùng cách dự phòng.
func (a *Agent) calendar(from, to string) (*[]LeaveJSON, *[]HolidayJSON) {
	start := from
	if t, err := time.Parse("2006-01-02", from); err == nil {
		start = t.AddDate(0, 0, -calLookback).Format("2006-01-02")
	}
	key := start + "|" + to

	a.cal.mu.Lock()
	defer a.cal.mu.Unlock()
	if a.cal.key == key && time.Since(a.cal.at) < calTTL {
		return a.cal.leaves, a.cal.holidays
	}
	if a.cal.key != key {
		a.cal.leaves, a.cal.holidays = nil, nil // khoảng khác thì bản nhớ cũ không dùng được
	}
	if ls, err := a.leaves(start, to); err == nil {
		out := make([]LeaveJSON, 0, len(ls))
		for _, l := range ls {
			if len(out) >= maxLeaves {
				break
			}
			out = append(out, LeaveJSON{Start: l.Start, End: l.End, Type: l.Type, Duration: l.Duration, Status: l.Status})
		}
		a.cal.leaves = &out
	}
	if hs, err := a.holidays(start, to); err == nil {
		out := make([]HolidayJSON, 0, len(hs))
		for _, h := range hs {
			if len(out) >= maxHolidays {
				break
			}
			out = append(out, HolidayJSON{Date: h.Date, Title: h.Title})
		}
		a.cal.holidays = &out
	}
	a.cal.key, a.cal.at = key, time.Now()
	return a.cal.leaves, a.cal.holidays
}

// Hai hàm lấy dữ liệu được tách ra để kiểm thử mà không cần HRM thật.
type leaveSource func(from, to string) ([]hrm.Leave, error)
type holidaySource func(from, to string) ([]hrm.Holiday, error)

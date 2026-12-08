package remote

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"hrmgo/internal/hrm"
)

type calFake struct {
	leaves     []hrm.Leave
	holidays   []hrm.Holiday
	leaveErr   error
	holidayErr error
	leaveCalls int
	holCalls   int
	gotFrom    string
	gotTo      string
}

func (f *calFake) wire(a *Agent) {
	a.leaves = func(from, to string) ([]hrm.Leave, error) {
		f.leaveCalls++
		f.gotFrom, f.gotTo = from, to
		return f.leaves, f.leaveErr
	}
	a.holidays = func(from, to string) ([]hrm.Holiday, error) {
		f.holCalls++
		return f.holidays, f.holidayErr
	}
}

func TestCalendarFetchesWithLookbackAndMapsFields(t *testing.T) {
	svc, _ := newSvc(t)
	a := New(svc)
	f := &calFake{
		leaves:   []hrm.Leave{{Start: "2026-11-30 08:00:00", End: "2026-12-01 12:00:00", Type: "Annual", Approver: "Sếp", Reason: "việc riêng tư", Duration: "1.5 days", Status: "Approved"}},
		holidays: []hrm.Holiday{{Date: "2026-12-25", Title: "Giáng sinh"}},
	}
	f.wire(a)

	ls, hs := a.calendar("2026-12-01", "2026-12-08")
	if f.gotFrom != "2026-10-31" || f.gotTo != "2026-12-08" {
		t.Fatalf("khoảng ngày hỏi HRM = %s..%s, muốn lùi 31 ngày", f.gotFrom, f.gotTo)
	}
	if ls == nil || hs == nil || len(*ls) != 1 || len(*hs) != 1 {
		t.Fatalf("thiếu dữ liệu: %v %v", ls, hs)
	}
	raw, _ := json.Marshal(*ls)
	if strings.Contains(string(raw), "Sếp") || strings.Contains(string(raw), "riêng tư") {
		t.Fatalf("không được gửi người duyệt và lý do nghỉ: %s", raw)
	}
	if (*ls)[0].Status != "Approved" || (*ls)[0].Duration != "1.5 days" || (*hs)[0].Title != "Giáng sinh" {
		t.Fatalf("sai trường: %+v %+v", (*ls)[0], (*hs)[0])
	}
}

func TestCalendarCachesAndRefreshesOnNewRange(t *testing.T) {
	svc, _ := newSvc(t)
	a := New(svc)
	f := &calFake{}
	f.wire(a)

	a.calendar("2026-12-01", "2026-12-08")
	a.calendar("2026-12-01", "2026-12-08")
	a.calendar("2026-12-01", "2026-12-08")
	if f.leaveCalls != 1 || f.holCalls != 1 {
		t.Fatalf("trong TTL chỉ hỏi HRM một lần, hỏi %d/%d", f.leaveCalls, f.holCalls)
	}
	a.calendar("2026-12-01", "2026-12-09") // sang ngày mới: khoảng khác
	if f.leaveCalls != 2 {
		t.Fatalf("khoảng ngày đổi phải hỏi lại, leaveCalls=%d", f.leaveCalls)
	}
	a.cal.mu.Lock()
	a.cal.at = time.Now().Add(-calTTL - time.Second) // hết hạn
	a.cal.mu.Unlock()
	a.calendar("2026-12-01", "2026-12-09")
	if f.leaveCalls != 3 {
		t.Fatalf("hết TTL phải hỏi lại, leaveCalls=%d", f.leaveCalls)
	}
}

func TestCalendarEmptyIsKnownButErrorIsUnknown(t *testing.T) {
	svc, _ := newSvc(t)
	a := New(svc)
	f := &calFake{leaveErr: errors.New("HRM lỗi"), holidayErr: errors.New("HRM lỗi")}
	f.wire(a)
	if ls, hs := a.calendar("2026-12-01", "2026-12-08"); ls != nil || hs != nil {
		t.Fatalf("lỗi HRM mà chưa có bản nhớ phải là nil (không biết): %v %v", ls, hs)
	}

	svc2, _ := newSvc(t)
	b := New(svc2)
	g := &calFake{} // HRM trả rỗng: chắc chắn không có
	g.wire(b)
	ls, hs := b.calendar("2026-12-01", "2026-12-08")
	if ls == nil || hs == nil || len(*ls) != 0 || len(*hs) != 0 {
		t.Fatalf("rỗng thật phải là con trỏ tới mảng rỗng: %v %v", ls, hs)
	}
	raw, _ := json.Marshal(MonthJSON{From: "a", To: "b", Rows: []RowJSON{}, Leaves: ls, Holidays: hs})
	if !strings.Contains(string(raw), `"leaves":[]`) || !strings.Contains(string(raw), `"holidays":[]`) {
		t.Fatalf("mảng rỗng phải ra [] chứ không bị bỏ: %s", raw)
	}
	raw, _ = json.Marshal(MonthJSON{From: "a", To: "b", Rows: []RowJSON{}})
	if strings.Contains(string(raw), "leaves") || strings.Contains(string(raw), "holidays") {
		t.Fatalf("không biết thì phải bị bỏ khỏi JSON: %s", raw)
	}
}

func TestCalendarKeepsStaleDataWhenHRMFailsLater(t *testing.T) {
	svc, _ := newSvc(t)
	a := New(svc)
	f := &calFake{leaves: []hrm.Leave{{Start: "2026-12-02 08:00:00", End: "2026-12-02 12:00:00", Status: "Approved"}}}
	f.wire(a)
	a.calendar("2026-12-01", "2026-12-08")

	a.cal.mu.Lock()
	a.cal.at = time.Now().Add(-calTTL - time.Second)
	a.cal.mu.Unlock()
	f.leaveErr, f.holidayErr = errors.New("mất mạng"), errors.New("mất mạng")
	ls, hs := a.calendar("2026-12-01", "2026-12-08")
	if ls == nil || len(*ls) != 1 {
		t.Fatalf("HRM lỗi thì giữ bản đã nhớ của cùng khoảng: %v", ls)
	}
	if hs == nil || len(*hs) != 0 {
		t.Fatalf("ngày lễ rỗng đã nhớ phải được giữ: %v", hs)
	}
}

func TestCalendarCapsSize(t *testing.T) {
	svc, _ := newSvc(t)
	a := New(svc)
	f := &calFake{}
	for i := 0; i < maxLeaves+50; i++ {
		f.leaves = append(f.leaves, hrm.Leave{Start: "2026-12-02 08:00:00", End: "2026-12-02 09:00:00", Status: "Approved"})
	}
	for i := 0; i < maxHolidays+50; i++ {
		f.holidays = append(f.holidays, hrm.Holiday{Date: "2026-12-25", Title: "x"})
	}
	f.wire(a)
	ls, hs := a.calendar("2026-12-01", "2026-12-08")
	if len(*ls) != maxLeaves || len(*hs) != maxHolidays {
		t.Fatalf("phải cắt về giới hạn của trang từ xa: %d %d", len(*ls), len(*hs))
	}
}

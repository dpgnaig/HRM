package app

import (
	"strings"
	"testing"
	"time"

	"hrmgo/internal/hrm"
)

// 2026-12-07 là thứ Hai.
func at(day string, hhmm string) time.Time {
	t, err := time.ParseInLocation("2006-01-02 15:04", day+" "+hhmm, time.Local)
	if err != nil {
		panic(err)
	}
	return t
}

func okInput() ScheduleInput {
	return ScheduleInput{Action: hrm.ActionCheckIn, Time: "08:25", Days: []int{1, 2, 3, 4, 5}, Jitter: 0, Enabled: true}
}

func TestScheduleValidation(t *testing.T) {
	s := newSvc(t, Options{})
	now := at("2026-12-07", "06:00")
	bad := map[string]func(*ScheduleInput){
		"hành động lạ":   func(in *ScheduleInput) { in.Action = "refresh" },
		"giờ sai":        func(in *ScheduleInput) { in.Time = "25:00" },
		"giờ rỗng":       func(in *ScheduleInput) { in.Time = "" },
		"lệch âm":        func(in *ScheduleInput) { in.Jitter = -1 },
		"lệch quá lớn":   func(in *ScheduleInput) { in.Jitter = MaxJitterMin + 1 },
		"không có ngày":  func(in *ScheduleInput) { in.Days = nil },
		"thứ ngoài 1..7": func(in *ScheduleInput) { in.Days = []int{0} },
		"thứ 8":          func(in *ScheduleInput) { in.Days = []int{8} },
	}
	for name, mut := range bad {
		in := okInput()
		mut(&in)
		if _, _, err := s.SaveSchedule(in, now); err == nil {
			t.Errorf("%s phải bị từ chối", name)
		} else if _, ok := IsUserError(err); !ok {
			t.Errorf("%s: lỗi phải là UserError, được %T", name, err)
		}
	}
	if n := len(s.Schedules()); n != 0 {
		t.Fatalf("lịch sai không được lưu, có %d", n)
	}

	in := okInput()
	in.Days = []int{5, 1, 1, 3}
	in.Time = " 8:05 "
	sc, created, err := s.SaveSchedule(in, now)
	if err != nil || !created {
		t.Fatalf("lưu = %v, created=%v", err, created)
	}
	if sc.Time != "08:05" || len(sc.Days) != 3 || sc.Days[0] != 1 || sc.Days[2] != 5 {
		t.Fatalf("phải chuẩn hoá giờ và ngày: %+v", sc)
	}
	if len(sc.ID) != 8 {
		t.Fatalf("id phải có 8 ký tự hex: %q", sc.ID)
	}
}

func TestSaveScheduleLimitAndUnknownID(t *testing.T) {
	s := newSvc(t, Options{})
	now := at("2026-12-07", "06:00")
	for i := 0; i < MaxSchedules; i++ {
		if _, _, err := s.SaveSchedule(okInput(), now); err != nil {
			t.Fatal(err)
		}
	}
	if _, _, err := s.SaveSchedule(okInput(), now); err == nil || !strings.Contains(err.Error(), "tối đa") {
		t.Fatalf("lịch thứ %d phải bị từ chối: %v", MaxSchedules+1, err)
	}
	in := okInput()
	in.ID = "deadbeef"
	if _, _, err := s.SaveSchedule(in, now); err == nil {
		t.Fatal("sửa lịch không tồn tại phải lỗi")
	}
	if _, err := s.DeleteSchedule("deadbeef"); err == nil {
		t.Fatal("xoá lịch không tồn tại phải lỗi")
	}
}

func TestSaveSchedulePastTimeDoesNotFireImmediately(t *testing.T) {
	s := newSvc(t, Options{})
	// Thứ Hai 08:30, giờ hẹn 08:25 đã qua: không được chạy ngay khi vừa lưu.
	now := at("2026-12-07", "08:30")
	sc, _, err := s.SaveSchedule(okInput(), now)
	if err != nil {
		t.Fatal(err)
	}
	if sc.LastRun != "2026-12-07" {
		t.Fatalf("giờ đã qua phải tính là đã xử lý hôm nay: %+v", sc)
	}
	if due := DueSchedules(s.Schedules(), now); len(due) != 0 {
		t.Fatalf("không được chạy ngay: %+v", due)
	}
	// Giờ hẹn còn ở phía trước thì để chạy.
	early := at("2026-12-08", "07:00")
	sc2, _, _ := s.SaveSchedule(okInput(), early)
	if sc2.LastRun != "" {
		t.Fatalf("giờ chưa tới thì chưa được đánh dấu: %+v", sc2)
	}
}

func TestSaveScheduleToggleKeepsLastRunButTimingResets(t *testing.T) {
	s := newSvc(t, Options{})
	now := at("2026-12-07", "06:00")
	sc, _, _ := s.SaveSchedule(okInput(), now)
	if err := s.MarkScheduleRun(sc.ID, "2026-12-07"); err != nil {
		t.Fatal(err)
	}

	// Chỉ bật/tắt: giữ nguyên lần chạy gần nhất, không chạy lại trong ngày.
	in := okInput()
	in.ID, in.Enabled = sc.ID, false
	got, created, err := s.SaveSchedule(in, now)
	if err != nil || created {
		t.Fatalf("sửa = %v created=%v", err, created)
	}
	if got.LastRun != "2026-12-07" || got.Enabled {
		t.Fatalf("tắt phải giữ LastRun: %+v", got)
	}

	// Đổi giờ sang buổi chiều (chưa tới): được chạy lại hôm nay.
	in.Enabled, in.Time = true, "17:35"
	got, _, _ = s.SaveSchedule(in, now)
	if got.LastRun != "" {
		t.Fatalf("đổi giờ chưa tới phải xoá LastRun: %+v", got)
	}
}

func TestFireAtJitterIsStableAndBounded(t *testing.T) {
	sc := Schedule{ID: "abcd1234", Time: "08:25", Jitter: 10, Days: []int{1}, Enabled: true}
	day := at("2026-12-07", "00:00")
	a, b := sc.FireAt(day), sc.FireAt(day)
	if !a.Equal(b) {
		t.Fatal("cùng id và ngày phải ra cùng giờ")
	}
	base := at("2026-12-07", "08:25")
	if a.Before(base) || a.After(base.Add(10*time.Minute)) {
		t.Fatalf("lệch ngoài [0,10] phút: %v", a)
	}
	varied := map[time.Time]bool{}
	for d := 0; d < 14; d++ {
		varied[sc.FireAt(day.AddDate(0, 0, d))] = true
	}
	if len(varied) < 5 {
		t.Fatalf("độ lệch phải thay đổi theo ngày, chỉ có %d giá trị khác nhau", len(varied))
	}
	sc.Jitter = 0
	if !sc.FireAt(day).Equal(base) {
		t.Fatal("không lệch thì đúng giờ hẹn")
	}
}

func TestNext(t *testing.T) {
	sc := Schedule{ID: "abcd1234", Time: "08:25", Days: []int{1, 2, 3, 4, 5}, Enabled: true}
	// Thứ Sáu 18:00: lần kế là thứ Hai.
	got, ok := sc.Next(at("2026-12-11", "18:00"))
	if !ok || got.Format("2006-01-02 15:04") != "2026-12-14 08:25" {
		t.Fatalf("Next = %v %v", got, ok)
	}
	// Thứ Hai 06:00 chưa chạy: là hôm nay. Đã chạy rồi: là thứ Ba.
	if got, _ := sc.Next(at("2026-12-07", "06:00")); got.Format("2006-01-02") != "2026-12-07" {
		t.Fatalf("hôm nay chưa chạy: %v", got)
	}
	sc.LastRun = "2026-12-07"
	if got, _ := sc.Next(at("2026-12-07", "06:00")); got.Format("2006-01-02") != "2026-12-08" {
		t.Fatalf("hôm nay đã chạy: %v", got)
	}
	sc.Enabled = false
	if _, ok := sc.Next(at("2026-12-07", "06:00")); ok {
		t.Fatal("lịch tắt không có lần chạy kế")
	}
}

func TestDueSchedules(t *testing.T) {
	sc := Schedule{ID: "abcd1234", Action: hrm.ActionCheckIn, Time: "08:25", Days: []int{1, 2, 3, 4, 5}, Enabled: true}
	list := []Schedule{sc}
	cases := []struct {
		name string
		now  time.Time
		want bool
	}{
		{"trước giờ", at("2026-12-07", "08:24"), false},
		{"đúng giờ", at("2026-12-07", "08:25"), true},
		{"trong thời gian ân hạn", at("2026-12-07", "08:34"), true},
		{"quá ân hạn thì bỏ lượt", at("2026-12-07", "08:35"), false},
		{"ngày cuối tuần", at("2026-12-12", "08:26"), false},
	}
	for _, c := range cases {
		if got := len(DueSchedules(list, c.now)) == 1; got != c.want {
			t.Errorf("%s: due=%v, muốn %v", c.name, got, c.want)
		}
	}
	list[0].LastRun = "2026-12-07"
	if len(DueSchedules(list, at("2026-12-07", "08:26"))) != 0 {
		t.Error("đã xử lý hôm nay thì không chạy lại")
	}
	list[0].LastRun, list[0].Enabled = "", false
	if len(DueSchedules(list, at("2026-12-07", "08:26"))) != 0 {
		t.Error("lịch tắt không chạy")
	}
}

func TestScheduleHistoryAndDaysText(t *testing.T) {
	s := newSvc(t, Options{})
	now := at("2026-12-07", "06:00")
	sc, _, _ := s.SaveSchedule(okInput(), now)
	s.ScheduleEvent("error", "Lịch %s thất bại", sc.Label())
	h := s.ScheduleHistory(10)
	if len(h) != 2 || h[0].Level != "error" || !strings.Contains(h[1].Message, "đã tạo lịch") {
		t.Fatalf("lịch sử sai: %+v", h)
	}
	if got := sc.DaysText(); got != "T2-T6" {
		t.Fatalf("DaysText = %q", got)
	}
	if got := (Schedule{Days: []int{1, 2, 3, 4, 5, 6, 7}}).DaysText(); got != "Mọi ngày" {
		t.Fatalf("DaysText = %q", got)
	}
	if got := (Schedule{Days: []int{1, 3, 7}}).DaysText(); got != "T2, T4, CN" {
		t.Fatalf("DaysText = %q", got)
	}
	views := s.ScheduleViews(now)
	if len(views) != 1 || views[0].NextRun == "" {
		t.Fatalf("ScheduleViews = %+v", views)
	}
	if v := newSvc(t, Options{}).ScheduleViews(now); v == nil {
		t.Fatal("khi rỗng phải là mảng rỗng, không phải nil")
	}
}

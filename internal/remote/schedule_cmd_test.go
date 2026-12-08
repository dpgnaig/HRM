package remote

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func cmd(id, action string, payload any) Command {
	raw, _ := json.Marshal(payload)
	return Command{ID: id, Action: action, At: time.Now().UnixMilli(), Payload: raw}
}

func TestExecScheduleSaveAndDelete(t *testing.T) {
	svc, _ := newSvc(t)
	a := New(svc)
	in := map[string]any{"action": "checkin", "time": "08:25", "days": []int{1, 2, 3, 4, 5}, "jitter": 5, "enabled": true}

	r := a.exec(cmd("a1", "schedule.save", in))
	if !r.OK || !strings.Contains(r.Message, "Đã tạo lịch Check-in 08:25") {
		t.Fatalf("tạo lịch: %+v", r)
	}
	list := svc.Schedules()
	if len(list) != 1 || list[0].Jitter != 5 {
		t.Fatalf("lịch chưa được lưu: %+v", list)
	}

	// Sửa theo id.
	in["id"], in["time"], in["enabled"] = list[0].ID, "08:40", false
	r = a.exec(cmd("a2", "schedule.save", in))
	if !r.OK || !strings.Contains(r.Message, "Đã cập nhật") {
		t.Fatalf("sửa lịch: %+v", r)
	}
	if got := svc.Schedules()[0]; got.Time != "08:40" || got.Enabled {
		t.Fatalf("sửa sai: %+v", got)
	}

	r = a.exec(cmd("a3", "schedule.delete", map[string]any{"id": list[0].ID}))
	if !r.OK || len(svc.Schedules()) != 0 {
		t.Fatalf("xoá lịch: %+v", r)
	}
}

func TestExecScheduleRejectsBadInput(t *testing.T) {
	svc, _ := newSvc(t)
	a := New(svc)
	cases := []struct {
		name string
		c    Command
	}{
		{"hành động không hợp lệ", cmd("b1", "schedule.save", map[string]any{"action": "refresh", "time": "08:25", "days": []int{1}, "enabled": true})},
		{"giờ sai", cmd("b2", "schedule.save", map[string]any{"action": "checkin", "time": "99:99", "days": []int{1}, "enabled": true})},
		{"không ngày", cmd("b3", "schedule.save", map[string]any{"action": "checkin", "time": "08:25", "days": []int{}, "enabled": true})},
		{"payload hỏng", Command{ID: "b4", Action: "schedule.save", At: time.Now().UnixMilli(), Payload: json.RawMessage(`"x"`)}},
		{"thiếu payload", Command{ID: "b5", Action: "schedule.save", At: time.Now().UnixMilli()}},
		{"xoá thiếu id", cmd("b6", "schedule.delete", map[string]any{})},
		{"xoá id lạ", cmd("b7", "schedule.delete", map[string]any{"id": "deadbeef"})},
	}
	for _, c := range cases {
		if r := a.exec(c.c); r.OK || r.Message == "" {
			t.Errorf("%s phải bị từ chối: %+v", c.name, r)
		}
	}
	if n := len(svc.Schedules()); n != 0 {
		t.Fatalf("không được lưu lịch nào, có %d", n)
	}
}

func TestExecScheduleStaleCommandIsDropped(t *testing.T) {
	svc, _ := newSvc(t)
	a := New(svc)
	c := cmd("c1", "schedule.save", map[string]any{"action": "checkin", "time": "08:25", "days": []int{1}, "enabled": true})
	c.At = time.Now().Add(-5 * time.Minute).UnixMilli()
	if r := a.exec(c); r.OK || !strings.Contains(r.Message, "quá hạn") {
		t.Fatalf("lệnh cũ phải bị bỏ: %+v", r)
	}
	if len(svc.Schedules()) != 0 {
		t.Fatal("lệnh quá hạn không được đặt lịch")
	}
}

func TestSnapshotIncludesSchedules(t *testing.T) {
	svc, _ := newSvc(t)
	a := New(svc)
	snap := a.buildSnapshot()
	if snap.Schedules == nil || snap.ScheduleHistory == nil {
		t.Fatal("schedules và scheduleHistory phải là mảng rỗng, không phải null")
	}
	a.exec(cmd("d1", "schedule.save", map[string]any{"action": "checkout", "time": "17:35", "days": []int{1, 2, 3, 4, 5}, "jitter": 0, "enabled": true}))
	snap = a.buildSnapshot()
	if len(snap.Schedules) != 1 || snap.Schedules[0].NextRun == "" || len(snap.ScheduleHistory) == 0 {
		t.Fatalf("snapshot thiếu lịch: %+v", snap)
	}
	raw, _ := json.Marshal(snap)
	if !strings.Contains(string(raw), `"schedules":[{"id":`) || !strings.Contains(string(raw), `"nextRun"`) {
		t.Fatalf("JSON không đúng hợp đồng: %s", raw)
	}
}

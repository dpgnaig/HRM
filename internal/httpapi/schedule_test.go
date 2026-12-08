package httpapi

import (
	"testing"

	"hrmgo/internal/app"
)

func scheduleBody() map[string]any {
	return map[string]any{"action": "checkin", "time": "08:25", "days": []int{1, 2, 3, 4, 5}, "jitter": 5, "enabled": true}
}

func TestSchedulesRequireAuthAndCSRF(t *testing.T) {
	e := newEnv(t, app.Options{})
	anon := e.anon(t)
	if w := anon.do("GET", "/api/schedules", nil, true); w.Code != 401 {
		t.Fatalf("chưa đăng nhập phải 401, được %d", w.Code)
	}
	owner := e.owner(t)
	if w := owner.do("POST", "/api/schedules", scheduleBody(), false); w.Code != 403 {
		t.Fatalf("thiếu CSRF phải 403, được %d", w.Code)
	}
	if w := owner.do("DELETE", "/api/schedules/abcd1234", nil, false); w.Code != 403 {
		t.Fatalf("xoá thiếu CSRF phải 403, được %d", w.Code)
	}
}

func TestSchedulesCRUD(t *testing.T) {
	e := newEnv(t, app.Options{})
	c := e.owner(t)

	list := jsonBody(t, c.do("GET", "/api/schedules", nil, false))
	if s, ok := list["schedules"].([]any); !ok || len(s) != 0 {
		t.Fatalf("danh sách đầu phải là mảng rỗng: %v", list)
	}
	if h, ok := list["history"].([]any); !ok || len(h) != 0 {
		t.Fatalf("history đầu phải là mảng rỗng: %v", list)
	}

	w := c.do("POST", "/api/schedules", scheduleBody(), true)
	if w.Code != 200 {
		t.Fatalf("tạo = %d %s", w.Code, w.Body)
	}
	sc := jsonBody(t, w)["schedule"].(map[string]any)
	id, _ := sc["id"].(string)
	if len(id) != 8 || sc["time"] != "08:25" || sc["enabled"] != true || sc["jitter"] != float64(5) {
		t.Fatalf("schedule = %v", sc)
	}
	if sc["nextRun"] == "" || sc["nextRun"] == nil {
		t.Fatalf("lịch bật phải có nextRun: %v", sc)
	}

	// Sửa: ID lấy từ đường dẫn, bỏ qua id trong body.
	body := scheduleBody()
	body["id"], body["enabled"], body["time"] = "ffffffff", false, "09:00"
	w = c.do("PUT", "/api/schedules/"+id, body, true)
	if w.Code != 200 {
		t.Fatalf("sửa = %d %s", w.Code, w.Body)
	}
	sc = jsonBody(t, w)["schedule"].(map[string]any)
	if sc["id"] != id || sc["time"] != "09:00" || sc["enabled"] != false {
		t.Fatalf("sau khi sửa: %v", sc)
	}
	if v, has := sc["nextRun"]; has && v != "" {
		t.Fatalf("lịch tắt không có nextRun: %v", sc)
	}

	list = jsonBody(t, c.do("GET", "/api/schedules", nil, false))
	if s := list["schedules"].([]any); len(s) != 1 {
		t.Fatalf("danh sách: %v", list)
	}
	if h := list["history"].([]any); len(h) < 2 {
		t.Fatalf("lịch sử phải ghi lần tạo và sửa: %v", h)
	}

	if w := c.do("DELETE", "/api/schedules/"+id, nil, true); w.Code != 200 {
		t.Fatalf("xoá = %d %s", w.Code, w.Body)
	}
	if w := c.do("DELETE", "/api/schedules/"+id, nil, true); w.Code != 400 {
		t.Fatalf("xoá lần hai phải 400, được %d", w.Code)
	}
}

func TestSchedulesRejectBadInput(t *testing.T) {
	e := newEnv(t, app.Options{})
	c := e.owner(t)
	for name, mut := range map[string]func(map[string]any){
		"hành động lạ": func(b map[string]any) { b["action"] = "refresh" },
		"giờ sai":      func(b map[string]any) { b["time"] = "7pm" },
		"không ngày":   func(b map[string]any) { b["days"] = []int{} },
		"lệch quá lớn": func(b map[string]any) { b["jitter"] = 99 },
	} {
		b := scheduleBody()
		mut(b)
		w := c.do("POST", "/api/schedules", b, true)
		if w.Code != 400 {
			t.Errorf("%s: phải 400, được %d %s", name, w.Code, w.Body)
		}
		if jsonBody(t, w)["error"] == nil {
			t.Errorf("%s: phải có thông báo lỗi", name)
		}
	}
	if w := c.do("PUT", "/api/schedules/deadbeef", scheduleBody(), true); w.Code != 400 {
		t.Errorf("sửa lịch không tồn tại phải 400, được %d", w.Code)
	}
}

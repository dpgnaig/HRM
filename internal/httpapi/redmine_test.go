package httpapi

import (
	"strings"
	"testing"
	"time"

	"hrmgo/internal/app"
	"hrmgo/internal/redmine/fakeredmine"
)

func TestRedmineRequiresLoginAndCSRF(t *testing.T) {
	e := newEnv(t, app.Options{})
	if w := e.anon(t).do("GET", "/api/redmine/projects", nil, false); w.Code != 401 {
		t.Fatalf("chưa đăng nhập phải 401, được %d", w.Code)
	}
	o := e.owner(t)
	if w := o.do("PUT", "/api/settings/redmine", map[string]any{"key": fakeredmine.GoodKey}, false); w.Code != 403 {
		t.Fatalf("thiếu header CSRF phải 403, được %d", w.Code)
	}
}

func TestRedmineNotConfigured(t *testing.T) {
	e := newEnv(t, app.Options{})
	o := e.owner(t)
	for _, p := range []string{"/api/redmine/projects", "/api/redmine/statuses", "/api/redmine/issues", "/api/redmine/activity_category",
		"/api/redmine/projects/1/activities", "/api/redmine/time_entries?from=2026-12-01&to=2026-12-07"} {
		w := o.do("GET", p, nil, false)
		if w.Code != 409 || jsonBody(t, w)["code"] != "no_redmine" {
			t.Errorf("GET %s = %d %s, muốn 409 no_redmine", p, w.Code, w.Body)
		}
	}
	w := o.do("POST", "/api/redmine/time_entries", map[string]any{"issue_id": 1, "spent_on": "2026-12-07", "hours": 1, "activity_id": 1}, true)
	if w.Code != 409 || jsonBody(t, w)["code"] != "no_redmine" {
		t.Errorf("log time khi chưa cấu hình = %d %s", w.Code, w.Body)
	}
	st := jsonBody(t, o.do("GET", "/api/state", nil, false))["redmine"].(map[string]any)
	if st["configured"] != false || st["url"] != app.DefaultRedmineURL {
		t.Errorf("state.redmine = %v", st)
	}
}

func TestSaveRedmineValidatesKey(t *testing.T) {
	e := newEnv(t, app.Options{})
	o := e.owner(t)
	if w := o.do("PUT", "/api/settings/redmine", map[string]any{"url": e.rm.URL, "key": "sai"}, true); w.Code != 400 || !strings.Contains(w.Body.String(), "từ chối API key") {
		t.Fatalf("key sai = %d %s", w.Code, w.Body)
	}
	if w := o.do("PUT", "/api/settings/redmine", map[string]any{"url": "ftp://x", "key": fakeredmine.GoodKey}, true); w.Code != 400 {
		t.Fatalf("URL sai = %d %s", w.Code, w.Body)
	}
	if w := o.do("PUT", "/api/settings/redmine", map[string]any{"url": e.rm.URL}, true); w.Code != 400 {
		t.Fatalf("thiếu key = %d %s", w.Code, w.Body)
	}
	if e.svc.RedmineConfigured() {
		t.Fatal("không cấu hình nào được lưu khi thất bại")
	}

	e.svc.ClearRedmine()
	time.Sleep(2100 * time.Millisecond) // giới hạn tốc độ kiểm tra key
	w := o.do("PUT", "/api/settings/redmine", map[string]any{"url": e.rm.URL, "key": fakeredmine.GoodKey}, true)
	if w.Code != 200 || jsonBody(t, w)["user"] != "Giang Pho" {
		t.Fatalf("key đúng = %d %s", w.Code, w.Body)
	}
	// State không được chứa API key.
	body := o.do("GET", "/api/state", nil, false).Body.String()
	if strings.Contains(body, fakeredmine.GoodKey) {
		t.Fatalf("state làm lộ API key: %s", body)
	}
	st := jsonBody(t, o.do("GET", "/api/state", nil, false))["redmine"].(map[string]any)
	if st["configured"] != true || st["user"] != "Giang Pho" || st["key_hint"] != "••••6789" || st["url"] != e.rm.URL {
		t.Fatalf("state.redmine = %v", st)
	}
	if w := o.do("DELETE", "/api/settings/redmine", nil, true); w.Code != 200 || e.svc.RedmineConfigured() {
		t.Fatalf("xoá = %d, vẫn cấu hình = %v", w.Code, e.svc.RedmineConfigured())
	}
}

func TestRedmineReadEndpoints(t *testing.T) {
	e := newEnv(t, app.Options{})
	o := e.owner(t)
	e.setRedmine(t, o)

	if ps := jsonBody(t, o.do("GET", "/api/redmine/projects", nil, false))["projects"].([]any); len(ps) != 250 {
		t.Fatalf("projects = %d, muốn 250", len(ps))
	}
	if ss := jsonBody(t, o.do("GET", "/api/redmine/statuses", nil, false))["statuses"].([]any); len(ss) != 2 {
		t.Fatalf("statuses = %v", ss)
	}
	is := jsonBody(t, o.do("GET", "/api/redmine/issues?project_id=1&status_id=*&assigned_to=me", nil, false))["issues"].([]any)
	if len(is) != 3 || is[0].(map[string]any)["subject"] != "Task 0" {
		t.Fatalf("issues = %v", is)
	}
	q := e.rm.Requests()
	last := q[len(q)-1]
	for _, want := range []string{"project_id=1", "status_id=%2A", "assigned_to_id=me"} {
		if !strings.Contains(last, want) {
			t.Errorf("request tới Redmine %q thiếu %q", last, want)
		}
	}
	acts := jsonBody(t, o.do("GET", "/api/redmine/projects/1/activities", nil, false))["activities"].([]any)
	if len(acts) != 1 || acts[0].(map[string]any)["name"] != "Development" {
		t.Fatalf("activities = %v", acts)
	}
	f := jsonBody(t, o.do("GET", "/api/redmine/activity_category", nil, false))["field"].(map[string]any)
	if f["name"] != "Activity_Category" || len(f["options"].([]any)) != 2 {
		t.Fatalf("category = %v", f)
	}
	if w := o.do("GET", "/api/redmine/time_entries?from=bad&to=2026-12-31", nil, false); w.Code != 400 {
		t.Fatalf("ngày sai phải 400, được %d", w.Code)
	}
	if es := jsonBody(t, o.do("GET", "/api/redmine/time_entries?from=2026-12-01&to=2026-12-31", nil, false))["time_entries"].([]any); len(es) != 4 {
		t.Fatalf("time_entries = %d", len(es))
	}
}

func TestRedmineLogTime(t *testing.T) {
	e := newEnv(t, app.Options{})
	o := e.owner(t)
	e.setRedmine(t, o)

	entry := map[string]any{"issue_id": 100, "spent_on": "2026-12-07", "hours": 7.5, "activity_id": 9, "activity_category": "Dev", "comments": "làm việc"}
	if w := o.do("POST", "/api/redmine/time_entries", entry, true); w.Code != 200 || jsonBody(t, w)["id"] != float64(501) {
		t.Fatalf("log time = %d %s", w.Code, w.Body)
	}
	got := e.rm.CreatedEntries()
	if len(got) != 1 || got[0]["issue_id"] != float64(100) || got[0]["hours"] != 7.5 || got[0]["comments"] != "làm việc" {
		t.Fatalf("Redmine nhận %v", got)
	}

	// Dữ liệu sai bị chặn ở server, không tới Redmine.
	for name, mutate := range map[string]func(map[string]any){
		"giờ âm":         func(m map[string]any) { m["hours"] = -1 },
		"giờ quá lớn":    func(m map[string]any) { m["hours"] = 25 },
		"ngày sai":       func(m map[string]any) { m["spent_on"] = "x" },
		"thiếu category": func(m map[string]any) { delete(m, "activity_category") },
		"thiếu activity": func(m map[string]any) { m["activity_id"] = 0 },
	} {
		bad := map[string]any{}
		for k, v := range entry {
			bad[k] = v
		}
		mutate(bad)
		if w := o.do("POST", "/api/redmine/time_entries", bad, true); w.Code != 400 {
			t.Errorf("%s: = %d %s, muốn 400", name, w.Code, w.Body)
		}
	}
	if n := len(e.rm.CreatedEntries()); n != 1 {
		t.Fatalf("Redmine nhận %d entry, muốn 1", n)
	}

	// Nhiều ngày, một ngày bị Redmine từ chối.
	e.rm.FailDate = "2026-12-09"
	var list []map[string]any
	for _, d := range []string{"2026-12-08", "2026-12-09", "2026-12-10"} {
		m := map[string]any{}
		for k, v := range entry {
			m[k] = v
		}
		m["spent_on"] = d
		list = append(list, m)
	}
	w := o.do("POST", "/api/redmine/time_entries/bulk", map[string]any{"entries": list}, true)
	if w.Code != 200 {
		t.Fatalf("bulk = %d %s", w.Code, w.Body)
	}
	res := jsonBody(t, w)["results"].([]any)
	r1 := res[1].(map[string]any)
	if len(res) != 3 || res[0].(map[string]any)["ok"] != true || r1["ok"] != false || r1["spent_on"] != "2026-12-09" || !strings.Contains(r1["error"].(string), "Spent on is invalid") {
		t.Fatalf("results = %v", res)
	}
	if w := o.do("POST", "/api/redmine/time_entries/bulk", map[string]any{"entries": []any{}}, true); w.Code != 400 {
		t.Fatalf("bulk rỗng = %d", w.Code)
	}
}

func TestRedmineEditTimeEntry(t *testing.T) {
	e := newEnv(t, app.Options{})
	o := e.owner(t)
	e.setRedmine(t, o)

	// issue_id trong body bị bỏ qua: sửa không được đổi task.
	edit := map[string]any{"issue_id": 555, "spent_on": "2026-12-08", "hours": 3.5, "activity_id": 10, "activity_category": "Test", "comments": "sửa"}
	if w := o.do("PUT", "/api/redmine/time_entries/42", edit, true); w.Code != 200 {
		t.Fatalf("sửa = %d %s", w.Code, w.Body)
	}
	got := e.rm.UpdatedEntries()
	if len(got) != 1 || got[0].ID != 42 {
		t.Fatalf("Redmine nhận %v", got)
	}
	te := got[0].Entry
	if te["hours"] != 3.5 || te["spent_on"] != "2026-12-08" || te["activity_id"] != float64(10) || te["comments"] != "sửa" {
		t.Fatalf("time_entry = %v", te)
	}
	for _, k := range []string{"issue_id", "project_id"} {
		if _, ok := te[k]; ok {
			t.Errorf("sửa không được gửi %s: %v", k, te)
		}
	}
	if cf, _ := te["custom_fields"].([]any); len(cf) != 1 || cf[0].(map[string]any)["id"] != float64(33) || cf[0].(map[string]any)["value"] != "Test" {
		t.Fatalf("custom_fields = %v", te["custom_fields"])
	}

	// Dữ liệu sai hoặc id sai bị chặn ở server.
	bad := map[string]any{}
	for k, v := range edit {
		bad[k] = v
	}
	bad["hours"] = 0
	if w := o.do("PUT", "/api/redmine/time_entries/42", bad, true); w.Code != 400 {
		t.Errorf("giờ 0 = %d %s, muốn 400", w.Code, w.Body)
	}
	for _, id := range []string{"0", "-1", "abc"} {
		if w := o.do("PUT", "/api/redmine/time_entries/"+id, edit, true); w.Code != 400 {
			t.Errorf("id %s = %d, muốn 400", id, w.Code)
		}
	}
	if n := len(e.rm.UpdatedEntries()); n != 1 {
		t.Fatalf("Redmine nhận %d lần sửa, muốn 1", n)
	}

	// Lỗi của Redmine.
	if w := o.do("PUT", "/api/redmine/time_entries/999", edit, true); w.Code != 400 || !strings.Contains(w.Body.String(), "không tìm thấy") {
		t.Errorf("entry không có = %d %s", w.Code, w.Body)
	}
	if w := o.do("PUT", "/api/redmine/time_entries/998", edit, true); w.Code != 400 || !strings.Contains(w.Body.String(), "không cho sửa") {
		t.Errorf("entry bị khoá = %d %s", w.Code, w.Body)
	}
	e.rm.FailDate = "2026-12-08"
	if w := o.do("PUT", "/api/redmine/time_entries/42", edit, true); w.Code != 502 || !strings.Contains(w.Body.String(), "Spent on is invalid") {
		t.Errorf("Redmine từ chối = %d %s", w.Code, w.Body)
	}

	// Xoá.
	if w := o.do("DELETE", "/api/redmine/time_entries/42", nil, false); w.Code != 403 {
		t.Errorf("xoá thiếu header CSRF = %d, muốn 403", w.Code)
	}
	if w := o.do("DELETE", "/api/redmine/time_entries/42", nil, true); w.Code != 200 {
		t.Fatalf("xoá = %d %s", w.Code, w.Body)
	}
	if d := e.rm.DeletedEntries(); len(d) != 1 || d[0] != 42 {
		t.Fatalf("Redmine xoá %v", d)
	}
	if w := o.do("DELETE", "/api/redmine/time_entries/999", nil, true); w.Code != 400 {
		t.Errorf("xoá entry không có = %d %s", w.Code, w.Body)
	}
	if w := o.do("DELETE", "/api/redmine/time_entries/abc", nil, true); w.Code != 400 {
		t.Errorf("xoá id sai = %d", w.Code)
	}
}

func TestRedmineKeyRevoked(t *testing.T) {
	e := newEnv(t, app.Options{})
	o := e.owner(t)
	e.setRedmine(t, o)
	e.rm.Revoke()
	w := o.do("GET", "/api/redmine/projects", nil, false)
	if w.Code != 409 || jsonBody(t, w)["code"] != "redmine_auth" {
		t.Fatalf("key bị thu hồi = %d %s, muốn 409 redmine_auth", w.Code, w.Body)
	}
}

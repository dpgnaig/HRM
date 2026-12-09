// Package fakeredmine là máy chủ Redmine giả cho test. Chỉ được import từ file _test.go.
package fakeredmine

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
)

// GoodKey là API key duy nhất được chấp nhận (trừ khi gọi Revoke).
const GoodKey = "good-key-0123456789"

// Server ghi lại các request để test kiểm tra.
type Server struct {
	*httptest.Server

	mu       sync.Mutex
	revoked  bool
	Created  []map[string]any // time_entry của các lần POST thành công
	Queries  []string         // "METHOD path?query" của mọi request
	FailDate string           // POST hoặc PUT có spent_on này sẽ bị từ chối (422)
	Updated  []Update         // các lần PUT thành công
	Deleted  []int            // id của các lần DELETE thành công
	// Projects và Issues là số phần tử trả về, để thử phân trang.
	Projects, Issues int
	// AllowCustomFields: true thì /custom_fields.json trả danh sách, ngược lại 403 như tài khoản thường.
	AllowCustomFields bool
}

// New tạo máy chủ giả. 250 project để buộc phải đọc 3 trang.
func New(t testing.TB) *Server {
	f := &Server{Projects: 250, Issues: 3}
	f.Server = httptest.NewServer(http.HandlerFunc(f.serve))
	t.Cleanup(f.Close)
	return f
}

// Revoke làm mọi request sau đó bị 401, như khi key bị thu hồi.
func (f *Server) Revoke() {
	f.mu.Lock()
	f.revoked = true
	f.mu.Unlock()
}

// Requests trả về bản sao danh sách request đã nhận.
func (f *Server) Requests() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.Queries...)
}

// CreatedEntries trả về bản sao các time entry đã tạo.
func (f *Server) CreatedEntries() []map[string]any {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]map[string]any(nil), f.Created...)
}

// Update là một lần sửa time entry.
type Update struct {
	ID    int
	Entry map[string]any // time_entry trong body PUT
}

// Id time entry đặc biệt khi PUT hoặc DELETE: MissingEntry trả 404, LockedEntry trả 403.
const (
	MissingEntry = 999
	LockedEntry  = 998
)

// UpdatedEntries trả về bản sao các lần sửa time entry.
func (f *Server) UpdatedEntries() []Update {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]Update(nil), f.Updated...)
}

// DeletedEntries trả về bản sao id các time entry đã xoá.
func (f *Server) DeletedEntries() []int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]int(nil), f.Deleted...)
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

func page(r *http.Request, total int, item func(i int) any) (items []any, count int) {
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))
	if limit <= 0 {
		limit = 25
	}
	for i := offset; i < total && i < offset+limit; i++ {
		items = append(items, item(i))
	}
	return items, total
}

func (f *Server) serve(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	f.Queries = append(f.Queries, r.Method+" "+r.URL.RequestURI())
	revoked := f.revoked
	f.mu.Unlock()

	if revoked || r.Header.Get("X-Redmine-API-Key") != GoodKey {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}
	p := r.URL.Path
	switch {
	case p == "/users/current.json":
		writeJSON(w, 200, map[string]any{"user": map[string]any{"id": 7, "login": "gpd", "firstname": "Giang", "lastname": "Pho"}})
	case p == "/projects.json":
		items, n := page(r, f.Projects, func(i int) any {
			return map[string]any{"id": i + 1, "name": fmt.Sprintf("Project %d", i+1), "identifier": fmt.Sprintf("p%d", i+1)}
		})
		writeJSON(w, 200, map[string]any{"projects": items, "total_count": n})
	case p == "/issue_statuses.json":
		writeJSON(w, 200, map[string]any{"issue_statuses": []any{
			map[string]any{"id": 1, "name": "New", "is_closed": false},
			map[string]any{"id": 5, "name": "Closed", "is_closed": true},
		}})
	case p == "/issues.json":
		items, n := page(r, f.Issues, func(i int) any {
			return map[string]any{
				"id": 100 + i, "subject": fmt.Sprintf("Task %d", i), "project": map[string]any{"id": 1, "name": "Project 1"},
				"tracker": map[string]any{"id": 1, "name": "Bug"}, "status": map[string]any{"id": 1, "name": "New"},
				"priority": map[string]any{"id": 2, "name": "Normal"}, "done_ratio": 0, "updated_on": "2026-12-01T00:00:00Z",
				"estimated_hours": 8.0, "spent_hours": 2.5,
			}
		})
		writeJSON(w, 200, map[string]any{"issues": items, "total_count": n})
	case strings.HasPrefix(p, "/projects/") && strings.HasSuffix(p, ".json"):
		id := strings.TrimSuffix(strings.TrimPrefix(p, "/projects/"), ".json")
		proj := map[string]any{"id": id}
		if id == "1" { // project 1 có danh sách activity riêng, các project khác dùng danh sách chung
			proj["time_entry_activities"] = []any{map[string]any{"id": 9, "name": "Development", "is_default": true, "active": true}}
		}
		writeJSON(w, 200, map[string]any{"project": proj})
	case p == "/enumerations/time_entry_activities.json":
		writeJSON(w, 200, map[string]any{"time_entry_activities": []any{
			map[string]any{"id": 8, "name": "Design", "is_default": true, "active": true},
			map[string]any{"id": 10, "name": "Testing", "active": true},
		}})
	case p == "/custom_fields.json":
		if !f.AllowCustomFields {
			writeJSON(w, 403, map[string]any{"errors": []string{"Forbidden"}})
			return
		}
		writeJSON(w, 200, map[string]any{"custom_fields": []any{map[string]any{
			"id": 33, "name": "Activity_Category", "customized_type": "time_entry",
			"possible_values": []any{map[string]any{"value": "Zeta"}, map[string]any{"value": "Alpha"}},
		}}})
	case p == "/time_entries.json" && r.Method == http.MethodGet:
		vals := []string{"Test", "Dev", "Test", ""}
		items, n := page(r, len(vals), func(i int) any {
			return map[string]any{
				"id": i + 1, "hours": 4, "spent_on": "2026-12-01", "project": map[string]any{"id": 1, "name": "Project 1"},
				"activity":      map[string]any{"id": 9, "name": "Development"},
				"custom_fields": []any{map[string]any{"id": 33, "name": "Activity_Category", "value": vals[i]}},
			}
		})
		writeJSON(w, 200, map[string]any{"time_entries": items, "total_count": n})
	case p == "/time_entries.json" && r.Method == http.MethodPost:
		var body struct {
			TimeEntry map[string]any `json:"time_entry"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, 400, map[string]any{"errors": []string{"bad json"}})
			return
		}
		if f.FailDate != "" && body.TimeEntry["spent_on"] == f.FailDate {
			writeJSON(w, 422, map[string]any{"errors": []string{"Spent on is invalid", "Hours is too high"}})
			return
		}
		f.mu.Lock()
		f.Created = append(f.Created, body.TimeEntry)
		id := 500 + len(f.Created)
		f.mu.Unlock()
		writeJSON(w, 201, map[string]any{"time_entry": map[string]any{"id": id}})
	case strings.HasPrefix(p, "/time_entries/") && strings.HasSuffix(p, ".json") && (r.Method == http.MethodPut || r.Method == http.MethodDelete):
		id, err := strconv.Atoi(strings.TrimSuffix(strings.TrimPrefix(p, "/time_entries/"), ".json"))
		switch {
		case err != nil || id == MissingEntry:
			writeJSON(w, 404, map[string]any{"errors": []string{"not found"}})
			return
		case id == LockedEntry:
			writeJSON(w, 403, map[string]any{"errors": []string{"Forbidden"}})
			return
		}
		if r.Method == http.MethodDelete {
			f.mu.Lock()
			f.Deleted = append(f.Deleted, id)
			f.mu.Unlock()
			w.WriteHeader(http.StatusNoContent)
			return
		}
		var body struct {
			TimeEntry map[string]any `json:"time_entry"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, 400, map[string]any{"errors": []string{"bad json"}})
			return
		}
		if f.FailDate != "" && body.TimeEntry["spent_on"] == f.FailDate {
			writeJSON(w, 422, map[string]any{"errors": []string{"Spent on is invalid"}})
			return
		}
		f.mu.Lock()
		f.Updated = append(f.Updated, Update{ID: id, Entry: body.TimeEntry})
		f.mu.Unlock()
		w.WriteHeader(http.StatusNoContent)
	case p == "/redirect/users/current.json":
		http.Redirect(w, r, "https://evil.example/users/current.json", http.StatusFound)
	default:
		writeJSON(w, 404, map[string]any{"errors": []string{"not found"}})
	}
}

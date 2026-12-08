package telegram

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

// fakeAPI là Bot API giả: ghi lại các lệnh gọi và trả về dữ liệu cấu hình sẵn.
type fakeAPI struct {
	mu      sync.Mutex
	calls   []string // "method"
	bodies  []map[string]any
	updates []Update
}

func (f *fakeAPI) server(t *testing.T, token string) *httptest.Server {
	t.Helper()
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/bot"+token+"/") {
			w.WriteHeader(401)
			json.NewEncoder(w).Encode(map[string]any{"ok": false, "description": "Unauthorized"})
			return
		}
		method := strings.TrimPrefix(r.URL.Path, "/bot"+token+"/")
		var body map[string]any
		json.NewDecoder(r.Body).Decode(&body)
		f.mu.Lock()
		f.calls = append(f.calls, method)
		f.bodies = append(f.bodies, body)
		f.mu.Unlock()
		switch method {
		case "getMe":
			json.NewEncoder(w).Encode(map[string]any{"ok": true, "result": map[string]any{"username": "hrm_bot"}})
		case "getUpdates":
			json.NewEncoder(w).Encode(map[string]any{"ok": true, "result": f.updates})
		default:
			json.NewEncoder(w).Encode(map[string]any{"ok": true, "result": true})
		}
	}))
	t.Cleanup(ts.Close)
	return ts
}

func TestSendDeleteGetMeAndErrors(t *testing.T) {
	f := &fakeAPI{}
	ts := f.server(t, "123:abc")
	c := &Client{Token: "123:abc", ChatID: "42", API: ts.URL}

	if name, err := c.GetMe(); err != nil || name != "hrm_bot" {
		t.Fatalf("GetMe = %q, %v", name, err)
	}
	if err := c.Send("xin chào"); err != nil {
		t.Fatal(err)
	}
	if err := c.DeleteMessage(7); err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(f.calls, ","); got != "getMe,sendMessage,deleteMessage" {
		t.Fatalf("calls = %s", got)
	}
	if f.bodies[1]["chat_id"] != "42" || f.bodies[1]["text"] != "xin chào" {
		t.Fatalf("sendMessage body = %v", f.bodies[1])
	}

	// Token sai: lỗi trả về không được chứa token.
	bad := &Client{Token: "999:secret-token", ChatID: "42", API: ts.URL}
	_, err := bad.GetMe()
	if err == nil || strings.Contains(err.Error(), "secret-token") {
		t.Fatalf("lỗi phải có và không chứa token: %v", err)
	}
	// Lỗi mạng cũng không được lộ token qua URL.
	ts.Close()
	err = c.Send("x")
	if err == nil || strings.Contains(err.Error(), "123:abc") {
		t.Fatalf("lỗi mạng lộ token: %v", err)
	}
}

func TestRecentChatsDedup(t *testing.T) {
	f := &fakeAPI{}
	var u1, u2, u3 Update
	u1.Message.Chat = Chat{ID: 5, Type: "private", FirstName: "An", Username: "an"}
	u2.Message.Chat = Chat{ID: 5, Type: "private", FirstName: "An", Username: "an"}
	u3.Message.Chat = Chat{ID: -100, Type: "group", Title: "Nhóm"}
	f.updates = []Update{u1, u2, u3}
	ts := f.server(t, "1:a")
	chats, err := (&Client{Token: "1:a", API: ts.URL}).RecentChats(context.Background(), 0)
	if err != nil || len(chats) != 2 {
		t.Fatalf("chats = %+v, %v", chats, err)
	}
	if chats[0].Name() != "An @an" || chats[1].Name() != "Nhóm" {
		t.Fatalf("tên chat sai: %q %q", chats[0].Name(), chats[1].Name())
	}
}

func TestClip(t *testing.T) {
	short := "ngắn"
	if Clip(short) != short {
		t.Fatal("tin ngắn phải giữ nguyên")
	}
	long := strings.Repeat("á", MaxMessage+50)
	if got := []rune(Clip(long)); len(got) > MaxMessage+20 {
		t.Fatalf("Clip chưa cắt: %d ký tự", len(got))
	}
}

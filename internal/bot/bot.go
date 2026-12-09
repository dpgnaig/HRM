// Package bot chạy bot Telegram của chủ tài khoản: nhận lệnh bằng long polling và chuyển cho app.Service.
// Bot chỉ phục vụ đúng một chat (chat ID đã cấu hình). Token và chat ID đổi lúc đang chạy thì nạp lại.
package bot

import (
	"context"
	"errors"
	"fmt"
	"log"
	"sort"
	"strings"
	"sync"
	"time"

	"hrmgo/internal/app"
	"hrmgo/internal/telegram"
)

// Manager quản lý vòng nhận lệnh của bot theo cấu hình hiện tại.
type Manager struct {
	svc *app.Service
	api string // địa chỉ Bot API, rỗng là mặc định (chỉ đổi khi test)

	mu     sync.Mutex
	cancel context.CancelFunc
	done   chan struct{}
	// Login tạo link đăng nhập trang điều khiển từ xa cho lệnh /login. Đặt trước khi gọi Reload.
	Login func(context.Context) (string, error)
	// Revoke đăng xuất mọi thiết bị khỏi trang điều khiển từ xa cho lệnh /logout_all. Đặt trước khi gọi Reload.
	Revoke func(context.Context) error

	token string                  // token của vòng đang chạy
	seen  map[int64]telegram.Chat // các chat đã nhắn cho bot, để gợi ý chat ID
}

// NewManager tạo Manager. Gọi Reload để bắt đầu.
func NewManager(svc *app.Service) *Manager {
	return &Manager{svc: svc, seen: map[int64]telegram.Chat{}}
}

// Reload dừng vòng nhận lệnh cũ rồi chạy lại nếu đã có đủ token và chat ID.
func (m *Manager) Reload() {
	m.Stop()
	token, ok := m.svc.BotToken()
	chat := m.svc.ChatID()
	if !ok || chat == 0 {
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	m.mu.Lock()
	m.cancel, m.done, m.token = cancel, done, token
	m.mu.Unlock()
	go func() {
		defer close(done)
		m.run(ctx, &telegram.Client{Token: token, API: m.api}, chat)
	}()
}

// Stop dừng vòng nhận lệnh (nếu đang chạy) và chờ nó thoát.
func (m *Manager) Stop() {
	m.mu.Lock()
	cancel, done := m.cancel, m.done
	m.cancel, m.done, m.token = nil, nil, ""
	m.mu.Unlock()
	if cancel != nil {
		cancel()
		<-done
	}
}

// Running cho biết bot có đang nhận lệnh không.
func (m *Manager) Running() bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.cancel != nil
}

// Notify gửi tin cho chat đã cấu hình. Thoả app.Notifier.
func (m *Manager) Notify(text string) error {
	token, ok := m.svc.BotToken()
	chat := m.svc.ChatID()
	if !ok || chat == 0 {
		return errors.New("chưa cấu hình bot Telegram")
	}
	return (&telegram.Client{Token: token, ChatID: fmt.Sprint(chat), API: m.api}).Send(text)
}

// NotifyImage gửi ảnh kèm chú thích tới chat đã cấu hình. Thoả app.ImageNotifier.
func (m *Manager) NotifyImage(png []byte, caption string) error {
	token, ok := m.svc.BotToken()
	chat := m.svc.ChatID()
	if !ok || chat == 0 {
		return errors.New("chưa cấu hình bot Telegram")
	}
	return (&telegram.Client{Token: token, ChatID: fmt.Sprint(chat), API: m.api}).SendPhoto(png, caption)
}

// Detect liệt kê các chat đã nhắn cho bot để người dùng chọn chat ID. token rỗng là dùng token đã lưu.
// Chưa thấy chat nào thì chờ tin mới tối đa wait, nên người dùng có thể bấm tìm rồi mới nhắn cho bot.
func (m *Manager) Detect(ctx context.Context, token string, wait time.Duration) ([]telegram.Chat, error) {
	if token == "" {
		var ok bool
		if token, ok = m.svc.BotToken(); !ok {
			return nil, errors.New("chưa có token bot")
		}
	}
	m.mu.Lock()
	running := m.cancel != nil && m.token == token
	m.mu.Unlock()
	if running {
		// Vòng nhận lệnh đang lấy hết tin mới, nên chỉ có thể trả về các chat nó đã thấy.
		deadline := time.Now().Add(wait)
		for {
			if chats := m.seenChats(); len(chats) > 0 || !time.Now().Before(deadline) {
				return chats, nil
			}
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(300 * time.Millisecond):
			}
		}
	}
	return (&telegram.Client{Token: token, API: m.api}).RecentChats(ctx, wait)
}

func (m *Manager) seenChats() []telegram.Chat {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]telegram.Chat, 0, len(m.seen))
	for _, c := range m.seen {
		out = append(out, c)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	return out
}
func (m *Manager) run(ctx context.Context, c *telegram.Client, chat int64) {
	// Bỏ qua tin nhắn cũ tồn đọng trước khi bot chạy.
	var offset int64
	if old, err := c.Updates(ctx, -1, 0); err == nil && len(old) > 0 {
		offset = old[len(old)-1].ID + 1
	}
	log.Printf("bot Telegram sẵn sàng nhận lệnh từ chat %d", chat)
	for {
		ups, err := c.Updates(ctx, offset, 30)
		if ctx.Err() != nil {
			log.Printf("bot Telegram dừng")
			return
		}
		if err != nil {
			log.Printf("lấy tin từ Telegram lỗi, thử lại sau 5s: %v", err)
			select {
			case <-time.After(5 * time.Second):
			case <-ctx.Done():
				return
			}
			continue
		}
		for _, u := range ups {
			offset = u.ID + 1
			m.mu.Lock()
			m.seen[u.Message.Chat.ID] = u.Message.Chat
			m.mu.Unlock()
			// Mỗi tin chạy riêng để lệnh chậm không chặn lệnh khác; app.Service tự tuần tự hoá thao tác lên HRM.
			go m.handle(c, chat, u)
		}
	}
}

func (m *Manager) handle(c *telegram.Client, chat int64, u telegram.Update) {
	msg := u.Message
	f := strings.Fields(msg.Text)
	if len(f) == 0 || !strings.HasPrefix(f[0], "/") {
		return
	}
	cmd, _, _ := strings.Cut(strings.ToLower(f[0]), "@")
	// Chỉ phục vụ chat đã cấu hình. Không ghi nội dung lệnh vào log vì /cookie chứa cookie.
	if msg.Chat.ID != chat {
		log.Printf("bỏ qua %s từ chat lạ %d", cmd, msg.Chat.ID)
		return
	}
	log.Printf("nhận %s", cmd)
	reply := &telegram.Client{Token: c.Token, ChatID: fmt.Sprint(chat), API: c.API}
	h := &handler{svc: m.svc, c: reply, login: m.Login, revoke: m.Revoke}
	h.dispatch(cmd, strings.TrimSpace(strings.TrimPrefix(msg.Text, f[0])), msg.MessageID)
}

// Package telegram là client tối giản cho Telegram Bot API (gửi tin, xoá tin, long polling).
package telegram

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"mime/multipart"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

const defaultAPI = "https://api.telegram.org"

// MaxMessage là độ dài tin nhắn an toàn (giới hạn của Telegram là 4096 ký tự).
const MaxMessage = 3900

// Client gọi Bot API bằng một token. ChatID là chat nhận tin của Send và DeleteMessage.
type Client struct {
	Token  string
	ChatID string
	// API là địa chỉ Bot API, mặc định https://api.telegram.org. Chỉ đổi khi test.
	API string
}

func (c *Client) base() string {
	api := c.API
	if api == "" {
		api = defaultAPI
	}
	return api + "/bot" + c.Token + "/"
}

// Clip cắt tin quá dài để không vượt giới hạn của Telegram.
func Clip(s string) string {
	r := []rune(s)
	if len(r) <= MaxMessage {
		return s
	}
	return string(r[:MaxMessage]) + "\n…(đã cắt bớt)"
}

// scrub bỏ URL khỏi lỗi mạng vì URL chứa token bot.
func scrub(err error) error {
	var ue *url.Error
	if errors.As(err, &ue) {
		err = ue.Err
	}
	return fmt.Errorf("telegram: %v", err)
}

// call gọi một method Bot API và giải mã trường "result" vào out (nếu out khác nil).
func (c *Client) call(ctx context.Context, method string, payload any, timeout time.Duration, out any) error {
	body, _ := json.Marshal(payload)
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "POST", c.base()+method, bytes.NewReader(body))
	if err != nil {
		return errors.New("telegram: tạo request thất bại")
	}
	req.Header.Set("Content-Type", "application/json")
	return c.do(req, out)
}

// do gửi request và giải mã phản hồi Bot API.
func (c *Client) do(req *http.Request, out any) error {
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return scrub(err)
	}
	defer resp.Body.Close()
	var r struct {
		OK          bool            `json:"ok"`
		Description string          `json:"description"`
		Result      json.RawMessage `json:"result"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&r); err != nil {
		return fmt.Errorf("telegram: %s", resp.Status)
	}
	if !r.OK {
		return fmt.Errorf("telegram: %s %s", resp.Status, r.Description)
	}
	if out != nil {
		return json.Unmarshal(r.Result, out)
	}
	return nil
}

// Send gửi tin nhắn văn bản thuần tới ChatID. Lỗi trả về không chứa token.
func (c *Client) Send(text string) error {
	return c.call(context.Background(), "sendMessage", map[string]string{"chat_id": c.ChatID, "text": Clip(text)}, 15*time.Second, nil)
}

// DeleteMessage xoá một tin nhắn trong ChatID (dùng để xoá tin chứa cookie).
func (c *Client) DeleteMessage(msgID int64) error {
	return c.call(context.Background(), "deleteMessage", map[string]any{"chat_id": c.ChatID, "message_id": msgID}, 15*time.Second, nil)
}

// GetMe kiểm tra token và trả về username của bot.
func (c *Client) GetMe() (string, error) {
	var me struct {
		Username string `json:"username"`
	}
	if err := c.call(context.Background(), "getMe", struct{}{}, 15*time.Second, &me); err != nil {
		return "", err
	}
	return me.Username, nil
}

// Update là một tin nhắn nhận được từ long polling.
type Update struct {
	ID      int64 `json:"update_id"`
	Message struct {
		MessageID int64  `json:"message_id"`
		Text      string `json:"text"`
		From      struct {
			ID int64 `json:"id"`
		} `json:"from"`
		Chat Chat `json:"chat"`
	} `json:"message"`
}

// Chat là một cuộc trò chuyện với bot.
type Chat struct {
	ID        int64  `json:"id"`
	Type      string `json:"type"`
	Title     string `json:"title"`
	Username  string `json:"username"`
	FirstName string `json:"first_name"`
}

// Name là tên dễ đọc của chat.
func (c Chat) Name() string {
	if c.Title != "" {
		return c.Title
	}
	n := c.FirstName
	if c.Username != "" {
		n = strings.TrimSpace(n + " @" + c.Username)
	}
	if n == "" {
		return strconv.FormatInt(c.ID, 10)
	}
	return n
}

// Updates lấy tin mới bằng long polling. ctx bị huỷ thì trả về ngay.
func (c *Client) Updates(ctx context.Context, offset int64, timeoutSec int) ([]Update, error) {
	var out []Update
	err := c.call(ctx, "getUpdates", map[string]any{"offset": offset, "timeout": timeoutSec},
		time.Duration(timeoutSec+15)*time.Second, &out)
	return out, err
}

// RecentChats liệt kê các chat đã nhắn tin cho bot (getUpdates không xác nhận tin, nên gọi lại nhiều lần vẫn thấy).
// Telegram chỉ giữ tin chưa được xác nhận trong 24 giờ; tin đã bị một tiến trình bot khác xác nhận thì không còn.
// Vì vậy nếu chưa thấy chat nào và wait > 0, hàm chờ tin mới tới (long polling) tối đa wait.
// Không dùng được khi có tiến trình khác đang long polling cùng token.
func (c *Client) RecentChats(ctx context.Context, wait time.Duration) ([]Chat, error) {
	deadline := time.Now().Add(wait)
	timeout := 0
	for {
		ups, err := c.Updates(ctx, 0, timeout)
		if err != nil {
			if strings.Contains(strings.ToLower(err.Error()), "webhook") {
				return nil, errors.New("bot này đang đặt webhook nên không đọc tin bằng long polling được. Hãy gỡ webhook (deleteWebhook) hoặc dùng bot khác")
			}
			return nil, err
		}
		seen := map[int64]bool{}
		var out []Chat
		for _, u := range ups {
			ch := u.Message.Chat
			if ch.ID == 0 || seen[ch.ID] {
				continue
			}
			seen[ch.ID] = true
			out = append(out, ch)
		}
		remaining := time.Until(deadline)
		if len(out) > 0 || remaining <= 0 || ctx.Err() != nil {
			return out, nil
		}
		timeout = int(min(remaining, 25*time.Second).Seconds()) + 1
	}
}

// MaxCaption là độ dài tối đa của chú thích ảnh (Telegram cho 1024 ký tự).
const MaxCaption = 1000

// SendPhoto gửi ảnh PNG kèm chú thích (cắt nếu quá dài) tới ChatID.
func (c *Client) SendPhoto(png []byte, caption string) error {
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	_ = mw.WriteField("chat_id", c.ChatID)
	if r := []rune(caption); len(r) > MaxCaption {
		caption = string(r[:MaxCaption]) + "…"
	}
	if caption != "" {
		_ = mw.WriteField("caption", caption)
	}
	fw, err := mw.CreateFormFile("photo", "report.png")
	if err != nil {
		return err
	}
	if _, err := fw.Write(png); err != nil {
		return err
	}
	if err := mw.Close(); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "POST", c.base()+"sendPhoto", &buf)
	if err != nil {
		return errors.New("telegram: tạo request thất bại")
	}
	req.Header.Set("Content-Type", mw.FormDataContentType())
	return c.do(req, nil)
}

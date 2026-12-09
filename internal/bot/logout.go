package bot

import (
	"context"
	"log"
	"time"

	"hrmgo/internal/app"
)

// logoutAll đăng xuất mọi thiết bị khỏi trang điều khiển từ xa, dùng khi mất điện thoại hoặc nghi lộ link đăng nhập.
func (h *handler) logoutAll(cmd string) {
	if h.revoke == nil {
		h.say("Chưa bật điều khiển từ xa. Vào Cài đặt > Điều khiển từ xa trên web để cấu hình.")
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	if err := h.revoke(ctx); err != nil {
		if msg, ok := app.IsUserError(err); ok {
			h.say("❌ " + capitalize(msg))
			return
		}
		log.Printf("lệnh %s lỗi: %v", cmd, err)
		h.say("❌ Không đăng xuất được: " + err.Error())
		return
	}
	h.say("🔒 Đã đăng xuất mọi thiết bị khỏi trang điều khiển từ xa, kể cả phiên đang chờ gia hạn bằng mật khẩu.\nMuốn vào lại, gửi /login để lấy link mới.")
}

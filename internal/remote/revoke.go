package remote

import (
	"context"

	"hrmgo/internal/app"
)

// RevokeSessions đăng xuất mọi thiết bị khỏi trang từ xa: trang từ chối mọi phiên cấp trước lúc này,
// kể cả phiên đã quá 30 ngày đang chờ gia hạn bằng mật khẩu, nên muốn vào lại phải lấy link /login mới.
// Không đòi điều khiển từ xa đang bật: tắt đi sau khi nghi lộ phiên thì vẫn phải thu hồi được.
func (a *Agent) RevokeSessions(ctx context.Context) error {
	cfg := a.svc.RemoteConfig()
	if cfg.URL == "" || cfg.Secret == "" {
		return app.Errorf("chưa cấu hình điều khiển từ xa trong Cài đặt")
	}
	var out struct {
		OK bool `json:"ok"`
	}
	if err := a.post(ctx, cfg, "/api/agent/revoke", struct{}{}, &out); err != nil {
		return err
	}
	a.svc.Audit("logout", "đăng xuất mọi thiết bị khỏi trang điều khiển từ xa")
	return nil
}

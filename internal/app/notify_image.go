package app

import (
	"fmt"
	"log"
	"time"

	"hrmgo/internal/report"
)

// ImageNotifier là Notifier gửi được ảnh (bot Telegram). Không bắt buộc: nếu Notifier không hỗ trợ
// thì thông báo rơi về dạng chữ.
type ImageNotifier interface {
	NotifyImage(png []byte, caption string) error
}

// NotifyReport gửi ảnh kèm chú thích tới nơi nhận thông báo. Không gửi được ảnh thì gửi chú thích dạng chữ.
func (s *Service) NotifyReport(png []byte, caption string) {
	s.mu.Lock()
	n := s.notifier
	s.mu.Unlock()
	if n == nil {
		return
	}
	if in, ok := n.(ImageNotifier); ok && len(png) > 0 {
		err := in.NotifyImage(png, caption)
		if err == nil {
			return
		}
		log.Printf("gửi ảnh thông báo lỗi, gửi chữ thay thế: %v", err)
	}
	s.Notify(caption)
}

// notifyExpired báo session hết hạn bằng ảnh.
func (s *Service) notifyExpired(alive time.Duration) {
	now := time.Now()
	caption := fmt.Sprintf("🔴 HRM: SESSION HẾT HẠN\nLúc: %s\nĐã sống: %s kể từ khi bắt đầu giữ.\nCách xử lý: %s.",
		now.Format("15:04:05 02/01/2006"), alive, RenewHint)
	png, err := report.Alert(report.AlertData{
		Tone:   "error",
		Title:  "Session HRM đã hết hạn",
		Detail: fmt.Sprintf("HRM từ chối cookie hiện tại nên không thể chấm công hay lấy nhật ký. Session đã sống được %s kể từ khi bắt đầu giữ.", report.FmtDur(alive)),
		Steps:  []string{"Đăng nhập lại HRM bằng Google trên trình duyệt", RenewHint},
		Now:    now,
	})
	if err != nil {
		log.Printf("vẽ ảnh session hết hạn lỗi: %v", err)
		png = nil
	}
	s.NotifyReport(png, caption)
}

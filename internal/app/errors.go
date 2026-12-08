package app

import (
	"errors"
	"fmt"

	"hrmgo/internal/hrm"
)

// UserError là lỗi có nội dung dành cho người dùng (hiển thị nguyên văn trên web và Telegram).
type UserError struct{ Msg string }

func (e UserError) Error() string { return e.Msg }

// Errorf tạo UserError.
func Errorf(format string, a ...any) error { return UserError{fmt.Sprintf(format, a...)} }

// IsUserError báo err có phải UserError không và trả về nội dung.
func IsUserError(err error) (string, bool) {
	var ue UserError
	if errors.As(err, &ue) {
		return ue.Msg, true
	}
	return "", false
}

// ErrNoSession: chưa có cookie HRM đang chạy.
var ErrNoSession = errors.New("chưa có cookie HRM đang chạy")

// ErrBadLogin được trả về khi mật khẩu sai (không tiết lộ chi tiết).
var ErrBadLogin = errors.New("mật khẩu không đúng")

// RenewHint hướng dẫn cách cập nhật cookie khi session hết hạn.
const RenewHint = "đổi cookie trên trang web hoặc gửi /cookie <cookie mới> cho bot"

// FriendlyError đổi lỗi thành thông báo ngắn gọn cho người dùng (web, bot, trang từ xa, lịch tự động).
func FriendlyError(err error) string {
	switch {
	case errors.Is(err, ErrNoSession):
		return "Chưa có cookie HRM trên máy chạy hrmgo"
	case errors.Is(err, hrm.ErrSession):
		return "Session HRM đã hết hạn, cần " + RenewHint
	}
	if msg, ok := IsUserError(err); ok {
		return msg
	}
	return err.Error()
}

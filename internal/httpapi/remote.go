package httpapi

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"hrmgo/internal/app"
	"hrmgo/internal/remote"
)

// RemoteAgent là phần của agent điều khiển từ xa mà API cần.
type RemoteAgent interface {
	Status() remote.Status
	Test(ctx context.Context) error
}

// RemoteLinker tạo link đăng nhập dùng một lần cho trang từ xa. Agent thật có; fake trong test có thể không.
type RemoteLinker interface {
	LoginLink(ctx context.Context) (string, error)
}

// RemoteRevoker đăng xuất mọi thiết bị khỏi trang từ xa. Agent thật có; fake trong test có thể không.
type RemoteRevoker interface {
	RevokeSessions(ctx context.Context) error
}

// remoteLinkTTL là hạn dùng (giây) của link đăng nhập, khớp với /api/agent/login trên trang từ xa.
const remoteLinkTTL = 180

// remoteJSON là cấu hình và tình trạng kết nối điều khiển từ xa. Không chứa mã bí mật.
func (s *Server) remoteJSON() gin.H {
	st := s.svc.RemoteState()
	out := gin.H{
		"url": st.URL, "enabled": st.Enabled, "has_secret": st.HasSecret, "secret_hint": st.SecretHint,
		"connected": false, "active": false, "last_sync": nil, "last_snapshot": nil, "last_error": "",
	}
	if s.Remote != nil {
		a := s.Remote.Status()
		out["connected"], out["active"] = a.Connected, a.Active
		out["last_sync"], out["last_snapshot"], out["last_error"] = a.LastSync, a.LastSnapshot, a.LastError
	}
	return out
}

func (s *Server) saveRemote(c *gin.Context) {
	var in struct {
		URL     string `json:"url"`
		Secret  string `json:"secret"`
		Enabled bool   `json:"enabled"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "yêu cầu không hợp lệ"})
		return
	}
	if err := s.svc.SetRemote(in.URL, strings.TrimSpace(in.Secret), in.Enabled); err != nil {
		fail(c, http.StatusBadRequest, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) clearRemote(c *gin.Context) { s.done(c, s.svc.ClearRemote()) }

// testRemote gửi một lần đồng bộ rỗng tới trang từ xa để kiểm tra địa chỉ và mã bí mật đã lưu.
func (s *Server) testRemote(c *gin.Context) {
	if s.Remote == nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "điều khiển từ xa chưa khả dụng"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 25*time.Second)
	defer cancel()
	if err := s.Remote.Test(ctx); err != nil {
		if _, ok := app.IsUserError(err); ok {
			fail(c, http.StatusBadRequest, err)
			return
		}
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// remoteLoginLink tạo link đăng nhập dùng một lần để giao diện web hiện thành mã QR.
// Chỉ người đã đăng nhập giao diện web gọi được; link nằm trong phản hồi no-store và không ghi vào log.
func (s *Server) remoteLoginLink(c *gin.Context) {
	l, ok := s.Remote.(RemoteLinker)
	if !ok {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "điều khiển từ xa chưa khả dụng"})
		return
	}
	if !s.svc.RemoteConfig().Enabled {
		c.JSON(http.StatusBadRequest, gin.H{"error": "hãy lưu và bật điều khiển từ xa trước"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 25*time.Second)
	defer cancel()
	link, err := l.LoginLink(ctx)
	if err != nil {
		if _, ok := app.IsUserError(err); ok {
			fail(c, http.StatusBadRequest, err)
			return
		}
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"url": link, "expires_in": remoteLinkTTL})
}

// remoteRevoke đăng xuất mọi thiết bị khỏi trang từ xa. Không đòi đang bật: tắt sau khi nghi lộ phiên vẫn phải thu hồi được.
// Thành công thì báo qua Telegram để chủ biết thao tác này đã diễn ra.
func (s *Server) remoteRevoke(c *gin.Context) {
	r, ok := s.Remote.(RemoteRevoker)
	if !ok {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": "điều khiển từ xa chưa khả dụng"})
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 25*time.Second)
	defer cancel()
	if err := r.RevokeSessions(ctx); err != nil {
		if _, ok := app.IsUserError(err); ok {
			fail(c, http.StatusBadRequest, err)
			return
		}
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
		return
	}
	if s.bot != nil {
		_ = s.bot.Notify("🔒 Đã đăng xuất mọi thiết bị khỏi trang điều khiển từ xa (thao tác từ giao diện web hrmgo). Gửi /login để lấy link đăng nhập mới.")
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

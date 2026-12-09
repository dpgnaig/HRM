// Package httpapi là API REST (Gin) và máy chủ giao diện web. Mọi logic nghiệp vụ nằm ở package app.
package httpapi

import (
	"context"
	"errors"
	"io/fs"
	"log"
	"net"
	"net/http"
	"net/url"
	"path"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"hrmgo/internal/app"
	"hrmgo/internal/telegram"
)

const (
	sessionCookie  = "hrmgo_session"
	csrfHeader     = "X-Requested-With"
	csrfValue      = "hrmgo"
	loginFailLimit = 10
	loginFailWin   = 5 * time.Minute
)

// Bot là phần của bot Telegram mà API cần.
type Bot interface {
	Detect(ctx context.Context, token string, wait time.Duration) ([]telegram.Chat, error)
	Notify(text string) error
	Running() bool
}

// Server là máy chủ HTTP của giao diện web.
type Server struct {
	svc *app.Service
	bot Bot
	ui  fs.FS
	// Remote là agent điều khiển từ xa, có thể nil (khi test).
	Remote RemoteAgent
	tgAPI  string // địa chỉ Bot API, rỗng là mặc định (chỉ đổi khi test)
}

// New tạo Server. ui chứa index.html và assets của giao diện đã build.
func New(svc *app.Service, bot Bot, ui fs.FS) *Server { return &Server{svc: svc, bot: bot, ui: ui} }

// Start mở cổng lắng nghe và phục vụ ở nền. Trả về lỗi nếu không bind được.
func (s *Server) Start(addr string) (*http.Server, error) {
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		return nil, err
	}
	if host, _, _ := net.SplitHostPort(addr); host != "127.0.0.1" && host != "localhost" && host != "::1" {
		log.Printf("CẢNH BÁO: giao diện web lắng nghe ở %s bằng HTTP thuần. Chỉ dùng trong mạng nội bộ tin cậy.", addr)
	}
	srv := &http.Server{
		Handler:           s.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      120 * time.Second, // /api/attendance gọi HRM nên có thể lâu
		IdleTimeout:       60 * time.Second,
	}
	go func() {
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Printf("web dừng: %v", err)
		}
	}()
	return srv, nil
}

type loginLimiter struct {
	mu    sync.Mutex
	fails map[string][]time.Time
}

func (l *loginLimiter) blocked(ip string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	cut := time.Now().Add(-loginFailWin)
	kept := l.fails[ip][:0]
	for _, t := range l.fails[ip] {
		if t.After(cut) {
			kept = append(kept, t)
		}
	}
	l.fails[ip] = kept
	return len(kept) >= loginFailLimit
}

func (l *loginLimiter) fail(ip string) {
	l.mu.Lock()
	l.fails[ip] = append(l.fails[ip], time.Now())
	l.mu.Unlock()
}

// Handler dựng router Gin gồm API và giao diện.
func (s *Server) Handler() http.Handler {
	gin.SetMode(gin.ReleaseMode)
	e := gin.New()
	e.SetTrustedProxies(nil) // không tin X-Forwarded-For, ClientIP là địa chỉ kết nối thật
	e.Use(gin.Recovery(), securityHeaders(), accessLog())

	lim := &loginLimiter{fails: map[string][]time.Time{}}
	api := e.Group("/api", csrfGuard())

	// Không cần đăng nhập.
	api.GET("/setup", s.setupInfo)
	api.POST("/setup/password", func(c *gin.Context) { s.setupPassword(c, lim) })
	api.POST("/login", func(c *gin.Context) { s.login(c, lim) })

	auth := api.Group("", s.requireAuth())
	auth.GET("/state", s.state)
	auth.PUT("/password", s.changePassword)
	auth.POST("/setup/finish", s.finishSetup)

	auth.POST("/telegram/verify", s.telegramVerify)
	auth.POST("/telegram/chats", s.telegramChats)
	auth.POST("/telegram/test", s.telegramTest)
	auth.PUT("/settings/telegram", s.saveTelegram)
	auth.DELETE("/settings/telegram", s.clearTelegram)
	auth.PUT("/settings/remote", s.saveRemote)
	auth.DELETE("/settings/remote", s.clearRemote)
	auth.POST("/remote/test", s.testRemote)
	auth.POST("/remote/login-link", s.remoteLoginLink)
	auth.POST("/remote/revoke", s.remoteRevoke)
	auth.PUT("/settings/interval", s.saveInterval)
	auth.PUT("/settings/work-start", s.saveWorkStart)
	auth.PUT("/cookie", s.cookie)
	auth.PUT("/settings/redmine", s.saveRedmine)
	auth.DELETE("/settings/redmine", s.clearRedmine)

	// Redmine: xem task và log time
	auth.GET("/redmine/projects", s.redmineProjects)
	auth.GET("/redmine/statuses", s.redmineStatuses)
	auth.GET("/redmine/projects/:id/activities", s.redmineProjectActivities)
	auth.GET("/redmine/issues", s.redmineIssues)
	auth.GET("/redmine/time_entries", s.redmineTimeEntries)
	auth.GET("/redmine/activity_category", s.redmineCategory)
	auth.POST("/redmine/time_entries", s.redmineLogTime)
	auth.POST("/redmine/time_entries/bulk", s.redmineLogTimeBulk)
	auth.PUT("/redmine/time_entries/:id", s.redmineUpdateTimeEntry)
	auth.DELETE("/redmine/time_entries/:id", s.redmineDeleteTimeEntry)

	// Xoá dữ liệu
	auth.DELETE("/data/logs", s.clearLogs)
	auth.DELETE("/data/attendance", s.clearAttendance)
	auth.DELETE("/data/cookie", s.clearCookie)
	auth.POST("/data/reset", s.resetAll)

	auth.GET("/status", s.status)
	auth.POST("/check_in", func(c *gin.Context) { s.action(c, "checkin") })
	auth.POST("/check_out", func(c *gin.Context) { s.action(c, "checkout") })
	auth.GET("/session", s.session)
	auth.GET("/attendance", s.attendance)
	auth.GET("/leaves", s.leaves)
	auth.GET("/holidays", s.holidays)
	// Lịch tự động check-in/out
	auth.GET("/schedules", s.scheduleList)
	auth.POST("/schedules", s.scheduleCreate)
	auth.PUT("/schedules/:id", s.scheduleUpdate)
	auth.DELETE("/schedules/:id", s.scheduleDelete)

	auth.GET("/events", s.events)
	auth.GET("/system", s.system)
	auth.GET("/weather", s.weatherToday)

	e.NoRoute(func(c *gin.Context) {
		if strings.HasPrefix(c.Request.URL.Path, "/api/") {
			c.JSON(http.StatusNotFound, gin.H{"error": "không tìm thấy"})
			return
		}
		s.serveSPA(c)
	})
	return e
}

// serveSPA phục vụ file tĩnh, rơi về index.html cho các route của React Router.
func (s *Server) serveSPA(c *gin.Context) {
	name := strings.TrimPrefix(path.Clean("/"+c.Request.URL.Path), "/")
	if name == "" {
		name = "index.html"
	}
	if f, err := s.ui.Open(name); err != nil {
		name = "index.html"
	} else {
		f.Close()
	}
	if name == "index.html" {
		c.Header("Cache-Control", "no-cache")
		// http.ServeFile chuyển hướng /index.html về ./, nên trả thẳng nội dung.
		b, err := fs.ReadFile(s.ui, name)
		if err != nil {
			c.String(http.StatusNotFound, "chưa build giao diện web")
			return
		}
		c.Data(http.StatusOK, "text/html; charset=utf-8", b)
		return
	}
	if strings.HasPrefix(name, "assets/") {
		c.Header("Cache-Control", "public, max-age=31536000, immutable") // tên file có hash
	}
	c.FileFromFS(name, http.FS(s.ui))
}

func securityHeaders() gin.HandlerFunc {
	return func(c *gin.Context) {
		h := c.Writer.Header()
		h.Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "no-referrer")
		if strings.HasPrefix(c.Request.URL.Path, "/api/") {
			h.Set("Cache-Control", "no-store")
		}
		c.Next()
	}
}

// accessLog chỉ ghi các request /api, không ghi query hay body để không lộ dữ liệu nhạy cảm.
func accessLog() gin.HandlerFunc {
	return func(c *gin.Context) {
		start := time.Now()
		c.Next()
		if !strings.HasPrefix(c.Request.URL.Path, "/api/") {
			return
		}
		log.Printf("web %s %s -> %d (%s) ip=%s", c.Request.Method, c.Request.URL.Path, c.Writer.Status(),
			time.Since(start).Round(time.Millisecond), c.ClientIP())
	}
}

// csrfGuard chặn request thay đổi dữ liệu không đến từ chính giao diện này:
//  1. bắt buộc header tuỳ biến (trình duyệt không tự thêm được ở request chéo nguồn nếu không qua preflight);
//  2. nếu trình duyệt gửi Sec-Fetch-Site thì chỉ nhận same-origin. Header này do trình duyệt đặt, trang web không giả được,
//     và đúng cả khi có proxy đổi Host (Vite dev, reverse proxy);
//  3. trình duyệt cũ không có Sec-Fetch-Site thì so Origin với Host.
func csrfGuard() gin.HandlerFunc {
	return func(c *gin.Context) {
		switch c.Request.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
			c.Next()
			return
		}
		if c.GetHeader(csrfHeader) != csrfValue {
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "thiếu header bảo vệ CSRF"})
			return
		}
		switch site := c.GetHeader("Sec-Fetch-Site"); site {
		case "same-origin", "none": // none: người dùng tự thao tác (gõ địa chỉ, bookmark)
		case "":
			if o := c.GetHeader("Origin"); o != "" && !sameHost(o, c.Request.Host) {
				c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "Origin " + o + " không khớp với " + c.Request.Host})
				return
			}
		default:
			c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": "request từ nguồn khác (" + site + ") bị chặn"})
			return
		}
		c.Next()
	}
}

// sameHost cho biết Origin ("http://host:port") có cùng host:port với Host của request không.
func sameHost(origin, host string) bool {
	u, err := url.Parse(origin)
	return err == nil && strings.EqualFold(u.Host, host)
}

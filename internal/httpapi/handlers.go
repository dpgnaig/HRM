package httpapi

import (
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"hrmgo/internal/app"
	"hrmgo/internal/hrm"
	"hrmgo/internal/store"
	"hrmgo/internal/telegram"
)

var sessionMaxAge = int(store.WebSessionTTL.Seconds())

// ---- middleware xác thực ----

func (s *Server) requireAuth() gin.HandlerFunc {
	return func(c *gin.Context) {
		tok, _ := c.Cookie(sessionCookie)
		valid, refreshed := s.svc.Authenticate(tok)
		if !valid {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "cần nhập mật khẩu", "code": "unauthenticated"})
			return
		}
		if refreshed {
			s.setSession(c, tok) // phiên được gia hạn, đặt lại cookie với thời hạn mới
		}
		c.Next()
	}
}

func (s *Server) setSession(c *gin.Context, tok string) {
	secure := c.Request.TLS != nil || c.GetHeader("X-Forwarded-Proto") == "https"
	c.SetSameSite(http.SameSiteStrictMode)
	c.SetCookie(sessionCookie, tok, sessionMaxAge, "/", "", secure, true)
}

// ---- định dạng phản hồi lỗi ----

// fail trả về UserError với status đã cho, các lỗi khác là 500.
func fail(c *gin.Context, status int, err error) {
	if msg, ok := app.IsUserError(err); ok {
		c.JSON(status, gin.H{"error": msg})
		return
	}
	c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
}

// hrmFail chuyển lỗi gọi HRM thành phản hồi. Session hết hạn là 409 để web hiện nút đổi cookie.
func hrmFail(c *gin.Context, err error) {
	switch {
	case errors.Is(err, app.ErrNoSession):
		c.JSON(http.StatusConflict, gin.H{"error": app.ErrNoSession.Error(), "code": "no_session"})
	case errors.Is(err, hrm.ErrSession):
		c.JSON(http.StatusConflict, gin.H{"error": "session HRM đã hết hạn, hãy đổi cookie", "code": "hrm_session_expired"})
	default:
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error(), "code": "hrm_error"})
	}
}

// ---- DTO ----

type sessionJSON struct {
	State     string     `json:"state"`
	Since     time.Time  `json:"since"`
	LastOK    *time.Time `json:"last_ok"`
	LastError string     `json:"last_error"`
	ExpiredAt *time.Time `json:"expired_at"`
	Interval  string     `json:"interval"`
	NextPing  *time.Time `json:"next_ping"`
}

func toSessionJSON(i app.SessionInfo) sessionJSON {
	return sessionJSON{State: i.State, Since: i.Since, LastOK: i.LastOK, LastError: i.LastError, ExpiredAt: i.ExpiredAt, Interval: i.Interval, NextPing: i.NextPing}
}

type statusJSON struct {
	CheckInTime string `json:"check_in_time"`
	CanCheckIn  bool   `json:"can_check_in"`
	CanCheckOut bool   `json:"can_check_out"`
	Summary     string `json:"summary"`
}

func toStatusJSON(s *hrm.Status) statusJSON {
	return statusJSON{CheckInTime: s.CheckInTime, CanCheckIn: s.CanCheckIn, CanCheckOut: s.CanCheckOut, Summary: s.Summary()}
}

// ---- cài đặt ban đầu và đăng nhập ----

// setupInfo cho giao diện biết nên hiện màn hình nào. Không lộ gì ngoài ba cờ.
func (s *Server) setupInfo(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"password_set":        s.svc.PasswordSet(),
		"setup_done":          s.svc.SetupDone(),
		"setup_code_required": s.svc.SetupCodeRequired(),
	})
}

func (s *Server) setupPassword(c *gin.Context, lim *loginLimiter) {
	ip := c.ClientIP()
	if lim.blocked(ip) {
		c.JSON(http.StatusTooManyRequests, gin.H{"error": "thử sai quá nhiều lần, đợi vài phút rồi thử lại"})
		return
	}
	var in struct {
		SetupCode string `json:"setup_code"`
		Password  string `json:"password"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "yêu cầu không hợp lệ"})
		return
	}
	tok, err := s.svc.SetupPassword(in.SetupCode, in.Password)
	if err != nil {
		lim.fail(ip)
		fail(c, http.StatusBadRequest, err)
		return
	}
	s.setSession(c, tok)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) login(c *gin.Context, lim *loginLimiter) {
	ip := c.ClientIP()
	if lim.blocked(ip) {
		c.JSON(http.StatusTooManyRequests, gin.H{"error": "thử sai quá nhiều lần, đợi vài phút rồi thử lại"})
		return
	}
	var in struct {
		Password string `json:"password"`
	}
	if err := c.ShouldBindJSON(&in); err != nil || in.Password == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "nhập mật khẩu"})
		return
	}
	tok, err := s.svc.Login(in.Password, ip)
	if errors.Is(err, app.ErrBadLogin) {
		lim.fail(ip)
		c.JSON(http.StatusUnauthorized, gin.H{"error": err.Error()})
		return
	}
	if err != nil {
		fail(c, http.StatusInternalServerError, err)
		return
	}
	s.setSession(c, tok)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) changePassword(c *gin.Context) {
	var in struct {
		Current string `json:"current"`
		New     string `json:"new"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "yêu cầu không hợp lệ"})
		return
	}
	tok, err := s.svc.ChangePassword(in.Current, in.New)
	if err != nil {
		fail(c, http.StatusBadRequest, err)
		return
	}
	s.setSession(c, tok)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) finishSetup(c *gin.Context) {
	if err := s.svc.FinishSetup(); err != nil {
		fail(c, http.StatusBadRequest, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// ---- trạng thái và cài đặt ----

func (s *Server) state(c *gin.Context) {
	st := s.svc.State()
	chat := ""
	if st.ChatID != 0 {
		chat = strconv.FormatInt(st.ChatID, 10) // chuỗi, tránh mất độ chính xác số lớn ở JavaScript
	}
	out := gin.H{
		"password_set": st.PasswordSet,
		"setup_done":   st.SetupDone,
		"bot": gin.H{
			"configured": st.BotConfigured,
			"username":   st.BotUsername,
			"token_hint": st.TokenHint,
			"chat_id":    chat,
			"running":    s.bot.Running(),
		},
		"redmine": gin.H{
			"configured": st.Redmine.Configured,
			"url":        st.Redmine.URL,
			"user":       st.Redmine.User,
			"key_hint":   st.Redmine.KeyHint,
		},
		"remote":        s.remoteJSON(),
		"interval_sec":  st.IntervalSec,
		"work_start":    st.WorkStart,
		"has_cookie":    st.HasCookie,
		"name":          st.Name,
		"employee_code": st.EmployeeCode,
		"session":       nil,
	}
	if st.Session != nil {
		out["session"] = toSessionJSON(*st.Session)
	}
	c.JSON(http.StatusOK, out)
}

func (s *Server) telegramClient(token string) *telegram.Client {
	return &telegram.Client{Token: token, API: s.tgAPI}
}

// telegramVerify kiểm tra token với Telegram và trả về username của bot (chưa lưu).
func (s *Server) telegramVerify(c *gin.Context) {
	var in struct {
		Token string `json:"token"`
	}
	if err := c.ShouldBindJSON(&in); err != nil || strings.TrimSpace(in.Token) == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "nhập token bot"})
		return
	}
	name, err := s.telegramClient(strings.TrimSpace(in.Token)).GetMe()
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "token không dùng được: " + err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"username": name})
}

// telegramChats liệt kê các chat đã nhắn cho bot để chọn chat ID. token rỗng là dùng token đã lưu.
func (s *Server) telegramChats(c *gin.Context) {
	var in struct {
		Token       string `json:"token"`
		WaitSeconds int    `json:"wait_seconds"`
	}
	_ = c.ShouldBindJSON(&in)
	wait := time.Duration(min(max(in.WaitSeconds, 0), 60)) * time.Second
	chats, err := s.bot.Detect(c.Request.Context(), strings.TrimSpace(in.Token), wait)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	type chatJSON struct {
		ID   string `json:"id"`
		Type string `json:"type"`
		Name string `json:"name"`
	}
	out := make([]chatJSON, 0, len(chats))
	for _, ch := range chats {
		out = append(out, chatJSON{ID: strconv.FormatInt(ch.ID, 10), Type: ch.Type, Name: ch.Name()})
	}
	c.JSON(http.StatusOK, gin.H{"chats": out})
}

func (s *Server) telegramTest(c *gin.Context) {
	if err := s.bot.Notify("✅ Tin nhắn thử từ HRM. Bot Telegram đã được cấu hình đúng."); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// saveTelegram lưu token (nếu có) và chat ID (nếu có). Trường nào vắng thì giữ nguyên.
func (s *Server) saveTelegram(c *gin.Context) {
	var in struct {
		Token  *string `json:"token"`
		ChatID *string `json:"chat_id"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "yêu cầu không hợp lệ"})
		return
	}
	if in.Token != nil && strings.TrimSpace(*in.Token) != "" {
		token := strings.TrimSpace(*in.Token)
		name, err := s.telegramClient(token).GetMe()
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "token không dùng được: " + err.Error()})
			return
		}
		if err := s.svc.SaveBot(token, name); err != nil {
			fail(c, http.StatusInternalServerError, err)
			return
		}
	}
	if in.ChatID != nil {
		var id int64
		if v := strings.TrimSpace(*in.ChatID); v != "" {
			var err error
			if id, err = strconv.ParseInt(v, 10, 64); err != nil || id == 0 {
				c.JSON(http.StatusBadRequest, gin.H{"error": "chat ID phải là số"})
				return
			}
			if _, ok := s.svc.BotToken(); !ok {
				c.JSON(http.StatusBadRequest, gin.H{"error": "hãy nhập token bot trước"})
				return
			}
		}
		if err := s.svc.SetChatID(id); err != nil {
			fail(c, http.StatusInternalServerError, err)
			return
		}
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) clearTelegram(c *gin.Context) {
	if err := s.svc.ClearBot(); err != nil {
		fail(c, http.StatusInternalServerError, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) saveInterval(c *gin.Context) {
	var in struct {
		Seconds int `json:"seconds"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "yêu cầu không hợp lệ"})
		return
	}
	if err := s.svc.SetInterval(time.Duration(in.Seconds) * time.Second); err != nil {
		fail(c, http.StatusBadRequest, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) cookie(c *gin.Context) {
	var in struct {
		Cookie string `json:"cookie"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "yêu cầu không hợp lệ"})
		return
	}
	name, code, err := s.svc.ApplyCookie(in.Cookie)
	if err != nil {
		fail(c, http.StatusBadRequest, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "name": name, "employee_code": code})
}

func (s *Server) saveWorkStart(c *gin.Context) {
	var in struct {
		Time string `json:"time"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "yêu cầu không hợp lệ"})
		return
	}
	if err := s.svc.SetWorkStart(in.Time); err != nil {
		fail(c, http.StatusBadRequest, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// ---- xoá dữ liệu ----

func (s *Server) clearLogs(c *gin.Context)       { s.done(c, s.svc.ClearLogs()) }
func (s *Server) clearAttendance(c *gin.Context) { s.done(c, s.svc.ClearAttendance()) }
func (s *Server) clearCookie(c *gin.Context)     { s.done(c, s.svc.ClearCookie()) }

func (s *Server) done(c *gin.Context, err error) {
	if err != nil {
		fail(c, http.StatusInternalServerError, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// resetAll xoá mọi dữ liệu và quay về màn hình cài đặt lần đầu. Cần nhập lại mật khẩu để xác nhận.
func (s *Server) resetAll(c *gin.Context) {
	var in struct {
		Password string `json:"password"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "yêu cầu không hợp lệ"})
		return
	}
	if err := s.svc.Reset(in.Password); err != nil {
		fail(c, http.StatusBadRequest, err)
		return
	}
	c.SetSameSite(http.SameSiteStrictMode)
	c.SetCookie(sessionCookie, "", -1, "/", "", false, true)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// ---- chấm công ----

func (s *Server) session(c *gin.Context) {
	info, err := s.svc.CheckSession()
	if err != nil {
		hrmFail(c, err)
		return
	}
	c.JSON(http.StatusOK, toSessionJSON(info))
}

func (s *Server) status(c *gin.Context) {
	st, err := s.svc.Status()
	if err != nil {
		hrmFail(c, err)
		return
	}
	c.JSON(http.StatusOK, toStatusJSON(st))
}

func (s *Server) action(c *gin.Context, action string) {
	before, after, err := s.svc.Act(action)
	switch {
	case errors.Is(err, app.ErrNoSession), errors.Is(err, hrm.ErrSession):
		hrmFail(c, err)
	case err != nil:
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
	default:
		c.JSON(http.StatusOK, gin.H{"before": toStatusJSON(before), "after": toStatusJSON(after), "confirmed": after.Done(action)})
	}
}

func (s *Server) attendance(c *gin.Context) {
	df, dt := hrm.DefaultRange()
	res, err := s.svc.Attendance(c.DefaultQuery("from", df), c.DefaultQuery("to", dt))
	if err != nil {
		fail(c, http.StatusBadRequest, err)
		return
	}
	rows := res.Rows
	if rows == nil {
		rows = []store.Attendance{}
	}
	out := gin.H{"rows": rows, "stale": res.Stale}
	if res.Warning != "" {
		out["warning"] = res.Warning
	}
	c.JSON(http.StatusOK, out)
}

// rangeFail trả lỗi tham số (400) cho UserError, còn lại xử lý như lỗi gọi HRM.
func rangeFail(c *gin.Context, err error) {
	if _, ok := app.IsUserError(err); ok {
		fail(c, http.StatusBadRequest, err)
		return
	}
	hrmFail(c, err)
}

// leaves trả các đơn nghỉ phép của chính mình trong khoảng from..to (mặc định cả năm nay), đọc trực tiếp từ HRM.
// HRM mặc định chỉ trả đơn của tháng hiện tại nên luôn gửi khoảng ngày rõ ràng.
func (s *Server) leaves(c *gin.Context) {
	y := time.Now().Year()
	ls, err := s.svc.Leaves(c.DefaultQuery("from", fmt.Sprintf("%d-01-01", y)), c.DefaultQuery("to", fmt.Sprintf("%d-12-31", y)))
	if err != nil {
		rangeFail(c, err)
		return
	}
	if ls == nil {
		ls = []hrm.Leave{}
	}
	c.JSON(http.StatusOK, gin.H{"leaves": ls})
}

// holidays trả ngày nghỉ lễ trong khoảng from..to (mặc định cả năm nay).
func (s *Server) holidays(c *gin.Context) {
	y := time.Now().Year()
	hs, err := s.svc.Holidays(c.DefaultQuery("from", fmt.Sprintf("%d-01-01", y)), c.DefaultQuery("to", fmt.Sprintf("%d-12-31", y)))
	if err != nil {
		rangeFail(c, err)
		return
	}
	if hs == nil {
		hs = []hrm.Holiday{}
	}
	c.JSON(http.StatusOK, gin.H{"holidays": hs})
}

// ---- sự kiện (logs) ----

func (s *Server) events(c *gin.Context) {
	q := store.EventQuery{Level: c.Query("level"), Kind: c.Query("kind")}
	if v := c.Query("from"); v != "" {
		t, err := time.ParseInLocation("2006-01-02", v, time.Local)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "from phải có dạng YYYY-MM-DD"})
			return
		}
		q.From = t
	}
	if v := c.Query("to"); v != "" {
		t, err := time.ParseInLocation("2006-01-02", v, time.Local)
		if err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": "to phải có dạng YYYY-MM-DD"})
			return
		}
		q.To = t.AddDate(0, 0, 1) // gồm cả ngày kết thúc
	}
	q.Before, _ = strconv.ParseInt(c.Query("before"), 10, 64)
	q.Limit, _ = strconv.Atoi(c.Query("limit"))
	evs, err := s.svc.Events(q)
	if err != nil {
		fail(c, http.StatusInternalServerError, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"events": evs})
}

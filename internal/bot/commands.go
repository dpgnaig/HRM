package bot

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strings"
	"time"

	"hrmgo/internal/app"
	"hrmgo/internal/hrm"
	"hrmgo/internal/report"
	"hrmgo/internal/sysinfo"
	"hrmgo/internal/telegram"
)

// helpText là chú thích của ảnh trợ giúp, cũng là nội dung thay thế khi không gửi được ảnh.
const helpText = `Lệnh có sẵn:
/status  - chấm công hôm nay: giờ vào, muộn bao lâu, đã check-out chưa, máy tính, session
/check_in  - check-in ngay
/check_out - check-out ngay
/logs    - nhật ký chấm công từ đầu tháng đến nay
/logs 2026-11-01 2026-11-30 - nhật ký theo khoảng ngày
/session - kiểm tra session HRM còn sống không
/login   - lấy link đăng nhập trang điều khiển từ xa (dùng 1 lần, hết hạn sau 3 phút)
/logout_all - đăng xuất mọi thiết bị khỏi trang điều khiển từ xa
/cookie <cookie> - đổi cookie HRM (khi session hết hạn)`

type handler struct {
	svc    *app.Service
	c      *telegram.Client                      // gửi tới chat của chủ
	login  func(context.Context) (string, error) // tạo link đăng nhập trang từ xa, nil nếu chưa hỗ trợ
	revoke func(context.Context) error           // đăng xuất mọi thiết bị khỏi trang từ xa, nil nếu chưa hỗ trợ
}

func (h *handler) say(text string) {
	if err := h.c.Send(text); err != nil {
		log.Printf("gửi tin lỗi: %v", err)
	}
}

// send gửi ảnh kèm chú thích. Vẽ hoặc gửi ảnh lỗi thì gửi chú thích dạng chữ để người dùng vẫn nhận được nội dung.
func (h *handler) send(png []byte, renderErr error, caption string) {
	if renderErr == nil {
		if err := h.c.SendPhoto(png, caption); err == nil {
			return
		} else {
			log.Printf("gửi ảnh lỗi, gửi chữ thay thế: %v", err)
		}
	} else {
		log.Printf("vẽ ảnh lỗi, gửi chữ thay thế: %v", renderErr)
	}
	h.say(caption)
}

// alert gửi ảnh thông báo một sắc thái.
func (h *handler) alert(tone, title, detail string, steps []string, caption string) {
	png, err := report.Alert(report.AlertData{Tone: tone, Title: title, Detail: detail, Steps: steps, Now: time.Now()})
	h.send(png, err, caption)
}

func (h *handler) dispatch(cmd, rest string, msgID int64) {
	if cmd == "/cookie" {
		h.cookie(rest, msgID)
		return
	}
	args := strings.Fields(rest)

	switch cmd {
	case "/start", "/help":
		h.help("")
	case "/status":
		h.status(cmd)
	case "/check_in", "/checkin":
		h.act(cmd, hrm.ActionCheckIn)
	case "/check_out", "/checkout":
		h.act(cmd, hrm.ActionCheckOut)
	case "/logs":
		h.logs(cmd, args)
	case "/session":
		h.session(cmd)
	case "/login":
		h.loginLink(cmd)
	case "/logout_all", "/logoutall":
		h.logoutAll(cmd)
	default:
		h.help("Lệnh không hỗ trợ.\n")
	}
}

func (h *handler) help(prefix string) {
	png, err := report.Help(time.Now())
	h.send(png, err, prefix+helpText)
}

// fail đổi lỗi thành ảnh thông báo thân thiện.
func (h *handler) fail(cmd string, err error) {
	switch {
	case errors.Is(err, app.ErrNoSession):
		h.alert("warn", "Chưa có cookie HRM",
			"Bot cần cookie đăng nhập HRM để chấm công và lấy nhật ký.",
			[]string{"Đăng nhập HRM bằng Google trên trình duyệt", "Gửi /cookie <cookie> cho bot, hoặc nhập trên trang web"},
			"Chưa có cookie HRM. Gửi /cookie <cookie> hoặc nhập trên trang web.")
	case errors.Is(err, hrm.ErrSession):
		log.Printf("lệnh %s: session hết hạn", cmd)
		h.alert("error", "Session HRM đã hết hạn",
			"HRM từ chối cookie hiện tại nên không thể thực hiện lệnh này.",
			[]string{"Đăng nhập lại HRM bằng Google trên trình duyệt", app.RenewHint},
			"Session HRM đã hết hạn, cần "+app.RenewHint+".")
	default:
		log.Printf("lệnh %s lỗi: %v", cmd, err)
		h.alert("error", "Lệnh "+cmd+" thất bại", err.Error(), nil, "Lỗi: "+err.Error())
	}
}

// ---- chấm công hôm nay ----

func (h *handler) day(st *hrm.Status, now time.Time) report.Day { return h.svc.Day(st, now) }

func sessionData(info app.SessionInfo, now time.Time) report.Session {
	return report.Session{
		HasCookie: true, Alive: info.ExpiredAt == nil && info.State != "expired", Now: now, Since: info.Since,
		Interval: info.Interval, LastOK: info.LastOK, NextPing: info.NextPing, LastError: info.LastError,
		ExpiredAt: info.ExpiredAt, Hint: lowerFirst(app.RenewHint),
	}
}

func lowerFirst(s string) string {
	r := []rune(s)
	if len(r) == 0 {
		return s
	}
	return strings.ToLower(string(r[0])) + string(r[1:])
}

func machineLine(m *sysinfo.Info) string {
	if m == nil {
		return ""
	}
	s := fmt.Sprintf("CPU %.0f%% · RAM %.0f%%", m.CPUPercent, m.MemPercent)
	if m.Battery != nil {
		s += fmt.Sprintf(" · Pin %d%%", m.Battery.Percent)
		if m.Battery.Charging {
			s += " (đang sạc)"
		}
	}
	return s
}

func (h *handler) status(cmd string) {
	st, err := h.svc.Status()
	if err != nil {
		h.fail(cmd, err)
		return
	}
	who, err := h.svc.Identity()
	if err != nil {
		h.fail(cmd, err)
		return
	}
	now := time.Now()
	d := h.day(st, now)
	d.Name, _, _ = strings.Cut(strings.TrimSpace(who), "\n")
	d.Name = strings.TrimSpace(d.Name)

	var m *sysinfo.Info
	if in, e := sysinfo.Read(); e == nil {
		m = &in
	}
	sess := report.Session{Now: now}
	if info, ok := h.svc.SessionInfo(); ok {
		sess = sessionData(info, now)
	}
	png, rerr := report.Status(d, m, sess)

	caption := "📊 Trạng thái " + now.Format("15:04 02/01/2006") + "\n" + d.Summary()
	if d.Note != "" {
		caption += "\n" + d.Note
	}
	if ml := machineLine(m); ml != "" {
		caption += "\n" + ml
	}
	h.send(png, rerr, caption)
}

func (h *handler) act(cmd, action string) {
	before, after, err := h.svc.Act(action)
	if err != nil {
		h.fail(cmd, err)
		return
	}
	now := time.Now()
	ok := after.Done(action)
	d := h.day(after, now)
	name, kind := "Check-in", "checkin"
	if action == hrm.ActionCheckOut {
		name, kind = "Check-out", "checkout"
		if ok {
			d.Out = now.Format("15:04:05")
		}
	}
	png, rerr := report.ActionResult(report.Action{Kind: kind, OK: ok, At: now, Before: before.Summary(), After: after.Summary(), Day: d})

	at := now.Format("15:04:05 02/01/2006")
	if !ok {
		h.send(png, rerr, fmt.Sprintf("⚠️ Đã gửi %s lúc %s nhưng nút vẫn đang mở, hãy kiểm tra lại bằng /status", name, at))
		return
	}
	caption := fmt.Sprintf("✅ %s thành công lúc %s", name, at)
	switch {
	case action == hrm.ActionCheckIn && d.Late.Known && d.Late.Late:
		caption += "\nĐi muộn " + report.FmtLate(d.Late.Minutes) + " (giờ vào làm " + d.WorkStart + ")"
	case action == hrm.ActionCheckIn && d.Late.Known:
		caption += "\nĐúng giờ (giờ vào làm " + d.WorkStart + ")"
	case action == hrm.ActionCheckOut:
		if wk, okw := d.Worked(); okw {
			caption += "\nHôm nay đã làm " + report.FmtDur(wk)
		}
	}
	h.send(png, rerr, caption)
}

// ---- nhật ký ----

func (h *handler) logs(cmd string, args []string) {
	from, to := hrm.DefaultRange()
	if len(args) == 2 {
		from, to = args[0], args[1]
	} else if len(args) != 0 {
		h.say("Cú pháp: /logs hoặc /logs YYYY-MM-DD YYYY-MM-DD")
		return
	}
	for _, d := range []string{from, to} {
		if !hrm.ValidDate(d) {
			h.say(fmt.Sprintf("Ngày %q không đúng định dạng YYYY-MM-DD", d))
			return
		}
	}
	es, err := h.svc.Logs(from, to)
	if err != nil {
		h.fail(cmd, err)
		return
	}
	rows := make([]report.LogRow, 0, len(es))
	for _, e := range es {
		rows = append(rows, report.LogRow{Date: hrm.NormalizeDate(e.Date), In: e.In, Out: e.Out, StatusIn: e.StatusIn, StatusOut: e.StatusOut, Leave: e.Leave})
	}
	pages, rerr := report.Logs(report.LogsData{From: from, To: to, Rows: rows, WorkStart: h.svc.State().WorkStart, Now: time.Now()})
	if rerr != nil {
		log.Printf("vẽ nhật ký lỗi, gửi chữ thay thế: %v", rerr)
		h.say(hrm.FormatLogs(from, to, es))
		return
	}
	for i, p := range pages {
		caption := fmt.Sprintf("📋 Nhật ký chấm công %s - %s (%d ngày)", from, to, len(es))
		if len(pages) > 1 {
			caption = fmt.Sprintf("📋 Nhật ký chấm công, trang %d/%d", i+1, len(pages))
		}
		h.send(p, nil, caption)
	}
}

// ---- session ----

func (h *handler) session(cmd string) {
	// Kiểm tra thật bằng một request, rồi kèm số liệu ping.
	info, err := h.svc.CheckSession()
	if err != nil {
		h.fail(cmd, err)
		return
	}
	png, rerr := report.SessionCheck(sessionData(info, time.Now()))
	h.send(png, rerr, sessionText(info))
}

func sessionText(s app.SessionInfo) string {
	const f = "2006-01-02 15:04:05"
	if s.ExpiredAt != nil {
		return fmt.Sprintf("🔴 Session: HẾT HẠN\nHết hạn lúc: %s\nĐã sống: %s\nCần %s.",
			s.ExpiredAt.Format(f), s.ExpiredAt.Sub(s.Since).Round(time.Second), app.RenewHint)
	}
	out := fmt.Sprintf("🟢 Session: CÒN SỐNG\nGiữ từ: %s\nĐã sống: %s\nPing mỗi: %s",
		s.Since.Format(f), time.Since(s.Since).Round(time.Second), s.Interval)
	if s.LastOK != nil {
		out += fmt.Sprintf("\nPing OK gần nhất: %s (%s trước)", s.LastOK.Format(f), time.Since(*s.LastOK).Round(time.Second))
	}
	if s.NextPing != nil {
		out += fmt.Sprintf("\nPing tiếp theo sau: %s", time.Until(*s.NextPing).Round(time.Second))
	}
	if s.LastError != "" {
		out += "\nLỗi gần nhất: " + s.LastError
	}
	return out
}

// ---- cookie ----

// cookie đổi cookie qua Telegram. Tin chứa cookie bị xoá trước mọi bước khác.
func (h *handler) cookie(cookie string, msgID int64) {
	delErr := h.c.DeleteMessage(msgID)
	if delErr != nil {
		log.Printf("cookie: KHÔNG xoá được tin nhắn chứa cookie: %v", delErr)
	}
	say := func(tone, title, detail, caption string) {
		if delErr != nil {
			caption += "\n⚠️ Bot không xoá được tin nhắn chứa cookie, hãy tự xoá nó."
			detail += " Bot không xoá được tin nhắn chứa cookie, hãy tự xoá nó."
		}
		h.alert(tone, title, detail, nil, caption)
	}
	if strings.Trim(cookie, "\"' \t") == "" {
		say("info", "Cách đổi cookie",
			"Gửi: /cookie <cookie HRM>. Ví dụ: /cookie HRM-EXTREMEVN=...; csrfToken=... Bot xoá tin nhắn chứa cookie ngay khi nhận, nhưng Telegram không mã hoá đầu cuối nên cookie vẫn đi qua server Telegram.",
			"Gửi: /cookie <cookie HRM>\nVí dụ: /cookie HRM-EXTREMEVN=...; csrfToken=...\n\nBot xoá tin nhắn chứa cookie ngay khi nhận, nhưng Telegram không mã hoá đầu cuối nên cookie vẫn đi qua server Telegram.")
		return
	}
	name, code, err := h.svc.ApplyCookie(cookie)
	if err != nil {
		if msg, ok := app.IsUserError(err); ok {
			say("error", "Không lưu được cookie", capitalize(msg), "❌ "+capitalize(msg))
		} else {
			say("error", "Không lưu được cookie", err.Error(), "❌ Lỗi: "+err.Error())
		}
		return
	}
	say("ok", "Đã lưu cookie cho "+name, fmt.Sprintf("Mã nhân viên %s. Bot đang giữ session cho bạn, ping định kỳ để không bị đăng xuất.", code),
		fmt.Sprintf("✅ Đã lưu cookie cho %s (%s). Bot đang giữ session cho bạn.", name, code))
}

func capitalize(s string) string {
	r := []rune(s)
	if len(r) == 0 {
		return s
	}
	return strings.ToUpper(string(r[0])) + string(r[1:])
}

// ---- đăng nhập trang điều khiển từ xa ----

// loginLink gửi link đăng nhập dùng một lần. Chỉ chat đã cấu hình mới tới được đây (kiểm tra ở handle).
func (h *handler) loginLink(cmd string) {
	if h.login == nil {
		h.say("Chưa bật điều khiển từ xa. Vào Cài đặt > Điều khiển từ xa trên web để cấu hình.")
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	link, err := h.login(ctx)
	if err != nil {
		if msg, ok := app.IsUserError(err); ok {
			h.say("❌ " + capitalize(msg))
			return
		}
		log.Printf("lệnh %s lỗi: %v", cmd, err)
		h.say("❌ Không tạo được link đăng nhập: " + err.Error())
		return
	}
	h.say("🔐 Link đăng nhập trang điều khiển từ xa (dùng 1 lần, hết hạn sau 3 phút):\n" + link + "\n\nBot sẽ không tự xoá tin này, hãy xoá sau khi đăng nhập.")
}

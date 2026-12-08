package report

import (
	"image/color"

	"github.com/fogleman/gg"

	"fmt"
	"sort"
	"strings"
	"time"
)

// ---- Kết quả check-in / check-out ----

// Action là kết quả một lần bấm check-in hoặc check-out.
type Action struct {
	Kind          string // "checkin" hoặc "checkout"
	OK            bool   // server đã ghi nhận (nút tương ứng đã khoá)
	At            time.Time
	Before, After string // tóm tắt trạng thái trước và sau
	Day           Day    // chấm công sau khi thực hiện
}

// ActionResult vẽ ảnh kết quả check-in/out kèm giờ, muộn bao lâu và tổng giờ làm.
func ActionResult(a Action) ([]byte, error) {
	renderMu.Lock()
	defer renderMu.Unlock()
	c, err := newCanvas(1200)
	if err != nil {
		return nil, err
	}
	name, ic := "Check-in", icLogin
	if a.Kind == "checkout" {
		name, ic = "Check-out", icLogout
	}
	when := dateVN(a.At) + " · " + clockOnly(a.At)
	if a.OK {
		c.header(tGreen, icCheck, "Kết quả "+name, name+" thành công", when)
	} else {
		c.header(tAmber, icWarn, "Kết quả "+name, "Đã gửi nhưng chưa được ghi nhận", when+" · nút vẫn đang mở, kiểm tra lại bằng /status")
	}

	if a.OK {
		switch {
		case a.Kind == "checkin" && a.Day.Late.Known && a.Day.Late.Late:
			c.banner(icClock, tRed, fmt.Sprintf("Bạn đi muộn %s so với giờ vào làm %s", FmtLate(a.Day.Late.Minutes), a.Day.WorkStart))
		case a.Kind == "checkin" && a.Day.Late.Known:
			c.banner(icCheck, tGreen, "Đúng giờ, giờ vào làm là "+a.Day.WorkStart)
		case a.Kind == "checkout":
			if wk, ok := a.Day.Worked(); ok {
				c.banner(icClock, tBlue, "Hôm nay bạn đã làm "+FmtDur(wk))
			}
		}
	}
	c.pair(a.Day)

	// Trước → Sau
	const h = 110.0
	y := c.y
	c.card(pad, y, cw, h)
	c.badge(pad+28+24, y+h/2, 24, tIndigo, ic, 0)
	c.text("Trạng thái", pad+28+64, y+h/2-26, semi, 18, cMuted, 0)
	x := pad + 28 + 64
	cy := y + h/2 + 16
	x += c.chip(x, cy, a.Before, tint(cGray, 0.14), cGray, 19) + 14
	c.arrow(x, cy, 28, cFaint)
	x += 40
	if a.OK {
		c.chip(x, cy, a.After, tint(cGreen, 0.14), cGreen, 19)
	} else {
		c.chip(x, cy, a.After, tint(cAmber, 0.14), cAmber, 19)
	}
	c.y = y + h + 24
	c.footer("hrmgo · " + a.At.Format("15:04:05 02/01/2006"))
	return c.finish()
}

// ---- Nhật ký chấm công ----

// LogRow là một dòng nhật ký của HRM (Date dạng yyyy-mm-dd).
type LogRow struct {
	Date, In, Out, StatusIn, StatusOut, Leave string
}

// LogsData là yêu cầu vẽ nhật ký.
type LogsData struct {
	From, To  string
	Rows      []LogRow
	WorkStart string
	Now       time.Time
}

type rowKind int

const (
	rkOK rowKind = iota
	rkLate
	rkMissing
	rkLeave
)

type logRow struct {
	LogRow
	t       time.Time
	kind    rowKind
	lateMin int
	missing string // "vào", "ra" hoặc "vào và ra"
}

const (
	logsPerPage = 20
	logsMaxPage = 3
)

func lateStatus(s string) bool {
	s = strings.ToLower(s)
	return strings.Contains(s, "late") || strings.Contains(s, "muộn") || strings.Contains(s, "muon") || strings.Contains(s, "trễ")
}

func classify(d LogsData) (rows []logRow, tot, ok, late, missing, leave, lateMin int) {
	today := d.Now.Format("2006-01-02")
	start, hasStart := ClockMinutes(d.WorkStart)
	for _, r := range d.Rows {
		lr := logRow{LogRow: r}
		lr.t, _ = time.ParseInLocation("2006-01-02", r.Date, d.Now.Location())
		noIn, noOut := blank(r.In), blank(r.Out) && r.Date != today
		switch {
		case noIn && !blank(r.Leave):
			lr.kind = rkLeave
		case noIn || noOut:
			lr.kind = rkMissing
			switch {
			case noIn && noOut:
				lr.missing = "vào và ra"
			case noIn:
				lr.missing = "vào"
			default:
				lr.missing = "ra"
			}
		default:
			byTime := false
			if in, okc := ClockMinutes(r.In); okc && hasStart && blank(r.Leave) {
				if diff := int(in) - int(start); diff > 0 {
					byTime, lr.lateMin = true, diff
				}
			}
			if byTime || (lateStatus(r.StatusIn) && blank(r.Leave)) {
				lr.kind = rkLate
			}
		}
		rows = append(rows, lr)
		tot++
		switch lr.kind {
		case rkOK:
			ok++
		case rkLate:
			late++
			lateMin += lr.lateMin
		case rkMissing:
			missing++
		case rkLeave:
			leave++
		}
	}
	sort.SliceStable(rows, func(i, j int) bool { return rows[i].Date > rows[j].Date })
	return
}

// Logs vẽ nhật ký chấm công thành một hoặc vài ảnh (mỗi ảnh tối đa 20 ngày, tối đa 3 ảnh, mới nhất trước).
func Logs(d LogsData) ([][]byte, error) {
	renderMu.Lock()
	defer renderMu.Unlock()
	rows, tot, ok, late, missing, leave, lateMin := classify(d)

	omitted := 0
	if max := logsPerPage * logsMaxPage; len(rows) > max {
		omitted = len(rows) - max
		rows = rows[:max]
	}
	pages := (len(rows) + logsPerPage - 1) / logsPerPage
	if pages == 0 {
		pages = 1
	}

	var out [][]byte
	for p := 0; p < pages; p++ {
		c, err := newCanvas(2000)
		if err != nil {
			return nil, err
		}
		rangeText := fmtISO(d.From) + " - " + fmtISO(d.To)
		line := fmt.Sprintf("%d ngày có dữ liệu", tot)
		if pages > 1 {
			line += fmt.Sprintf(" · trang %d/%d", p+1, pages)
		}
		c.header(tBlue, icList, "Nhật ký chấm công", rangeText, line)

		if p == 0 {
			c.tiles(
				tile{"Tổng ngày", fmt.Sprint(tot), "", tBlue, icCalendar},
				tile{"Đúng giờ", fmt.Sprint(ok), "", tGreen, icCheck},
				tile{"Đi muộn", fmt.Sprint(late), lateSub(lateMin), tAmber, icClock},
				tile{"Thiếu giờ", fmt.Sprint(missing), leaveSub(leave), tRed, icWarn},
			)
		}
		if len(rows) == 0 {
			c.card(pad, c.y, cw, 110)
			c.text("Không có dữ liệu chấm công trong khoảng này", pad+28, c.y+38, semi, 22, cMuted, 0)
			c.y += 134
		} else {
			lo, hi := p*logsPerPage, min((p+1)*logsPerPage, len(rows))
			c.logTable(rows[lo:hi])
		}
		if omitted > 0 && p == pages-1 {
			c.text(fmt.Sprintf("Còn %d ngày cũ hơn chưa hiển thị. Dùng /logs <từ ngày> <đến ngày> để xem khoảng nhỏ hơn.", omitted), W/2, c.y-4, regular, 17, cMuted, 0.5)
			c.y += 30
		}
		c.footer("hrmgo · " + d.Now.Format("15:04:05 02/01/2006"))
		b, err := c.finish()
		if err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, nil
}

func lateSub(m int) string {
	if m <= 0 {
		return ""
	}
	return "tổng " + FmtLate(m)
}

func leaveSub(n int) string {
	if n <= 0 {
		return ""
	}
	return fmt.Sprintf("%d ngày nghỉ phép", n)
}

func fmtISO(s string) string {
	if t, err := time.Parse("2006-01-02", s); err == nil {
		return t.Format("02/01/2006")
	}
	return s
}

type tile struct {
	label, value, sub string
	t                 tone
	ic                iconKind
}

// tiles vẽ một hàng ô số liệu.
func (c *canvas) tiles(ts ...tile) {
	const h = 150.0
	gap := 16.0
	w := (cw - gap*float64(len(ts)-1)) / float64(len(ts))
	for i, t := range ts {
		x := pad + float64(i)*(w+gap)
		c.card(x, c.y, w, h)
		c.badge(x+20+18, c.y+20+18, 18, t.t, t.ic, 0)
		c.text(t.label, x+20+46, c.y+20+7, semi, 17, cMuted, 0)
		c.text(t.value, x+20, c.y+66, bold, 44, cText, 0)
		if t.sub != "" {
			c.text(t.sub, x+20, c.y+h-34, regular, 16, cMuted, 0)
		}
	}
	c.y += h + 22
}

func (c *canvas) logTable(rows []logRow) {
	const rh = 60.0
	h := 54 + rh*float64(len(rows)) + 12
	y := c.y
	c.card(pad, y, cw, h)
	cols := []float64{pad + 56, pad + 250, pad + 400}
	c.text("NGÀY", cols[0], y+20, semi, 15, cFaint, 0)
	c.text("VÀO", cols[1], y+20, semi, 15, cFaint, 0)
	c.text("RA", cols[2], y+20, semi, 15, cFaint, 0)
	c.text("GHI CHÚ", W-pad-24, y+20, semi, 15, cFaint, 1)
	for i, r := range rows {
		ry := y + 54 + float64(i)*rh
		if i%2 == 0 {
			c.rrect(pad+10, ry, cw-20, rh-4, 14, rgb(0xF7F8FC))
		}
		cy := ry + (rh-4)/2
		t := tGreen
		note, noteBG, noteFG := "Đúng giờ", tint(cGreen, 0.14), cGreen
		switch r.kind {
		case rkLate:
			t = tAmber
			note, noteBG, noteFG = "Muộn", tint(cRed, 0.12), cRed
			if r.lateMin > 0 {
				note = "Muộn " + FmtLate(r.lateMin)
			}
		case rkMissing:
			t = tRed
			note, noteBG, noteFG = "Thiếu giờ "+r.missing, tint(cAmber, 0.16), cAmber
		case rkLeave:
			t = tBlue
			note, noteBG, noteFG = "Nghỉ phép "+viLeave(r.Leave), tint(cBlue, 0.12), cBlue
		}
		c.dc.SetColor(t.dark)
		c.dc.DrawCircle(pad+32, cy, 7)
		c.dc.Fill()

		day := "--/--"
		wd := ""
		if !r.t.IsZero() {
			day, wd = r.t.Format("02/01"), weekdaysShort[r.t.Weekday()]
		}
		c.text(wd+" "+day, cols[0], cy-14, semi, 23, cText, 0)
		in, out := "—", "—"
		if !blank(r.In) {
			in = hhmmss(r.In)
		}
		if !blank(r.Out) {
			out = hhmmss(r.Out)
		}
		inCol := cText
		if r.kind == rkLate {
			inCol = cRed
		}
		c.text(in, cols[1], cy-14, regular, 23, inCol, 0)
		c.text(out, cols[2], cy-14, regular, 23, cText, 0)

		nw := c.measure(note, semi, 18) + 28
		c.chip(W-pad-24-nw, cy, note, noteBG, noteFG, 18)
	}
	c.y = y + h + 22
}

// ---- Session ----

// SessionCheck vẽ ảnh /session. checkedAt là lúc vừa kiểm tra trực tiếp với HRM.
func SessionCheck(s Session) ([]byte, error) {
	renderMu.Lock()
	defer renderMu.Unlock()
	c, err := newCanvas(1000)
	if err != nil {
		return nil, err
	}
	switch {
	case !s.HasCookie:
		c.header(tAmber, icKey, "Session HRM", "Chưa có cookie", dateVN(s.Now)+" · "+clockOnly(s.Now))
	case !s.Alive:
		c.header(tRed, icSession, "Session HRM", "Đã hết hạn", "Đã kiểm tra trực tiếp với HRM lúc "+clockOnly(s.Now))
	default:
		c.header(tGreen, icSession, "Session HRM", "Còn sống", "Đã kiểm tra trực tiếp với HRM lúc "+clockOnly(s.Now))
	}
	c.sessionStrip(s)

	type kv struct {
		ic   iconKind
		t    tone
		k, v string
	}
	var rows []kv
	if s.HasCookie {
		if s.Alive {
			rows = append(rows, kv{icClock, tBlue, "Giữ session từ", s.Since.Format("15:04:05 02/01/2006")},
				kv{icBolt, tIndigo, "Đã sống được", FmtDur(s.Now.Sub(s.Since))})
		} else if s.ExpiredAt != nil {
			rows = append(rows, kv{icClock, tRed, "Hết hạn lúc", s.ExpiredAt.Format("15:04:05 02/01/2006")},
				kv{icBolt, tIndigo, "Đã sống được", FmtDur(s.ExpiredAt.Sub(s.Since))})
		}
		rows = append(rows, kv{icHeart, tGreen, "Chu kỳ ping", "mỗi " + fmtInterval(s.Interval)})
		if s.LastOK != nil {
			rows = append(rows, kv{icCheck, tGreen, "Ping OK gần nhất", s.LastOK.Format("15:04:05") + " (" + ago(s.Now, *s.LastOK) + ")"})
		}
		if s.LastError != "" {
			rows = append(rows, kv{icWarn, tAmber, "Lỗi gần nhất", s.LastError})
		}
	}
	if len(rows) > 0 {
		const rh = 74.0
		h := rh*float64(len(rows)) + 16
		y := c.y
		c.card(pad, y, cw, h)
		for i, r := range rows {
			cy := y + 8 + rh*float64(i) + rh/2
			c.badge(pad+28+22, cy, 22, r.t, r.ic, 0)
			c.text(r.k, pad+28+64, cy-12, regular, 20, cMuted, 0)
			c.text(truncate(c, r.v, semi, 21, cw-340), W-pad-28, cy-13, semi, 21, cText, 1)
		}
		c.y = y + h + 24
	}
	if !s.Alive && s.Hint != "" && s.HasCookie {
		c.banner(icKey, tAmber, "Cần "+s.Hint)
	}
	c.footer("hrmgo · " + s.Now.Format("15:04:05 02/01/2006"))
	return c.finish()
}

// ---- Trợ giúp và thông báo ----

// Help vẽ danh sách lệnh.
func Help(now time.Time) ([]byte, error) {
	renderMu.Lock()
	defer renderMu.Unlock()
	c, err := newCanvas(1200)
	if err != nil {
		return nil, err
	}
	c.header(tIndigo, icQuestion, "Bot chấm công HRM", "Các lệnh có sẵn", "Gõ lệnh hoặc chọn từ menu của Telegram")
	items := []struct {
		ic         iconKind
		t          tone
		cmd, desc1 string
		desc2      string
	}{
		{icCalendar, tIndigo, "/status", "Chấm công hôm nay", "Giờ vào, muộn bao lâu, đã check-out chưa, máy tính và session"},
		{icLogin, tGreen, "/check_in", "Check-in ngay", "Báo giờ vào và số phút đi muộn so với giờ vào làm"},
		{icLogout, tAmber, "/check_out", "Check-out ngay", "Báo giờ ra và tổng thời gian làm hôm nay"},
		{icList, tBlue, "/logs", "Nhật ký chấm công", "Từ đầu tháng đến nay. /logs 2026-11-01 2026-11-30 để chọn khoảng"},
		{icSession, tGreen, "/session", "Kiểm tra session", "Gọi thử HRM, cho biết còn sống không và khi nào ping tiếp"},
		{icKey, tRed, "/cookie <cookie>", "Đổi cookie HRM", "Dùng khi session hết hạn. Tin chứa cookie được xoá ngay"},
	}
	const rh = 100.0
	h := rh*float64(len(items)) + 16
	y := c.y
	c.card(pad, y, cw, h)
	for i, it := range items {
		cy := y + 8 + rh*float64(i) + rh/2
		if i > 0 {
			c.dc.SetColor(cBorder)
			c.dc.SetLineWidth(1)
			c.dc.DrawLine(pad+28, cy-rh/2, W-pad-28, cy-rh/2)
			c.dc.Stroke()
		}
		c.badge(pad+28+28, cy, 28, it.t, it.ic, 0)
		x := pad + 28 + 76
		wd := c.text(it.cmd, x, cy-34, bold, 24, cText, 0)
		c.text(it.desc1, x+wd+16, cy-31, semi, 19, it.t.dark, 0)
		c.text(truncate(c, it.desc2, regular, 18, cw-150), x, cy+2, regular, 18, cMuted, 0)
	}
	c.y = y + h + 24
	c.footer("hrmgo · " + now.Format("15:04:05 02/01/2006"))
	return c.finish()
}

// AlertData là một thông báo ngắn: lỗi, cảnh báo hoặc xác nhận.
type AlertData struct {
	Tone   string // "ok", "warn", "error", "info"
	Title  string
	Detail string
	Steps  []string // các bước xử lý, đánh số
	Now    time.Time
}

// Alert vẽ ảnh thông báo.
func Alert(a AlertData) ([]byte, error) {
	renderMu.Lock()
	defer renderMu.Unlock()
	c, err := newCanvas(1400)
	if err != nil {
		return nil, err
	}
	t, ic := tBlue, icQuestion
	switch a.Tone {
	case "ok":
		t, ic = tGreen, icCheck
	case "warn":
		t, ic = tAmber, icWarn
	case "error":
		t, ic = tRed, icCross
	}
	title := a.Title
	if c.measure(title, bold, 38) > W-pad-128-pad {
		title = truncate(c, title, bold, 38, W-pad-128-pad)
	}
	c.header(t, ic, "hrmgo", title, dateVN(a.Now)+" · "+clockOnly(a.Now))

	if a.Detail != "" || len(a.Steps) > 0 {
		lines := c.wrap(a.Detail, regular, 22, cw-56)
		if a.Detail == "" {
			lines = nil
		}
		h := 28.0 + float64(len(lines))*34
		if len(a.Steps) > 0 {
			h += 18
			for _, s := range a.Steps {
				h += float64(len(c.wrap(s, regular, 21, cw-56-52)))*32 + 16
			}
		}
		h += 12
		y := c.y
		c.card(pad, y, cw, h)
		ty := y + 24
		for _, l := range lines {
			c.text(l, pad+28, ty, regular, 22, cText, 0)
			ty += 34
		}
		if len(a.Steps) > 0 {
			ty += 18
			for i, s := range a.Steps {
				c.gradient(pad+28, ty-2, 32, 32, 16, t)
				c.text(fmt.Sprint(i+1), pad+28+16, ty+14-9-2, bold, 17, cWhite, 0.5)
				for _, l := range c.wrap(s, regular, 21, cw-56-52) {
					c.text(l, pad+28+52, ty, regular, 21, cText, 0)
					ty += 32
				}
				ty += 16
			}
		}
		c.y = y + h + 24
	}
	c.footer("hrmgo · " + a.Now.Format("15:04:05 02/01/2006"))
	return c.finish()
}

// viLeave đổi "4 hours" của HRM thành "4 giờ".
func viLeave(s string) string {
	r := strings.NewReplacer("hours", "giờ", "hour", "giờ", "days", "ngày", "day", "ngày", "minutes", "phút", "minute", "phút")
	return strings.TrimSpace(r.Replace(strings.TrimSpace(s)))
}

// arrow vẽ mũi tên sang phải dài n, tâm dọc cy (font không có ký tự →).
func (c *canvas) arrow(x, cy, n float64, col color.Color) {
	c.dc.SetColor(col)
	c.dc.SetLineWidth(3)
	c.dc.SetLineCap(gg.LineCapRound)
	c.dc.SetLineJoin(gg.LineJoinRound)
	c.dc.DrawLine(x, cy, x+n, cy)
	c.dc.Stroke()
	c.dc.MoveTo(x+n-9, cy-8)
	c.dc.LineTo(x+n, cy)
	c.dc.LineTo(x+n-9, cy+8)
	c.dc.Stroke()
}

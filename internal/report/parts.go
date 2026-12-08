package report

import (
	"fmt"
	"image/color"
	"strings"
	"time"

	"hrmgo/internal/sysinfo"
)

// Done cho biết đã check-out: có giờ ra, hoặc đã vào mà nút Check-out đã khoá.
func (d Day) Done() bool {
	return !blank(d.Out) || (!blank(d.CheckIn) && !d.CanCheckOut)
}

// Summary là một dòng tóm tắt để làm caption ảnh (cũng đọc được khi không mở ảnh).
func (d Day) Summary() string {
	var parts []string
	switch {
	case blank(d.CheckIn):
		parts = append(parts, "Chưa check-in")
	case d.Late.Known && d.Late.Late:
		parts = append(parts, fmt.Sprintf("Check-in %s, muộn %s", hhmmss(d.CheckIn), FmtLate(d.Late.Minutes)))
	case d.Late.Known:
		parts = append(parts, fmt.Sprintf("Check-in %s, đúng giờ", hhmmss(d.CheckIn)))
	default:
		parts = append(parts, "Check-in "+hhmmss(d.CheckIn))
	}
	switch {
	case d.Done() && !blank(d.Out):
		parts = append(parts, "Check-out "+hhmmss(d.Out))
	case d.Done():
		parts = append(parts, "Đã check-out")
	case !blank(d.CheckIn):
		parts = append(parts, "Chưa check-out")
	}
	return strings.Join(parts, " · ")
}

// header vẽ dải tiêu đề: biểu tượng lớn, tiêu đề, một dòng nhấn mạnh và một dòng ngày giờ.
func (c *canvas) header(t tone, ic iconKind, title, strong, line string) {
	const h = 176.0
	c.hero(h, t)
	cy := h / 2
	c.dc.SetColor(color.NRGBA{255, 255, 255, 46})
	c.dc.DrawCircle(pad+52, cy, 52)
	c.dc.Fill()
	c.dc.SetColor(color.NRGBA{255, 255, 255, 60})
	c.dc.DrawCircle(pad+52, cy, 40)
	c.dc.Fill()
	c.icon(ic, pad+52, cy, 40, cWhite, 0)
	x := pad + 128
	c.text(title, x, 34, semi, 22, color.NRGBA{255, 255, 255, 220}, 0)
	c.text(strong, x, 66, bold, 38, cWhite, 0)
	c.text(line, x, 118, regular, 21, color.NRGBA{255, 255, 255, 210}, 0)
	c.y = h + 28
}

// banner vẽ thanh thông báo nhỏ (nghỉ phép, ngày lễ...).
func (c *canvas) banner(ic iconKind, t tone, text string) {
	const h = 64.0
	c.rrect(pad, c.y, cw, h, 18, tint(t.dark, 0.1))
	c.badge(pad+36, c.y+h/2, 20, t, ic, 0)
	c.text(text, pad+72, c.y+h/2-12, semi, 22, t.dark, 0)
	c.y += h + 20
}

// pair vẽ hai ô Check-in và Check-out cạnh nhau.
func (c *canvas) pair(d Day) {
	w := (cw - 24) / 2
	const h = 250.0
	y := c.y
	c.checkInCard(pad, y, w, h, d)
	c.checkOutCard(pad+w+24, y, w, h, d)
	c.y = y + h + 24
}

func (c *canvas) checkInCard(x, y, w, h float64, d Day) {
	c.card(x, y, w, h)
	has := !blank(d.CheckIn)
	t := tGray
	if has {
		t = tGreen
		if d.Late.Known && d.Late.Late {
			t = tAmber
		}
	}
	c.badge(x+24+28, y+24+28, 28, t, icLogin, 0)
	c.text("Check-in", x+24+72, y+24+14, semi, 26, cText, 0)

	big, col := "--:--:--", color.RGBA(cFaint)
	if has {
		big, col = hhmmss(d.CheckIn), cText
	}
	c.text(big, x+24, y+92, bold, 56, col, 0)

	cy := y + h - 78
	switch {
	case !has && d.CanCheckIn:
		c.chip(x+24, cy, "Chưa check-in", tint(cAmber, 0.14), cAmber, 20)
	case !has:
		c.chip(x+24, cy, "Chưa có giờ vào", tint(cGray, 0.14), cGray, 20)
	case d.Late.Known && d.Late.Late:
		c.chip(x+24, cy, "Muộn "+FmtLate(d.Late.Minutes), tint(cRed, 0.12), cRed, 22)
	case d.Late.Known && d.Late.Excused:
		c.chip(x+24, cy, "Đúng giờ (được miễn)", tint(cGreen, 0.14), cGreen, 20)
	case d.Late.Known:
		c.chip(x+24, cy, "Đúng giờ", tint(cGreen, 0.14), cGreen, 22)
	default:
		c.chip(x+24, cy, "Chưa cài giờ vào làm", tint(cGray, 0.14), cGray, 20)
	}

	sub := "Giờ vào làm: " + orDash(d.WorkStart)
	if d.Late.Known && d.Late.Excused {
		sub += " (được miễn do nghỉ phép/lễ)"
	}
	if blank(d.WorkStart) {
		sub = "Đặt giờ vào làm trong Cài đặt để tính đi muộn"
	}
	c.text(sub, x+24, y+h-42, regular, 18, cMuted, 0)
}

func (c *canvas) checkOutCard(x, y, w, h float64, d Day) {
	c.card(x, y, w, h)
	in := !blank(d.CheckIn)
	done := d.Done()
	t := tGray
	switch {
	case done:
		t = tGreen
	case in:
		t = tAmber
	}
	c.badge(x+24+28, y+24+28, 28, t, icLogout, 0)
	c.text("Check-out", x+24+72, y+24+14, semi, 26, cText, 0)

	big, col := "--:--:--", color.RGBA(cFaint)
	if !blank(d.Out) {
		big, col = hhmmss(d.Out), cText
	}
	c.text(big, x+24, y+92, bold, 56, col, 0)

	cy := y + h - 78
	switch {
	case done:
		c.chip(x+24, cy, "Đã check-out", tint(cGreen, 0.14), cGreen, 22)
	case in:
		c.chip(x+24, cy, "Chưa check-out", tint(cAmber, 0.14), cAmber, 22)
	default:
		c.chip(x+24, cy, "Chưa check-in", tint(cGray, 0.14), cGray, 20)
	}

	sub := "Chưa có giờ làm"
	if wk, ok := d.Worked(); ok {
		if done {
			sub = "Tổng thời gian: " + FmtDur(wk)
		} else {
			sub = "Đã làm: " + FmtDur(wk)
		}
	} else if done && blank(d.Out) {
		sub = "Không đọc được giờ ra từ HRM"
	}
	c.text(sub, x+24, y+h-42, regular, 18, cMuted, 0)
}

func orDash(s string) string {
	if blank(s) {
		return "-"
	}
	return s
}

// loadTone chọn màu theo mức tải: từ 90% đỏ, từ 70% vàng.
func loadTone(p float64) tone {
	switch {
	case p >= 90:
		return tRed
	case p >= 70:
		return tAmber
	default:
		return tGreen
	}
}

// monitor vẽ ô CPU, RAM, pin của máy chạy hrmgo.
func (c *canvas) monitor(m *sysinfo.Info) {
	const h = 238.0
	y := c.y
	c.card(pad, y, cw, h)
	c.text("Máy tính chạy hrmgo", pad+28, y+22, semi, 22, cText, 0)
	colW := (cw - 56) / 3
	top := y + 70

	col := func(i int, ic iconKind, arg float64, label string, pct float64, t tone, value, sub string) {
		x := pad + 28 + float64(i)*colW
		c.badge(x+22, top+22, 22, t, ic, arg)
		c.text(label, x+54, top+10, semi, 20, cMuted, 0)
		c.text(value, x, top+50, bold, 42, cText, 0)
		c.bar(x, top+106, colW-28, 12, pct/100, t)
		c.text(sub, x, top+126, regular, 17, cMuted, 0)
	}

	col(0, icCPU, 0, "CPU", m.CPUPercent, loadTone(m.CPUPercent), fmt.Sprintf("%.0f%%", m.CPUPercent), loadText(m.CPUPercent))
	const gb = 1024 * 1024 * 1024
	col(1, icRAM, 0, "RAM", m.MemPercent, loadTone(m.MemPercent), fmt.Sprintf("%.0f%%", m.MemPercent),
		fmt.Sprintf("%.1f / %.1f GB", float64(m.MemUsed)/gb, float64(m.MemTotal)/gb))
	if b := m.Battery; b != nil {
		t := tGreen
		if !b.PluggedIn && b.Percent <= 15 {
			t = tRed
		} else if !b.PluggedIn && b.Percent <= 30 {
			t = tAmber
		}
		arg := float64(b.Percent) / 100
		sub := "Đang dùng pin"
		if b.Charging {
			arg, sub = -arg, "Đang sạc"
		} else if b.PluggedIn {
			sub = "Đã cắm sạc"
		}
		col(2, icBattery, arg, "Pin", float64(b.Percent), t, fmt.Sprintf("%d%%", b.Percent), sub)
	} else {
		col(2, icBattery, 0, "Pin", 0, tGray, "—", "Máy không có pin")
	}
	c.y = y + h + 24
}

func loadText(p float64) string {
	switch {
	case p >= 90:
		return "Tải rất cao"
	case p >= 70:
		return "Tải cao"
	default:
		return "Bình thường"
	}
}

func fmtInterval(s string) string {
	d, err := time.ParseDuration(s)
	if err != nil || d <= 0 {
		return s
	}
	return FmtDur(d)
}

func ago(now time.Time, t time.Time) string {
	d := now.Sub(t)
	if d < 0 {
		d = 0
	}
	return FmtDur(d) + " trước"
}

// sessionStrip vẽ ô trạng thái session HRM, có đếm ngược tới lần ping tiếp theo.
func (c *canvas) sessionStrip(s Session) {
	const h = 150.0
	y := c.y
	c.card(pad, y, cw, h)
	t, title := tGreen, "Session HRM đang hoạt động"
	lines := []string{}
	switch {
	case !s.HasCookie:
		t, title = tAmber, "Chưa có cookie HRM"
		lines = append(lines, "Gửi /cookie <cookie> hoặc nhập trên trang web")
	case !s.Alive:
		t, title = tRed, "Session HRM đã hết hạn"
		if s.ExpiredAt != nil {
			lines = append(lines, "Hết hạn lúc "+s.ExpiredAt.Format("15:04:05 02/01"))
		}
		if s.Hint != "" {
			lines = append(lines, "Cần "+s.Hint)
		}
	default:
		l := "Ping mỗi " + fmtInterval(s.Interval)
		if s.LastOK != nil {
			l += " · gần nhất " + s.LastOK.Format("15:04:05") + " (" + ago(s.Now, *s.LastOK) + ")"
		}
		lines = append(lines, l)
		if s.LastError != "" {
			lines = append(lines, "Lỗi gần nhất: "+s.LastError)
		}
	}
	c.badge(pad+28+30, y+h/2, 30, t, icSession, 0)
	c.text(title, pad+28+80, y+34, semi, 24, cText, 0)
	for i, l := range lines {
		col := cMuted
		if strings.HasPrefix(l, "Lỗi") {
			col = cRed
		}
		c.text(truncate(c, l, regular, 17, cw-260), pad+28+80, y+72+float64(i)*26, regular, 17, col, 0)
	}

	if s.Alive && s.NextPing != nil {
		rem := s.NextPing.Sub(s.Now)
		big, sub := "", "ping tiếp theo"
		if rem <= 0 {
			big, sub = "...", "đang ping"
		} else {
			big = clockMS(rem)
		}
		c.text(big, W-pad-28, y+28, bold, 40, cGreen, 1)
		c.text(sub, W-pad-28, y+80, regular, 17, cMuted, 1)
		if iv, err := time.ParseDuration(s.Interval); err == nil && iv > 0 {
			frac := 1 - float64(rem)/float64(iv)
			c.bar(pad+28, y+h-26, cw-56, 8, frac, tGreen)
		}
	}
	c.y = y + h + 24
}

func clockMS(d time.Duration) string {
	s := int(d.Round(time.Second).Seconds())
	if s >= 3600 {
		return fmt.Sprintf("%d:%02d:%02d", s/3600, s%3600/60, s%60)
	}
	return fmt.Sprintf("%d:%02d", s/60, s%60)
}

// truncate cắt chuỗi bằng dấu ba chấm cho vừa maxW.
func truncate(c *canvas, s string, w weight, size, maxW float64) string {
	if c.measure(s, w, size) <= maxW {
		return s
	}
	r := []rune(s)
	for len(r) > 1 && c.measure(string(r)+"…", w, size) > maxW {
		r = r[:len(r)-1]
	}
	return string(r) + "…"
}

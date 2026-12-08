package report

import (
	"image/color"
	"math"
	"strings"

	"github.com/fogleman/gg"
)

type iconKind int

const (
	icCheck iconKind = iota
	icCross
	icClock
	icLogin
	icLogout
	icCPU
	icRAM
	icBattery
	icHeart
	icWarn
	icCalendar
	icList
	icQuestion
	icKey
	icBolt
	icUser
	icSession
	icSun
)

// icon vẽ biểu tượng nét trắng trong hình vuông cạnh khoảng 1.3r quanh tâm (cx, cy).
// arg dùng riêng cho từng loại: pin là phần trăm (0..1, âm = đang sạc), còn lại bỏ qua.
func (c *canvas) icon(k iconKind, cx, cy, r float64, col color.Color, arg float64) {
	dc := c.dc
	u := r * 0.55 // đơn vị cơ sở
	dc.SetColor(col)
	dc.SetLineCap(gg.LineCapRound)
	dc.SetLineJoin(gg.LineJoinRound)
	lw := math.Max(2.2, r*0.13)
	dc.SetLineWidth(lw)
	line := func(x1, y1, x2, y2 float64) { dc.DrawLine(cx+x1*u, cy+y1*u, cx+x2*u, cy+y2*u); dc.Stroke() }

	switch k {
	case icCheck:
		dc.SetLineWidth(lw * 1.5)
		dc.MoveTo(cx-0.8*u, cy+0.05*u)
		dc.LineTo(cx-0.2*u, cy+0.65*u)
		dc.LineTo(cx+0.85*u, cy-0.6*u)
		dc.Stroke()
	case icCross:
		dc.SetLineWidth(lw * 1.5)
		line(-0.7, -0.7, 0.7, 0.7)
		line(0.7, -0.7, -0.7, 0.7)
	case icClock:
		dc.DrawCircle(cx, cy, 1.05*u)
		dc.Stroke()
		line(0, 0, 0, -0.65)
		line(0, 0, 0.5, 0.3)
	case icLogin, icLogout:
		// khung "]" hoặc "[" và mũi tên đi vào hoặc đi ra
		if k == icLogin {
			dc.MoveTo(cx+0.1*u, cy-1.0*u)
			dc.LineTo(cx+1.0*u, cy-1.0*u)
			dc.LineTo(cx+1.0*u, cy+1.0*u)
			dc.LineTo(cx+0.1*u, cy+1.0*u)
			dc.Stroke()
			line(-1.0, 0, 0.5, 0)
			dc.MoveTo(cx+0.0*u, cy-0.5*u)
			dc.LineTo(cx+0.55*u, cy)
			dc.LineTo(cx+0.0*u, cy+0.5*u)
			dc.Stroke()
		} else {
			dc.MoveTo(cx-0.1*u, cy-1.0*u)
			dc.LineTo(cx-1.0*u, cy-1.0*u)
			dc.LineTo(cx-1.0*u, cy+1.0*u)
			dc.LineTo(cx-0.1*u, cy+1.0*u)
			dc.Stroke()
			line(-0.3, 0, 1.0, 0)
			dc.MoveTo(cx+0.45*u, cy-0.5*u)
			dc.LineTo(cx+1.0*u, cy)
			dc.LineTo(cx+0.45*u, cy+0.5*u)
			dc.Stroke()
		}
	case icCPU:
		dc.DrawRoundedRectangle(cx-0.7*u, cy-0.7*u, 1.4*u, 1.4*u, 0.2*u)
		dc.Stroke()
		dc.DrawRectangle(cx-0.28*u, cy-0.28*u, 0.56*u, 0.56*u)
		dc.Fill()
		for _, p := range []float64{-0.35, 0.35} {
			line(p, -0.7, p, -1.1)
			line(p, 0.7, p, 1.1)
			line(-0.7, p, -1.1, p)
			line(0.7, p, 1.1, p)
		}
	case icRAM:
		dc.DrawRoundedRectangle(cx-1.15*u, cy-0.55*u, 2.3*u, 1.1*u, 0.15*u)
		dc.Stroke()
		for _, p := range []float64{-0.65, -0.1, 0.45} {
			dc.DrawRectangle(cx+p*u, cy-0.25*u, 0.38*u, 0.5*u)
			dc.Fill()
		}
		for _, p := range []float64{-0.8, -0.4, 0, 0.4, 0.8} {
			line(p, 0.55, p, 0.95)
		}
	case icBattery:
		dc.DrawRoundedRectangle(cx-1.15*u, cy-0.6*u, 2.1*u, 1.2*u, 0.2*u)
		dc.Stroke()
		dc.DrawRectangle(cx+0.95*u, cy-0.25*u, 0.2*u, 0.5*u)
		dc.Fill()
		frac := math.Min(1, math.Abs(arg))
		if frac > 0 {
			dc.DrawRoundedRectangle(cx-1.0*u, cy-0.45*u, 1.8*u*frac, 0.9*u, 0.1*u)
			dc.Fill()
		}
		if arg < 0 { // đang sạc: tia chớp tối màu đè lên phần đầy
			dc.SetColor(color.NRGBA{30, 30, 30, 200})
			dc.MoveTo(cx+0.1*u, cy-0.55*u)
			dc.LineTo(cx-0.4*u, cy+0.1*u)
			dc.LineTo(cx, cy+0.1*u)
			dc.LineTo(cx-0.1*u, cy+0.55*u)
			dc.LineTo(cx+0.4*u, cy-0.1*u)
			dc.LineTo(cx, cy-0.1*u)
			dc.ClosePath()
			dc.Fill()
		}
	case icHeart:
		heart(c, cx, cy-0.05*u, 1.15*u)
		dc.Fill()
	case icWarn:
		dc.MoveTo(cx, cy-1.05*u)
		dc.LineTo(cx+1.1*u, cy+0.85*u)
		dc.LineTo(cx-1.1*u, cy+0.85*u)
		dc.ClosePath()
		dc.Stroke()
		line(0, -0.35, 0, 0.25)
		dc.DrawCircle(cx, cy+0.58*u, lw*0.55)
		dc.Fill()
	case icCalendar:
		dc.DrawRoundedRectangle(cx-1.0*u, cy-0.85*u, 2.0*u, 1.9*u, 0.25*u)
		dc.Stroke()
		line(-1.0, -0.3, 1.0, -0.3)
		line(-0.45, -1.15, -0.45, -0.6)
		line(0.45, -1.15, 0.45, -0.6)
		for i := 0; i < 3; i++ {
			for j := 0; j < 2; j++ {
				dc.DrawCircle(cx+(float64(i)-1)*0.55*u, cy+(0.15+float64(j)*0.5)*u, lw*0.4)
				dc.Fill()
			}
		}
	case icList:
		for i := -1; i <= 1; i++ {
			dc.DrawCircle(cx-0.85*u, cy+float64(i)*0.6*u, lw*0.5)
			dc.Fill()
			line(-0.4, float64(i)*0.6, 1.0, float64(i)*0.6)
		}
	case icQuestion:
		dc.SetFontFace(face(bold, r*1.35))
		dc.DrawStringAnchored("?", cx, cy+r*0.05, 0.5, 0.35)
	case icKey:
		dc.DrawCircle(cx-0.5*u, cy-0.1*u, 0.55*u)
		dc.Stroke()
		line(-0.05, 0.25, 1.0, 1.0)
		line(0.5, 0.65, 0.2, 0.95)
		line(0.8, 0.85, 0.55, 1.1)
	case icBolt:
		dc.MoveTo(cx+0.25*u, cy-1.1*u)
		dc.LineTo(cx-0.6*u, cy+0.15*u)
		dc.LineTo(cx, cy+0.15*u)
		dc.LineTo(cx-0.25*u, cy+1.1*u)
		dc.LineTo(cx+0.6*u, cy-0.2*u)
		dc.LineTo(cx, cy-0.2*u)
		dc.ClosePath()
		dc.Fill()
	case icUser:
		dc.DrawCircle(cx, cy-0.4*u, 0.5*u)
		dc.Fill()
		dc.DrawEllipticalArc(cx, cy+1.0*u, 0.95*u, 0.9*u, math.Pi, 2*math.Pi)
		dc.Fill()
	case icSession:
		// trái tim có đường điện tâm đồ cắt ngang
		heart(c, cx, cy-0.1*u, 1.15*u)
		dc.Fill()
		dc.SetColor(color.NRGBA{30, 30, 30, 120})
		dc.SetLineWidth(lw * 0.9)
		dc.MoveTo(cx-1.0*u, cy+0.05*u)
		dc.LineTo(cx-0.4*u, cy+0.05*u)
		dc.LineTo(cx-0.15*u, cy-0.45*u)
		dc.LineTo(cx+0.2*u, cy+0.55*u)
		dc.LineTo(cx+0.4*u, cy+0.05*u)
		dc.LineTo(cx+1.0*u, cy+0.05*u)
		dc.Stroke()
	case icSun:
		dc.DrawCircle(cx, cy, 0.5*u)
		dc.Fill()
		for i := 0; i < 8; i++ {
			a := float64(i) * math.Pi / 4
			dc.DrawLine(cx+math.Cos(a)*0.85*u, cy+math.Sin(a)*0.85*u, cx+math.Cos(a)*1.15*u, cy+math.Sin(a)*1.15*u)
			dc.Stroke()
		}
	}
}

// heart dựng đường viền trái tim rộng khoảng 2s quanh (cx, cy).
func heart(c *canvas, cx, cy, s float64) {
	dc := c.dc
	dc.MoveTo(cx, cy+s*0.85)
	dc.CubicTo(cx-s*1.3, cy+s*0.05, cx-s*1.0, cy-s*0.95, cx-s*0.45, cy-s*0.8)
	dc.CubicTo(cx-s*0.15, cy-s*0.72, cx, cy-s*0.45, cx, cy-s*0.3)
	dc.CubicTo(cx, cy-s*0.45, cx+s*0.15, cy-s*0.72, cx+s*0.45, cy-s*0.8)
	dc.CubicTo(cx+s*1.0, cy-s*0.95, cx+s*1.3, cy+s*0.05, cx, cy+s*0.85)
	dc.ClosePath()
}

func splitLines(s string) []string { return strings.Split(s, "\n") }
func fields(s string) []string     { return strings.Fields(s) }

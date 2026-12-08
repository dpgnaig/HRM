// Package report vẽ ảnh PNG báo cáo (trạng thái chấm công, kết quả check-in/out, nhật ký, session...) để gửi qua Telegram.
// Mọi thứ được vẽ bằng code: bố cục, thanh tiến độ, biểu tượng. Chỉ dùng font Be Vietnam Pro (OFL) nhúng sẵn để có đủ dấu tiếng Việt.
package report

import (
	"bytes"
	_ "embed"
	"errors"
	"image"
	"image/color"
	"image/png"
	"math"
	"sync"

	"github.com/fogleman/gg"
	"github.com/golang/freetype/truetype"
	"golang.org/x/image/font"
)

//go:embed fonts/BeVietnamPro-Regular.ttf
var regularTTF []byte

//go:embed fonts/BeVietnamPro-SemiBold.ttf
var semiTTF []byte

//go:embed fonts/BeVietnamPro-Bold.ttf
var boldTTF []byte

// Kích thước ảnh (pixel). Telegram nén ảnh về tối đa 1280 cạnh dài nên 960 rộng vẫn sắc nét.
const (
	W   = 960
	pad = 36.0
	cw  = W - 2*pad // bề rộng vùng nội dung
)

type weight int

const (
	regular weight = iota
	semi
	bold
)

type faceKey struct {
	w    weight
	size float64
}

var (
	fontOnce sync.Once
	fonts    [3]*truetype.Font
	fontErr  error
	faces    = map[faceKey]font.Face{}

	// renderMu tuần tự hoá việc vẽ: font.Face của freetype không an toàn khi dùng song song.
	renderMu sync.Mutex
)

func loadFonts() error {
	fontOnce.Do(func() {
		for i, b := range [][]byte{regularTTF, semiTTF, boldTTF} {
			f, err := truetype.Parse(b)
			if err != nil {
				fontErr = err
				return
			}
			fonts[i] = f
		}
	})
	return fontErr
}

func face(w weight, size float64) font.Face {
	k := faceKey{w, size}
	if f, ok := faces[k]; ok {
		return f
	}
	f := truetype.NewFace(fonts[w], &truetype.Options{Size: size, DPI: 72})
	faces[k] = f
	return f
}

// Bảng màu.
var (
	cBG      = rgb(0xF3F5FA)
	cCard    = rgb(0xFFFFFF)
	cBorder  = rgb(0xE5E7EB)
	cText    = rgb(0x1F2937)
	cMuted   = rgb(0x6B7280)
	cFaint   = rgb(0x9CA3AF)
	cTrack   = rgb(0xE5E7EB)
	cIndigo  = rgb(0x4F46E5)
	cIndigo2 = rgb(0x7C3AED)
	cGreen   = rgb(0x16A34A)
	cGreen2  = rgb(0x22C55E)
	cAmber   = rgb(0xD97706)
	cAmber2  = rgb(0xF59E0B)
	cRed     = rgb(0xDC2626)
	cRed2    = rgb(0xF87171)
	cBlue    = rgb(0x2563EB)
	cBlue2   = rgb(0x38BDF8)
	cGray    = rgb(0x6B7280)
	cGray2   = rgb(0x9CA3AF)
	cWhite   = rgb(0xFFFFFF)
)

func rgb(h uint32) color.RGBA { return color.RGBA{uint8(h >> 16), uint8(h >> 8), uint8(h), 255} }

// tint pha màu c với trắng theo t (0 = trắng, 1 = c), để làm nền nhạt cho chip và ô.
func tint(c color.RGBA, t float64) color.RGBA {
	mix := func(v uint8) uint8 { return uint8(255 - (255-float64(v))*t) }
	return color.RGBA{mix(c.R), mix(c.G), mix(c.B), 255}
}

// tone là một cặp màu đậm và sáng dùng cho gradient của một sắc thái.
type tone struct{ dark, light color.RGBA }

var (
	tGreen  = tone{cGreen, cGreen2}
	tAmber  = tone{cAmber, cAmber2}
	tRed    = tone{cRed, cRed2}
	tBlue   = tone{cBlue, cBlue2}
	tIndigo = tone{cIndigo, cIndigo2}
	tGray   = tone{cGray, cGray2}
)

type canvas struct {
	dc *gg.Context
	h  int
	y  float64 // con trỏ dọc: mép trên của phần tử kế tiếp
}

// newCanvas tạo canvas đủ cao (maxH); finish sẽ cắt về chiều cao thật.
func newCanvas(maxH int) (*canvas, error) {
	if err := loadFonts(); err != nil {
		return nil, err
	}
	dc := gg.NewContext(W, maxH)
	dc.SetColor(cBG)
	dc.Clear()
	return &canvas{dc: dc, h: maxH}, nil
}

func (c *canvas) finish() ([]byte, error) {
	h := int(math.Ceil(c.y + pad))
	if h > c.h {
		return nil, errors.New("report: nội dung vượt quá chiều cao canvas")
	}
	img, ok := c.dc.Image().(*image.RGBA)
	if !ok {
		return nil, errors.New("report: canvas không phải RGBA")
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img.SubImage(image.Rect(0, 0, W, h))); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

// ---- hình cơ bản ----

func (c *canvas) rrect(x, y, w, h, r float64, fill color.Color) {
	c.dc.SetColor(fill)
	c.dc.DrawRoundedRectangle(x, y, w, h, r)
	c.dc.Fill()
}

func (c *canvas) gradient(x, y, w, h, r float64, t tone) {
	g := gg.NewLinearGradient(x, y, x+w, y+h)
	g.AddColorStop(0, t.dark)
	g.AddColorStop(1, t.light)
	c.dc.SetFillStyle(g)
	c.dc.DrawRoundedRectangle(x, y, w, h, r)
	c.dc.Fill()
}

// card vẽ ô trắng bo góc có bóng đổ nhẹ.
func (c *canvas) card(x, y, w, h float64) {
	for i := 3; i >= 1; i-- {
		c.rrect(x-float64(i), y+float64(i)*2, w+float64(i)*2, h, 24, color.NRGBA{0, 0, 0, uint8(6 + (3-i)*2)})
	}
	c.rrect(x, y, w, h, 22, cCard)
	c.dc.SetColor(cBorder)
	c.dc.SetLineWidth(1)
	c.dc.DrawRoundedRectangle(x+0.5, y+0.5, w-1, h-1, 22)
	c.dc.Stroke()
}

// text vẽ chuỗi với mép trái (ax=0), giữa (0.5) hoặc phải (1) tại x. top là mép trên của dòng chữ. Trả về bề rộng.
func (c *canvas) text(s string, x, top float64, w weight, size float64, col color.Color, ax float64) float64 {
	c.dc.SetFontFace(face(w, size))
	c.dc.SetColor(col)
	tw, _ := c.dc.MeasureString(s)
	c.dc.DrawString(s, x-ax*tw, top+size*0.86)
	return tw
}

func (c *canvas) measure(s string, w weight, size float64) float64 {
	c.dc.SetFontFace(face(w, size))
	tw, _ := c.dc.MeasureString(s)
	return tw
}

// wrap ngắt chuỗi thành các dòng không vượt maxW.
func (c *canvas) wrap(s string, w weight, size, maxW float64) []string {
	c.dc.SetFontFace(face(w, size))
	var lines []string
	for _, para := range splitLines(s) {
		words := fields(para)
		cur := ""
		for _, wd := range words {
			try := wd
			if cur != "" {
				try = cur + " " + wd
			}
			if tw, _ := c.dc.MeasureString(try); tw > maxW && cur != "" {
				lines = append(lines, cur)
				cur = wd
			} else {
				cur = try
			}
		}
		lines = append(lines, cur)
	}
	return lines
}

// chip vẽ viên thuốc chứa chữ với tâm dọc cy, bắt đầu từ x. Trả về bề rộng.
func (c *canvas) chip(x, cy float64, s string, bg, fg color.RGBA, size float64) float64 {
	tw := c.measure(s, semi, size)
	h := size + 16
	w := tw + 28
	c.rrect(x, cy-h/2, w, h, h/2, bg)
	c.text(s, x+14, cy-size/2-1, semi, size, fg, 0)
	return w
}

func (c *canvas) bar(x, y, w, h, frac float64, t tone) {
	c.rrect(x, y, w, h, h/2, cTrack)
	frac = math.Max(0, math.Min(1, frac))
	if frac <= 0 {
		return
	}
	fw := math.Max(h, w*frac)
	c.gradient(x, y, fw, h, h/2, t)
}

// badge vẽ hình tròn gradient có biểu tượng trắng bên trong.
func (c *canvas) badge(cx, cy, r float64, t tone, kind iconKind, arg float64) {
	c.dc.SetColor(color.NRGBA{0, 0, 0, 22})
	c.dc.DrawCircle(cx, cy+3, r+1)
	c.dc.Fill()
	g := gg.NewLinearGradient(cx-r, cy-r, cx+r, cy+r)
	g.AddColorStop(0, t.light)
	g.AddColorStop(1, t.dark)
	c.dc.SetFillStyle(g)
	c.dc.DrawCircle(cx, cy, r)
	c.dc.Fill()
	// vệt sáng phía trên cho có khối
	c.dc.SetColor(color.NRGBA{255, 255, 255, 40})
	c.dc.DrawEllipse(cx, cy-r*0.45, r*0.72, r*0.42)
	c.dc.Fill()
	c.icon(kind, cx, cy, r*1.0, cWhite, arg)
}

// hero vẽ dải tiêu đề toàn chiều rộng có gradient và hoạ tiết tròn mờ. Trả về mép dưới.
func (c *canvas) hero(h float64, t tone) float64 {
	g := gg.NewLinearGradient(0, 0, W, h)
	g.AddColorStop(0, t.dark)
	g.AddColorStop(1, t.light)
	c.dc.SetFillStyle(g)
	c.dc.DrawRectangle(0, 0, W, h)
	c.dc.Fill()
	// các vòng tròn mờ làm nền, cắt theo dải để không tràn ra ngoài
	c.dc.DrawRectangle(0, 0, W, h)
	c.dc.Clip()
	for _, d := range [][3]float64{{W - 90, 30, 120}, {W - 250, h - 10, 70}, {W - 40, h - 20, 50}, {620, 20, 34}} {
		c.dc.SetColor(color.NRGBA{255, 255, 255, 22})
		c.dc.DrawCircle(d[0], d[1], d[2])
		c.dc.Fill()
	}
	c.dc.ResetClip()
	return h
}

// footer ghi dòng nhỏ ở cuối ảnh.
func (c *canvas) footer(s string) {
	c.text(s, W/2, c.y+4, regular, 16, cFaint, 0.5)
	c.y += 28
}

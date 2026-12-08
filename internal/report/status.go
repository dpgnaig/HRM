package report

import (
	"fmt"

	"hrmgo/internal/sysinfo"
)

// Status vẽ báo cáo /status: chấm công hôm nay (giờ vào, muộn bao lâu, đã ra chưa), máy tính và session.
// m có thể nil khi không đọc được thông tin máy.
func Status(d Day, m *sysinfo.Info, s Session) ([]byte, error) {
	renderMu.Lock()
	defer renderMu.Unlock()
	c, err := newCanvas(1300)
	if err != nil {
		return nil, err
	}
	name := d.Name
	if name == "" {
		name = "Bạn"
	}
	c.header(tIndigo, icCalendar, "Trạng thái chấm công", name, dateVN(d.Now)+" · "+clockOnly(d.Now))
	if d.Note != "" {
		c.banner(icCalendar, tBlue, d.Note)
	}
	c.pair(d)
	if m != nil {
		c.monitor(m)
	}
	c.sessionStrip(s)
	c.footer(fmt.Sprintf("hrmgo · tạo lúc %s", d.Now.Format("15:04:05 02/01/2006")))
	return c.finish()
}

package remote

import (
	"encoding/json"
	"time"

	"hrmgo/internal/app"
)

// execScheduleSave tạo hoặc cập nhật một lịch theo lệnh từ trang từ xa. Dữ liệu được kiểm tra lại đầy đủ
// ở app.SaveSchedule, không tin phần kiểm tra của trang.
func (a *Agent) execScheduleSave(c Command, res Result) Result {
	var in app.ScheduleInput
	if err := json.Unmarshal(c.Payload, &in); err != nil {
		res.Message = "Nội dung lịch không đọc được"
		return res
	}
	sc, created, err := a.svc.SaveSchedule(in, time.Now())
	if err != nil {
		res.Message = friendly(err)
		return res
	}
	verb := "Đã cập nhật"
	if created {
		verb = "Đã tạo"
	}
	res.OK, res.Message = true, verb+" lịch "+sc.Label()+" "+sc.Time+" ("+sc.DaysText()+")"
	a.svc.Audit("system", "%s từ trang điều khiển từ xa", res.Message)
	a.svc.Notify("🌐 " + res.Message + " (từ trang điều khiển từ xa)")
	return res
}

// execScheduleDelete xoá một lịch theo lệnh từ trang từ xa.
func (a *Agent) execScheduleDelete(c Command, res Result) Result {
	var in struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(c.Payload, &in); err != nil || in.ID == "" {
		res.Message = "Nội dung lệnh không đọc được"
		return res
	}
	sc, err := a.svc.DeleteSchedule(in.ID)
	if err != nil {
		res.Message = friendly(err)
		return res
	}
	res.OK, res.Message = true, "Đã xoá lịch "+sc.Label()+" "+sc.Time+" ("+sc.DaysText()+")"
	a.svc.Audit("system", "%s từ trang điều khiển từ xa", res.Message)
	a.svc.Notify("🌐 " + res.Message + " (từ trang điều khiển từ xa)")
	return res
}

package app

import (
	"fmt"
	"strings"
	"time"

	"hrmgo/internal/hrm"
	"hrmgo/internal/report"
)

func approved(l hrm.Leave) bool { return strings.EqualFold(strings.TrimSpace(l.Status), "approved") }

func blank(s string) bool { s = strings.TrimSpace(s); return s == "" || s == "-" }

// Day ghép chấm công hôm nay từ trạng thái nút, nhật ký (giờ ra), đơn nghỉ phép và ngày lễ.
// Phần lấy thêm này chỉ là bổ sung: lỗi thì bỏ qua, kết quả vẫn có giờ vào từ trạng thái.
// Dùng chung cho ảnh báo cáo Telegram và dữ liệu trang điều khiển từ xa.
func (s *Service) Day(st *hrm.Status, now time.Time) report.Day {
	today := now.Format("2006-01-02")
	d := report.Day{
		Now: now, CheckIn: st.CheckInTime, CanCheckIn: st.CanCheckIn, CanCheckOut: st.CanCheckOut,
		WorkStart: s.State().WorkStart,
	}
	if es, err := s.Logs(today, today); err == nil {
		for _, e := range es {
			if hrm.NormalizeDate(e.Date) != today {
				continue
			}
			if !blank(e.Out) {
				d.Out = e.Out
			}
			if blank(d.CheckIn) && !blank(e.In) {
				d.CheckIn = e.In
			}
			d.StatusIn, d.StatusOut = e.StatusIn, e.StatusOut
		}
	}

	var notes []string
	effective := ""
	start, hasStart := report.ClockMinutes(d.WorkStart)
	if ls, err := s.Leaves(today, today); err == nil {
		for _, l := range ls {
			if !approved(l) || len(l.Start) < 16 || len(l.End) < 16 {
				continue
			}
			sd, ed := l.Start[:10], l.End[:10]
			if sd > today || ed < today {
				continue
			}
			from, to := "00:00", "23:59"
			if sd == today {
				from = l.Start[11:16]
			}
			if ed == today {
				to = l.End[11:16]
			}
			if from == "00:00" && to == "23:59" {
				notes = append(notes, "Nghỉ phép cả ngày")
			} else {
				notes = append(notes, fmt.Sprintf("Nghỉ phép %s-%s", from, to))
			}
			f, ok1 := report.ClockMinutes(from)
			t, ok2 := report.ClockMinutes(to)
			if hasStart && ok1 && ok2 && f <= start && t > start {
				effective = to
			}
		}
	}
	if hs, err := s.Holidays(today, today); err == nil {
		for _, x := range hs {
			if x.Date == today {
				notes = append(notes, "Ngày lễ: "+x.Title)
				effective = "23:59"
			}
		}
	}
	d.Note = strings.Join(notes, " · ")
	d.Late = report.EvalLate(d.WorkStart, effective, d.CheckIn)
	return d
}

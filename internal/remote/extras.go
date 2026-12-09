package remote

import (
	"encoding/json"
	"fmt"
	"regexp"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"hrmgo/internal/app"
	"hrmgo/internal/redmine"
	"hrmgo/internal/sysinfo"
)

// ---- máy chạy hrmgo (card Monitor) ----

// SystemJSON là một lần đo CPU, RAM, pin của máy chạy hrmgo. Bỏ khỏi snapshot nếu hệ điều hành không hỗ trợ.
type SystemJSON struct {
	CPU        float64      `json:"cpu"`
	MemUsed    uint64       `json:"memUsed"`
	MemTotal   uint64       `json:"memTotal"`
	MemPercent float64      `json:"memPercent"`
	Battery    *BatteryJSON `json:"battery,omitempty"`
	At         time.Time    `json:"at"`
}

// BatteryJSON là trạng thái pin. Máy không có pin thì bỏ trường này.
type BatteryJSON struct {
	Percent   int  `json:"percent"`
	Charging  bool `json:"charging"`
	PluggedIn bool `json:"pluggedIn"`
}

// readSystem đo máy (mất khoảng 250ms vì CPU tính theo hai lần đọc). Lỗi thì trả nil.
func readSystem(now time.Time) *SystemJSON {
	in, err := sysinfo.Read()
	if err != nil {
		return nil
	}
	s := &SystemJSON{CPU: in.CPUPercent, MemUsed: in.MemUsed, MemTotal: in.MemTotal, MemPercent: in.MemPercent, At: now}
	if b := in.Battery; b != nil {
		s.Battery = &BatteryJSON{Percent: b.Percent, Charging: b.Charging, PluggedIn: b.PluggedIn}
	}
	return s
}

// ---- nghỉ phép trong nhật ký ----

var zeroLeave = regexp.MustCompile(`(?i)^0+(?:[.,]0+)?\s*(?:h|hrs?|hours?|giờ|days?|ngày)?$`)

// normLeave bỏ giá trị nghỉ bằng 0. HRM trả total_leave_times là "0 hours" cho mọi ngày không nghỉ,
// trang từ xa bản cũ coi mọi chuỗi khác rỗng là có nghỉ nên hiện nhầm "nghỉ phép".
func normLeave(s string) string {
	s = strings.TrimSpace(clean(s))
	if zeroLeave.MatchString(s) {
		return ""
	}
	return s
}

// ---- Redmine (trang Log time) ----

const (
	rmTTL       = time.Minute   // tuổi tối đa của dữ liệu Redmine trong snapshot; lệnh log/xoá làm mới ngay
	paidTTL     = 6 * time.Hour // project Paid leave hầu như không đổi, tránh tải lại danh sách project mỗi phút
	maxEntries  = 300
	maxTasks    = 50
	maxAssigned = 30
	maxText     = 200
)

const (
	actLogTime       = "logtime"
	actLogTimeDelete = "logtime.delete"
)

// Khớp "Paid leave", "HR - Paid Leave"; không khớp "Unpaid leave". Giống isPaidLeaveProject ở web.
var paidLeaveRe = regexp.MustCompile(`(?i)\bpaid[\s_-]*leave`)

// RedmineJSON là dữ liệu Redmine cho trang Log time. Bỏ khỏi snapshot nếu chưa cấu hình Redmine.
type RedmineJSON struct {
	User      string        `json:"user,omitempty"`
	From      string        `json:"from"`
	To        string        `json:"to"`
	Entries   []EntryJSON   `json:"entries"`
	Tasks     []TaskJSON    `json:"tasks"`
	Category  *CategoryJSON `json:"category,omitempty"`
	PaidLeave *NamedJSON    `json:"paidLeave,omitempty"`
	Error     string        `json:"error,omitempty"`
}

// NamedJSON là cặp id, tên.
type NamedJSON struct {
	ID   int    `json:"id"`
	Name string `json:"name"`
}

// EntryJSON là một time entry trong tháng.
type EntryJSON struct {
	ID       int       `json:"id"`
	Hours    float64   `json:"hours"`
	SpentOn  string    `json:"spentOn"`
	Comments string    `json:"comments,omitempty"`
	IssueID  int       `json:"issueId,omitempty"`
	Project  NamedJSON `json:"project"`
	Activity NamedJSON `json:"activity"`
	Category string    `json:"category,omitempty"`
}

// TaskJSON là task để chọn nhanh khi log. Subject rỗng nghĩa là task chỉ biết qua time entry (không giao cho mình).
// ActivityID là activity dùng lần gần nhất cho task này, 0 nếu chưa log.
type TaskJSON struct {
	ID         int       `json:"id"`
	Subject    string    `json:"subject,omitempty"`
	Project    NamedJSON `json:"project"`
	Status     string    `json:"status,omitempty"`
	ActivityID int       `json:"activityId,omitempty"`
}

// CategoryJSON là custom field bắt buộc của time entry (Activity_Category).
type CategoryJSON struct {
	Name    string   `json:"name"`
	Options []string `json:"options"`
}

// rmCache giữ dữ liệu Redmine giữa các lần chụp. Chỉ dùng trong goroutine của run (buildSnapshot và exec chạy tuần tự).
type rmCache struct {
	at     time.Time
	month  string
	data   *RedmineJSON
	paid   *NamedJSON
	paidAt time.Time
}

func monthBounds(now time.Time) (string, string) {
	first := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, now.Location())
	return first.Format("2006-01-02"), first.AddDate(0, 1, -1).Format("2006-01-02")
}

func cut(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n-1]) + "…"
}

func named(n redmine.Named) NamedJSON { return NamedJSON{ID: n.ID, Name: cut(n.Name, maxText)} }

func entryCategory(e redmine.TimeEntry, cat *redmine.CategoryField) string {
	if cat == nil {
		return ""
	}
	for _, f := range e.CustomFields {
		if f.ID == cat.ID {
			if s, ok := f.Value.(string); ok {
				return s
			}
		}
	}
	return ""
}

// invalidateRedmine bắt lần chụp sau đọc lại Redmine (sau khi log hoặc xoá).
func (a *Agent) invalidateRedmine() { a.rm.at = time.Time{} }

// redmineSnapshot đọc time entry tháng này, task đang giao cho mình, category và project Paid leave.
// Lỗi một phần không bỏ cả khối: phần đọc được vẫn gửi, Error ghi lỗi đầu tiên.
func (a *Agent) redmineSnapshot(now time.Time) *RedmineJSON {
	if !a.svc.RedmineConfigured() {
		a.rm = rmCache{}
		return nil
	}
	from, to := monthBounds(now)
	if a.rm.data != nil && a.rm.month == from && now.Sub(a.rm.at) < rmTTL {
		return a.rm.data
	}
	out := &RedmineJSON{User: a.svc.RedmineState().User, From: from, To: to, Entries: []EntryJSON{}, Tasks: []TaskJSON{}}
	fail := func(err error) {
		if out.Error == "" {
			out.Error = friendly(err)
		}
	}

	cat, err := a.svc.RedmineCategory()
	if err != nil {
		fail(err)
	} else if cat != nil {
		out.Category = &CategoryJSON{Name: cat.Name, Options: append([]string{}, cat.Options...)}
	}

	// Activity dùng gần nhất cho từng task, và task chỉ biết qua time entry.
	lastAct := map[int]int{}
	var entryTasks []TaskJSON
	if es, err := a.svc.RedmineTimeEntries(from, to); err != nil {
		fail(err)
	} else {
		sort.SliceStable(es, func(i, j int) bool { return es[i].SpentOn > es[j].SpentOn })
		for _, e := range es {
			if len(out.Entries) >= maxEntries {
				break
			}
			ej := EntryJSON{ID: e.ID, Hours: e.Hours, SpentOn: e.SpentOn, Comments: cut(e.Comments, maxText),
				Project: named(e.Project), Activity: named(e.Activity), Category: entryCategory(e, cat)}
			if e.Issue != nil && e.Issue.ID > 0 {
				ej.IssueID = e.Issue.ID
				if _, ok := lastAct[e.Issue.ID]; !ok {
					lastAct[e.Issue.ID] = e.Activity.ID
					entryTasks = append(entryTasks, TaskJSON{ID: e.Issue.ID, Project: named(e.Project), ActivityID: e.Activity.ID})
				}
			}
			out.Entries = append(out.Entries, ej)
		}
	}

	seen := map[int]bool{}
	if is, err := a.svc.RedmineIssues(0, "open", true); err != nil {
		fail(err)
	} else {
		sort.SliceStable(is, func(i, j int) bool { return is[i].UpdatedOn > is[j].UpdatedOn })
		for _, is := range is {
			if len(out.Tasks) >= maxAssigned {
				break
			}
			seen[is.ID] = true
			out.Tasks = append(out.Tasks, TaskJSON{ID: is.ID, Subject: cut(is.Subject, maxText), Project: named(is.Project),
				Status: is.Status.Name, ActivityID: lastAct[is.ID]})
		}
	}
	for _, t := range entryTasks {
		if len(out.Tasks) >= maxTasks {
			break
		}
		if !seen[t.ID] {
			seen[t.ID] = true
			out.Tasks = append(out.Tasks, t)
		}
	}

	if a.rm.paidAt.IsZero() || now.Sub(a.rm.paidAt) >= paidTTL {
		if ps, err := a.svc.RedmineProjects(); err == nil {
			a.rm.paid, a.rm.paidAt = nil, now
			for _, p := range ps {
				if paidLeaveRe.MatchString(p.Name) {
					a.rm.paid = &NamedJSON{ID: p.ID, Name: cut(p.Name, maxText)}
					break
				}
			}
		} // lỗi: giữ giá trị cũ, thử lại ở lần sau
	}
	out.PaidLeave = a.rm.paid

	a.rm.at, a.rm.month, a.rm.data = now, from, out
	return out
}

// logTimePayload là payload của lệnh logtime. ProjectID luôn có (để chọn activity mặc định);
// có IssueID thì log vào task. ActivityID 0 nghĩa là dùng activity mặc định của project.
type logTimePayload struct {
	IssueID    int     `json:"issueId"`
	ProjectID  int     `json:"projectId"`
	SpentOn    string  `json:"spentOn"`
	Hours      float64 `json:"hours"`
	ActivityID int     `json:"activityId"`
	Category   string  `json:"category"`
	Comments   string  `json:"comments"`
}

func viDate(s string) string {
	if t, err := time.Parse("2006-01-02", s); err == nil {
		return t.Format("02/01/2006")
	}
	return s
}

func (a *Agent) execLogTime(c Command, res Result) Result {
	var p logTimePayload
	if err := json.Unmarshal(c.Payload, &p); err != nil || p.ProjectID <= 0 || p.IssueID < 0 {
		res.Message = "Dữ liệu log time không hợp lệ"
		return res
	}
	// Trang từ xa chỉ hiển thị tháng này, nên chỉ nhận ngày trong tháng này.
	if from, to := monthBounds(time.Now()); p.SpentOn < from || p.SpentOn > to {
		res.Message = "Chỉ log được ngày trong tháng này"
		return res
	}
	a.svc.Audit("system", "nhận lệnh log time %gh ngày %s từ trang điều khiển từ xa", p.Hours, p.SpentOn)
	if p.ActivityID <= 0 {
		id, err := a.defaultActivity(p.ProjectID)
		if err != nil {
			res.Message = friendly(err)
			return res
		}
		p.ActivityID = id
	}
	id, err := a.svc.LogTime(app.TimeEntryInput{IssueID: p.IssueID, ProjectID: p.ProjectID, SpentOn: p.SpentOn, Hours: p.Hours,
		ActivityID: p.ActivityID, Category: p.Category, Comments: strings.TrimSpace(p.Comments)})
	a.invalidateRedmine()
	if err != nil {
		res.Message = friendly(err)
		return res
	}
	where := fmt.Sprintf("project #%d", p.ProjectID)
	if p.IssueID > 0 {
		where = fmt.Sprintf("task #%d", p.IssueID)
	}
	res.OK, res.Message = true, fmt.Sprintf("Đã log %gh ngày %s vào %s (time entry #%d)", p.Hours, viDate(p.SpentOn), where, id)
	a.svc.Notify("🌐 " + res.Message + " từ trang điều khiển từ xa")
	return res
}

// defaultActivity chọn activity mặc định đang bật của project, không có thì activity đang bật đầu tiên.
func (a *Agent) defaultActivity(projectID int) (int, error) {
	acts, err := a.svc.RedmineProjectActivities(projectID)
	if err != nil {
		return 0, err
	}
	first := 0
	for _, x := range acts {
		if x.Active != nil && !*x.Active {
			continue
		}
		if x.IsDefault {
			return x.ID, nil
		}
		if first == 0 {
			first = x.ID
		}
	}
	if first == 0 {
		return 0, app.Errorf("project này không có Activity nào để log time")
	}
	return first, nil
}

func (a *Agent) execLogTimeDelete(c Command, res Result) Result {
	var p struct {
		ID int `json:"id"`
	}
	if err := json.Unmarshal(c.Payload, &p); err != nil || p.ID <= 0 {
		res.Message = "Dữ liệu xoá time entry không hợp lệ"
		return res
	}
	// Chỉ xoá time entry của chính mình trong tháng này (có trong dữ liệu vừa đọc lại), không xoá entry bất kỳ theo id.
	a.invalidateRedmine()
	rm := a.redmineSnapshot(time.Now())
	var found *EntryJSON
	if rm != nil {
		for i := range rm.Entries {
			if rm.Entries[i].ID == p.ID {
				found = &rm.Entries[i]
				break
			}
		}
	}
	if found == nil {
		res.Message = "Không thấy time entry này trong tháng, có thể đã bị xoá"
		if rm == nil {
			res.Message = friendly(app.ErrNoRedmine)
		} else if rm.Error != "" {
			res.Message = rm.Error
		}
		return res
	}
	e := *found
	a.svc.Audit("system", "nhận lệnh xoá time entry #%d từ trang điều khiển từ xa", p.ID)
	err := a.svc.DeleteTimeEntry(p.ID)
	a.invalidateRedmine()
	if err != nil {
		res.Message = friendly(err)
		return res
	}
	res.OK, res.Message = true, fmt.Sprintf("Đã xoá time entry #%d (%gh ngày %s)", e.ID, e.Hours, viDate(e.SpentOn))
	a.svc.Notify("🌐 " + res.Message + " từ trang điều khiển từ xa")
	return res
}

package hrm

import (
	"encoding/json"
	"fmt"
	"net/url"
	"regexp"
	"sort"
	"strings"
)

// Leave là một đơn nghỉ phép trong trang "My Leaves" của HRM.
type Leave struct {
	Start     string `json:"start"` // "2006-01-02 15:04:05"
	End       string `json:"end"`
	Type      string `json:"type"`
	Approver  string `json:"approver"`
	Reason    string `json:"reason"`
	Duration  string `json:"duration"` // ví dụ "4 hours"
	Status    string `json:"status"`   // Approved, Rejected, Request...
	CreatedAt string `json:"created_at"`
}

var (
	reRow       = regexp.MustCompile(`(?is)<tr[^>]*>(.*?)</tr>`)
	reCell      = regexp.MustCompile(`(?is)<td[^>]*>(.*?)</td>`)
	reLeaveTime = regexp.MustCompile(`^\d{4}-\d{2}-\d{2} \d{2}:\d{2}`)
)

// Leaves đọc các đơn nghỉ phép của chính mình trong [from, to] (YYYY-MM-DD). Nếu không gửi khoảng ngày,
// HRM chỉ trả đơn của tháng hiện tại. HRM chỉ trả HTML, nên hàm này đọc bảng đầu tiên của trang;
// dòng nào không bắt đầu bằng ngày giờ hợp lệ ở hai cột đầu (tiêu đề, chân bảng) bị bỏ qua.
func (c *Client) Leaves(from, to string) ([]Leave, error) {
	q := url.Values{
		"start_date": {from + " 00:00:00"}, "end_date": {to + " 23:59:00"},
		"leave_type": {""}, "status": {""},
	}
	body, err := c.Get("/leaves/my_list?" + q.Encode())
	if err != nil {
		return nil, err
	}
	return parseLeaves(body)
}

func parseLeaves(page string) ([]Leave, error) {
	if !strings.Contains(page, "<table") {
		return nil, fmt.Errorf("trang nghỉ phép không có bảng dữ liệu, HRM có thể đã đổi giao diện")
	}
	var out []Leave
	for _, r := range reRow.FindAllStringSubmatch(page, -1) {
		cells := reCell.FindAllStringSubmatch(r[1], -1)
		// Cột: #, Start, End, Type, Approval, Reason, Leave Time, Status, Created At, Action.
		if len(cells) < 9 {
			continue
		}
		get := func(i int) string { return strings.Join(strings.Fields(plain(cells[i][1])), " ") }
		l := Leave{Start: get(1), End: get(2), Type: get(3), Approver: get(4), Reason: get(5), Duration: get(6), Status: get(7), CreatedAt: get(8)}
		if !reLeaveTime.MatchString(l.Start) || !reLeaveTime.MatchString(l.End) {
			continue
		}
		out = append(out, l)
	}
	return out, nil
}

// Holiday là một ngày nghỉ lễ hoặc nghỉ công ty.
type Holiday struct {
	Date  string `json:"date"` // YYYY-MM-DD
	Title string `json:"title"`
}

// Holidays đọc các ngày nghỉ trong [from, to] (YYYY-MM-DD) từ lịch của HRM.
func (c *Client) Holidays(from, to string) ([]Holiday, error) {
	q := url.Values{"start": {from}, "end": {to}}
	body, err := c.Get("/Holidays/getAll?" + q.Encode())
	if err != nil {
		return nil, err
	}
	return parseHolidays(body)
}

func parseHolidays(body string) ([]Holiday, error) {
	var raw []struct {
		Title string `json:"title"`
		Start string `json:"start"`
	}
	if err := json.Unmarshal([]byte(body), &raw); err != nil {
		return nil, fmt.Errorf("không đọc được JSON ngày nghỉ lễ: %w", err)
	}
	out := make([]Holiday, 0, len(raw))
	for _, h := range raw {
		if len(h.Start) < 10 {
			continue
		}
		out = append(out, Holiday{Date: h.Start[:10], Title: strings.TrimSpace(h.Title)})
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Date < out[j].Date })
	return out, nil
}

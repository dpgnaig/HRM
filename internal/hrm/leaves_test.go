package hrm

import "testing"

const leavesPage = `<table class="table"><thead><tr><th>#</th><th>Leave Start</th><th>Leave End</th><th>Leave Type</th><th>Approval</th><th>Reason</th><th>Leave Time</th><th>Status</th><th>Created At</th><th>Action</th></tr></thead>
<tbody>
<tr><td>1</td><td>2026-12-02 07:50:00</td><td>2026-12-02 11:50:00</td><td>Annual leave (block 2h)</td><td>A B (ab@x.vn)</td><td>Personal &amp; family</td><td>4 hours</td><td><span class="label">Approved</span></td><td>2026-12-02 15:58:22</td><td><a href="/leaves/cancel/1">Cancel</a></td></tr>
<tr><td>2</td><td>2026-12-01 07:50:00</td><td>2026-12-01 09:50:00</td><td>Annual leave (block 2h)</td><td>A B (ab@x.vn)</td><td>Personal</td><td>2 hours</td><td>Rejected</td><td>2026-12-02 15:57:42</td><td></td></tr>
</tbody>
<tfoot><tr><td>#</td><td>Leave Start</td><td>Leave End</td><td>Leave Type</td><td>Approval</td><td>Reason</td><td>Leave Time</td><td>Status</td><td>Created At</td><td></td></tr></tfoot></table>`

func TestParseLeaves(t *testing.T) {
	ls, err := parseLeaves(leavesPage)
	if err != nil {
		t.Fatal(err)
	}
	if len(ls) != 2 {
		t.Fatalf("got %d leaves, want 2 (tiêu đề và chân bảng phải bị bỏ): %+v", len(ls), ls)
	}
	l := ls[0]
	if l.Start != "2026-12-02 07:50:00" || l.End != "2026-12-02 11:50:00" || l.Status != "Approved" || l.Duration != "4 hours" ||
		l.Reason != "Personal & family" || l.Type != "Annual leave (block 2h)" {
		t.Errorf("leave[0] = %+v", l)
	}
	if ls[1].Status != "Rejected" {
		t.Errorf("leave[1].Status = %q", ls[1].Status)
	}
}

func TestParseLeavesNoTable(t *testing.T) {
	if _, err := parseLeaves("<html>login</html>"); err == nil {
		t.Fatal("trang không có bảng phải báo lỗi")
	}
}

func TestParseLeavesEmptyTable(t *testing.T) {
	ls, err := parseLeaves(`<table><thead><tr><th>#</th></tr></thead><tbody></tbody></table>`)
	if err != nil || len(ls) != 0 {
		t.Fatalf("bảng rỗng: %v %v", ls, err)
	}
}

func TestParseHolidaysSorted(t *testing.T) {
	hs, err := parseHolidays(`[{"title":"b","start":"2026-12-31 00:00:00"},{"title":"a","start":"2026-11-24 00:00:00"}]`)
	if err != nil || len(hs) != 2 || hs[0].Date != "2026-11-24" {
		t.Fatalf("phải sắp theo ngày: %+v %v", hs, err)
	}
}

func TestParseHolidays(t *testing.T) {
	hs, err := parseHolidays(`[{"id":350,"title":"Company's holiday ","allDay":true,"start":"2026-12-31 00:00:00","type":0},{"title":"x","start":""}]`)
	if err != nil {
		t.Fatal(err)
	}
	if len(hs) != 1 || hs[0].Date != "2026-12-31" || hs[0].Title != "Company's holiday" {
		t.Fatalf("holidays = %+v", hs)
	}
	if _, err := parseHolidays("<html>"); err == nil {
		t.Fatal("không phải JSON phải báo lỗi")
	}
}

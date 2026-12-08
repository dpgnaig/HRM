package app

import (
	"strings"
	"testing"
	"time"
)

func categoryRequests(reqs []string) int {
	n := 0
	for _, r := range reqs {
		if strings.Contains(r, "custom_fields") || strings.Contains(r, "time_entries") {
			n++
		}
	}
	return n
}

// Lần đầu lấy chậm, các lần sau (kể cả sau khi khởi động lại) phải trả về ngay từ cache, không gọi Redmine.
func TestRedmineCategoryIsCachedAcrossRestarts(t *testing.T) {
	s, f := withRedmine(t)

	first, err := s.RedmineCategory()
	if err != nil || first == nil {
		t.Fatalf("RedmineCategory = %v, %v", first, err)
	}
	calls := categoryRequests(f.Requests())
	if calls == 0 {
		t.Fatal("lần đầu phải gọi Redmine")
	}
	if _, err := s.RedmineCategory(); err != nil || categoryRequests(f.Requests()) != calls {
		t.Fatalf("lần hai phải dùng cache bộ nhớ: %v, %d request", err, categoryRequests(f.Requests()))
	}

	// "Khởi động lại": Service mới trên cùng cơ sở dữ liệu.
	s2 := New(s.st, Options{})
	got, err := s2.RedmineCategory()
	if err != nil || got == nil || got.ID != first.ID || strings.Join(got.Options, ",") != strings.Join(first.Options, ",") {
		t.Fatalf("sau khởi động lại = %+v, %v; muốn %+v", got, err, first)
	}
	if categoryRequests(f.Requests()) != calls {
		t.Fatal("sau khởi động lại không được gọi lại Redmine khi cache còn mới")
	}
}

func TestRedmineCategoryCacheInvalidatedOnConfigChange(t *testing.T) {
	s, f := withRedmine(t)
	if _, err := s.RedmineCategory(); err != nil {
		t.Fatal(err)
	}
	if _, ok := s.st.Get(kCategoryCache); !ok {
		t.Fatal("cache phải được lưu vào cơ sở dữ liệu")
	}
	if err := s.ClearRedmine(); err != nil {
		t.Fatal(err)
	}
	if _, ok := s.st.Get(kCategoryCache); ok {
		t.Fatal("xoá cấu hình Redmine phải xoá cache")
	}
	_ = f
}

// Cache quá hạn: trả giá trị cũ ngay và làm mới ngầm.
func TestRedmineCategoryStaleRefreshesInBackground(t *testing.T) {
	s, f := withRedmine(t)
	if _, err := s.RedmineCategory(); err != nil {
		t.Fatal(err)
	}
	calls := categoryRequests(f.Requests())

	s.catMu.Lock()
	s.catAt = time.Now().Add(-2 * catTTL)
	s.catMu.Unlock()
	if got, err := s.RedmineCategory(); err != nil || got == nil {
		t.Fatalf("cache cũ vẫn phải trả giá trị: %v, %v", got, err)
	}
	deadline := time.Now().Add(3 * time.Second)
	for categoryRequests(f.Requests()) == calls && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if categoryRequests(f.Requests()) == calls {
		t.Fatal("phải làm mới ngầm khi cache quá hạn")
	}
}

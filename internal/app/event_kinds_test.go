package app

import (
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"testing"
)

// Bộ lọc "Loại" của trang Logs (web/src/lib/events.ts) phải khớp với các loại sự kiện backend thật sự ghi.
func TestEventKindsMatchWeb(t *testing.T) {
	// Các chỗ ghi sự kiện: s.note(level, "kind", ...), AddEvent(level, "kind", ...) và biến kind trong session.go.
	call := regexp.MustCompile(`(?:note|AddEvent)\(\s*"[a-z]+",\s*"([a-z_]+)"`)
	assign := regexp.MustCompile(`\bkind :?= "([a-z_]+)"`)
	emitted := map[string]bool{}
	err := filepath.Walk(filepath.Join("..", "..", "internal"), func(p string, info os.FileInfo, err error) error {
		if err != nil || info.IsDir() || !strings.HasSuffix(p, ".go") || strings.HasSuffix(p, "_test.go") {
			return err
		}
		b, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		for _, re := range []*regexp.Regexp{call, assign} {
			for _, m := range re.FindAllStringSubmatch(string(b), -1) {
				emitted[m[1]] = true
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(emitted) == 0 {
		t.Fatal("không tìm thấy chỗ ghi sự kiện nào, regex đã lỗi thời")
	}

	src, err := os.ReadFile(filepath.Join("..", "..", "web", "src", "lib", "events.ts"))
	if err != nil {
		t.Skipf("không có mã nguồn web: %v", err)
	}
	block := regexp.MustCompile(`(?s)EVENT_KINDS = \[(.*?)\n\]`).FindStringSubmatch(string(src))
	if block == nil {
		t.Fatal("không tìm thấy EVENT_KINDS trong events.ts")
	}
	web := map[string]bool{}
	for _, m := range regexp.MustCompile(`value: '([a-z_]+)'`).FindAllStringSubmatch(block[1], -1) {
		web[m[1]] = true
	}

	var missing, extra []string
	for k := range emitted {
		if !web[k] {
			missing = append(missing, k)
		}
	}
	for k := range web {
		if !emitted[k] {
			extra = append(extra, k)
		}
	}
	sort.Strings(missing)
	sort.Strings(extra)
	if len(missing) > 0 {
		t.Errorf("backend ghi các loại này nhưng bộ lọc web chưa có: %v", missing)
	}
	if len(extra) > 0 {
		t.Errorf("bộ lọc web có các loại backend không còn ghi: %v", extra)
	}
}

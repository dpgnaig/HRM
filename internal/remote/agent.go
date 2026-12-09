// Package remote nối hrmgo với trang điều khiển từ xa (Next.js trên Vercel).
//
// hrmgo chạy sau tường lửa công ty nên không nhận kết nối vào được. Agent này chỉ gọi RA ngoài (HTTPS):
// định kỳ POST /api/agent/sync để đẩy ảnh chụp trạng thái và nhận lệnh chờ sẵn. Vercel lưu ảnh chụp và lệnh
// trong Upstash Redis; hrmgo không ghi file nào và không nói chuyện trực tiếp với Redis.
// Lệnh gồm checkin, checkout, refresh, schedule.save, schedule.delete, logtime, logtime.delete và auth.renew
// (trang hỏi lại mật khẩu hrmgo để gia hạn đăng nhập, xem renew.go);
// mọi lệnh đều qua app.Service nên dùng đúng kiểm tra như web và bot.
package remote

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"sync"
	"time"

	"hrmgo/internal/app"
	"hrmgo/internal/hrm"
)

const (
	idlePoll     = 20 * time.Second // trang không mở: hỏi lệnh thưa để tiết kiệm lệnh Redis (gói miễn phí 500K/tháng)
	activePoll   = 2 * time.Second  // trang đang mở: hỏi dày để lệnh chạy nhanh
	idleSnapshot = 5 * time.Minute
	actSnapshot  = 30 * time.Second
	maxBackoff   = 2 * time.Minute
	loginPushGap = 20 * time.Second // hai yêu cầu link liên tiếp gần nhau chỉ gửi một tin
	commandTTL   = 90 * time.Second // lệnh cũ hơn mức này bị bỏ, tránh chạy muộn một lệnh người dùng đã quên
	maxBody      = 1 << 20
)

const (
	actScheduleSave   = "schedule.save"
	actScheduleDelete = "schedule.delete"
)

// Command là lệnh nhận từ trang điều khiển từ xa.
type Command struct {
	ID     string `json:"id"`
	Action string `json:"action"`
	At     int64  `json:"at"` // Unix mili giây lúc trang tạo lệnh
	// Payload chỉ có ở lệnh schedule.* và logtime*: ScheduleInput (schedule.save), {"id": "..."} (schedule.delete),
	// logTimePayload (logtime) hoặc {"id": số} (logtime.delete).
	Payload json.RawMessage `json:"payload,omitempty"`
}

// Result là kết quả thực hiện một lệnh, gửi lại trang ở lần sync kế tiếp.
type Result struct {
	ID      string `json:"id"`
	OK      bool   `json:"ok"`
	Message string `json:"message"`
	At      int64  `json:"at"`
}

type syncRequest struct {
	Snapshot *Snapshot `json:"snapshot,omitempty"`
	Results  []Result  `json:"results,omitempty"`
}

type syncResponse struct {
	Commands []Command `json:"commands"`
	Active   bool      `json:"active"` // có người đang mở trang
	// LoginRequest: ai đó bấm "Gửi link đăng nhập qua Telegram" ở trang đăng nhập. Link chỉ gửi vào Telegram của chủ,
	// không bao giờ trả về cho trang, nên người lạ bấm cũng không lấy được gì.
	LoginRequest bool `json:"loginRequest"`
}

// Status là tình trạng kết nối để hiển thị trong Cài đặt.
type Status struct {
	Enabled      bool       `json:"enabled"`
	Connected    bool       `json:"connected"`
	Active       bool       `json:"active"`
	LastSync     *time.Time `json:"last_sync"`
	LastSnapshot *time.Time `json:"last_snapshot"`
	LastError    string     `json:"last_error"`
}

// Agent chạy vòng đồng bộ theo cấu hình hiện tại.
type Agent struct {
	svc *app.Service
	hc  *http.Client

	// Nguồn đơn nghỉ phép và ngày lễ cho snapshot (mặc định lấy từ HRM qua svc), thay được khi test.
	leaves   leaveSource
	holidays holidaySource
	cal      calCache
	rm       rmCache // dữ liệu Redmine cho snapshot, chỉ dùng trong goroutine của run

	renew renewLimiter // đếm lần nhập sai mật khẩu khi gia hạn đăng nhập từ xa

	mu     sync.Mutex
	cancel context.CancelFunc
	done   chan struct{}
	st     Status
	seen   map[string]bool
}

// New tạo Agent. Gọi Reload để bắt đầu.
func New(svc *app.Service) *Agent {
	return &Agent{
		svc: svc, seen: map[string]bool{},
		hc:     &http.Client{Timeout: 20 * time.Second},
		leaves: svc.Leaves, holidays: svc.Holidays,
	}
}

// Reload dừng vòng cũ rồi chạy lại nếu cấu hình đang bật.
func (a *Agent) Reload() {
	a.Stop()
	cfg := a.svc.RemoteConfig()
	a.mu.Lock()
	a.st = Status{Enabled: cfg.Enabled}
	a.mu.Unlock()
	if !cfg.Enabled {
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	a.mu.Lock()
	a.cancel, a.done = cancel, done
	a.mu.Unlock()
	go func() {
		defer close(done)
		a.run(ctx, cfg)
	}()
}

// Stop dừng vòng đồng bộ và chờ nó thoát.
func (a *Agent) Stop() {
	a.mu.Lock()
	cancel, done := a.cancel, a.done
	a.cancel, a.done = nil, nil
	a.mu.Unlock()
	if cancel != nil {
		cancel()
		<-done
	}
}

// Status trả về tình trạng kết nối.
func (a *Agent) Status() Status {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.st
}

func (a *Agent) update(f func(*Status)) {
	a.mu.Lock()
	f(&a.st)
	a.mu.Unlock()
}

func (a *Agent) run(ctx context.Context, cfg app.RemoteConfig) {
	log.Printf("điều khiển từ xa: kết nối tới %s", cfg.URL)
	var (
		lastSnap time.Time
		pending  []Result
		active   bool
		dirty    = true
		fails    int
		lastPush time.Time
	)
	for ctx.Err() == nil {
		every := idleSnapshot
		if active {
			every = actSnapshot
		}
		var snap *Snapshot
		if dirty || time.Since(lastSnap) >= every {
			snap = a.buildSnapshot()
		}
		var resp syncResponse
		err := a.post(ctx, cfg, "/api/agent/sync", syncRequest{Snapshot: snap, Results: pending}, &resp)
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			fails++
			a.update(func(s *Status) { s.Connected, s.LastError = false, err.Error() })
			if fails == 1 || fails%10 == 0 {
				log.Printf("điều khiển từ xa: đồng bộ lỗi (lần %d): %v", fails, err)
			}
			if !sleep(ctx, backoff(fails)) {
				return
			}
			continue
		}
		fails = 0
		now := time.Now()
		pending = nil
		if snap != nil {
			lastSnap, dirty = now, false
		}
		if resp.Active && !active {
			dirty = true // vừa có người mở trang: làm mới ngay
		}
		active = resp.Active
		a.update(func(s *Status) {
			s.Connected, s.LastError, s.Active = true, "", active
			s.LastSync = &now
			if snap != nil {
				s.LastSnapshot = &now
			}
		})
		if resp.LoginRequest && time.Since(lastPush) >= loginPushGap {
			lastPush = time.Now()
			a.pushLoginLink(ctx)
		}
		for _, c := range resp.Commands {
			pending = append(pending, a.exec(c))
			dirty = true
		}
		wait := idlePoll
		if active {
			wait = activePoll
		}
		if len(resp.Commands) > 0 {
			wait = 0 // gửi kết quả và ảnh chụp mới ngay
		}
		if !sleep(ctx, wait) {
			return
		}
	}
}

func backoff(fails int) time.Duration {
	d := 5 * time.Second
	for i := 1; i < fails && d < maxBackoff; i++ {
		d *= 2
	}
	if d > maxBackoff {
		d = maxBackoff
	}
	return d
}

func sleep(ctx context.Context, d time.Duration) bool {
	if d <= 0 {
		return ctx.Err() == nil
	}
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-t.C:
		return true
	}
}

// exec thực hiện một lệnh và trả kết quả. Chỉ chấp nhận các hành động nằm trong danh sách cho phép.
func (a *Agent) exec(c Command) Result {
	res := Result{ID: c.ID, At: time.Now().UnixMilli()}
	a.mu.Lock()
	dup := a.seen[c.ID]
	a.seen[c.ID] = true
	if len(a.seen) > 500 {
		a.seen = map[string]bool{c.ID: true}
	}
	a.mu.Unlock()
	if dup {
		res.Message = "Lệnh đã được xử lý trước đó"
		return res
	}
	if age := time.Since(time.UnixMilli(c.At)); age > commandTTL || age < -commandTTL {
		res.Message = "Lệnh đã quá hạn, hãy bấm lại"
		a.svc.Audit("system", "bỏ lệnh %s từ trang từ xa vì quá hạn", c.Action)
		return res
	}
	switch c.Action {
	case hrm.ActionCheckIn, hrm.ActionCheckOut:
		name := "Check-in"
		if c.Action == hrm.ActionCheckOut {
			name = "Check-out"
		}
		a.svc.Audit("system", "nhận lệnh %s từ trang điều khiển từ xa", c.Action)
		_, after, err := a.svc.Act(c.Action)
		if err != nil {
			res.Message = friendly(err)
			return res
		}
		at := time.Now().Format("15:04:05 02/01/2006")
		if !after.Done(c.Action) {
			res.Message = "Đã gửi " + name + " nhưng nút vẫn đang mở, hãy kiểm tra lại"
			a.svc.Notify("⚠️ " + res.Message + " (từ trang điều khiển từ xa, " + at + ")")
			return res
		}
		res.OK, res.Message = true, name+" thành công lúc "+at
		a.svc.Notify("🌐 " + res.Message + " (từ trang điều khiển từ xa)")
	case actScheduleSave:
		return a.execScheduleSave(c, res)
	case actScheduleDelete:
		return a.execScheduleDelete(c, res)
	case actLogTime:
		return a.execLogTime(c, res)
	case actLogTimeDelete:
		return a.execLogTimeDelete(c, res)
	case actAuthRenew:
		return a.execRenew(c, res)
	case "refresh":
		if _, err := a.svc.CheckSession(); err != nil {
			res.Message = friendly(err)
			return res
		}
		res.OK, res.Message = true, "Đã làm mới"
	default:
		res.Message = "Lệnh không được hỗ trợ"
	}
	return res
}

func friendly(err error) string { return app.FriendlyError(err) }

// post gọi API của trang từ xa kèm mã bí mật. Không bao giờ ghi mã bí mật vào lỗi hay log.
func (a *Agent) post(ctx context.Context, cfg app.RemoteConfig, path string, in, out any) error {
	body, err := json.Marshal(in)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, cfg.URL+path, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+cfg.Secret)
	resp, err := a.hc.Do(req)
	if err != nil {
		return fmt.Errorf("không kết nối được tới trang từ xa: %w", err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, maxBody))
	switch {
	case resp.StatusCode == http.StatusUnauthorized:
		return errors.New("mã bí mật không khớp với AGENT_SECRET trên Vercel")
	case resp.StatusCode == http.StatusNotFound:
		return errors.New("không tìm thấy " + path + ": kiểm tra địa chỉ trang và đã deploy chưa")
	case resp.StatusCode >= 300:
		return fmt.Errorf("trang từ xa trả về %s", resp.Status)
	}
	if out == nil {
		return nil
	}
	if err := json.Unmarshal(raw, out); err != nil {
		return fmt.Errorf("trang từ xa trả về dữ liệu không đọc được: %w", err)
	}
	return nil
}

// Test gửi một lần đồng bộ rỗng để kiểm tra địa chỉ và mã bí mật đã lưu.
func (a *Agent) Test(ctx context.Context) error {
	cfg := a.svc.RemoteConfig()
	if cfg.URL == "" || cfg.Secret == "" {
		return app.Errorf("chưa lưu địa chỉ và mã bí mật")
	}
	var resp syncResponse
	return a.post(ctx, cfg, "/api/agent/sync", syncRequest{}, &resp)
}

// pushLoginLink tạo link đăng nhập và gửi vào Telegram của chủ. Lỗi được báo qua Telegram (nếu bot chạy) và ghi log.
func (a *Agent) pushLoginLink(ctx context.Context) {
	link, err := a.LoginLink(ctx)
	if err != nil {
		if ctx.Err() != nil {
			return
		}
		log.Printf("điều khiển từ xa: không tạo được link đăng nhập: %v", err)
		a.svc.Notify("⚠ Có yêu cầu link đăng nhập trang từ xa nhưng không tạo được: " + friendly(err))
		return
	}
	a.svc.Audit("login", "gửi link đăng nhập trang điều khiển từ xa qua Telegram theo yêu cầu từ trang đăng nhập")
	a.svc.Notify("🔐 Link đăng nhập trang điều khiển từ xa (dùng một lần, hết hạn sau 3 phút). Nếu bạn không yêu cầu, hãy bỏ qua tin này:\n" + link)
}

// LoginLink tạo liên kết đăng nhập dùng một lần (hết hạn sau 3 phút) cho trang từ xa.
// Mã nằm trong phần # của địa chỉ nên không bao giờ gửi tới máy chủ khi mở link, và bot xem trước link của Telegram cũng không dùng hết mã.
func (a *Agent) LoginLink(ctx context.Context) (string, error) {
	cfg := a.svc.RemoteConfig()
	if cfg.URL == "" || cfg.Secret == "" {
		return "", app.Errorf("chưa cấu hình điều khiển từ xa trong Cài đặt")
	}
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	tok := base64.RawURLEncoding.EncodeToString(raw)
	if err := a.post(ctx, cfg, "/api/agent/login", map[string]string{"token": tok}, nil); err != nil {
		return "", err
	}
	a.svc.Audit("login", "tạo liên kết đăng nhập trang điều khiển từ xa (hết hạn sau 3 phút)")
	return cfg.URL + "/login#" + tok, nil
}

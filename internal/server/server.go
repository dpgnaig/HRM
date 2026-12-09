// Package server ghép các thành phần thành tiến trình chạy lâu dài: kho SQLite, nghiệp vụ,
// bot Telegram, agent điều khiển từ xa, bộ chạy lịch tự động và giao diện web.
package server

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"os/signal"
	"syscall"
	"time"

	"hrmgo/internal/app"
	"hrmgo/internal/bot"
	"hrmgo/internal/config"
	"hrmgo/internal/httpapi"
	"hrmgo/internal/remote"
	"hrmgo/internal/scheduler"
	"hrmgo/internal/store"
	"hrmgo/internal/webui"
)

// Run khởi động mọi thành phần và chặn cho đến khi nhận SIGINT hoặc SIGTERM.
func Run(cfg config.Config) error {
	if err := os.MkdirAll(cfg.DataDir, 0o700); err != nil {
		return fmt.Errorf("tạo thư mục dữ liệu: %w", err)
	}
	key, err := store.LoadOrCreateKey(cfg.KeyPath())
	if err != nil {
		return err
	}
	st, err := store.Open(cfg.DBPath(), key)
	if err != nil {
		return err
	}
	defer st.Close()

	// Mở web cho cả mạng thì bước tạo mật khẩu đầu tiên đòi mã cài đặt, để người khác vào trước không chiếm được.
	svc := app.New(st, app.Options{RequireSetupCode: !cfg.Loopback()})
	mgr := bot.NewManager(svc)
	svc.SetNotifier(mgr)
	svc.OnBotChange(mgr.Reload)

	agent := remote.New(svc)
	mgr.Login = agent.LoginLink
	mgr.Revoke = agent.RevokeSessions
	svc.OnRemoteChange(agent.Reload)

	svc.Start()
	mgr.Reload()
	agent.Reload()
	sched := scheduler.New(svc)
	sched.Start()
	go svc.Maintain()

	srv := httpapi.New(svc, mgr, webui.Dist())
	srv.Remote = agent
	httpSrv, err := srv.Start(cfg.Addr)
	if err != nil {
		return err
	}
	st.AddEvent("info", "system", "khởi động, giao diện web ở "+cfg.Addr)
	log.Printf("dữ liệu: %s. Mở http://%s để cài đặt và sử dụng.", cfg.DataDir, cfg.Addr)
	if code := svc.SetupCode(); code != "" {
		log.Printf("MÃ CÀI ĐẶT (nhập ở bước tạo mật khẩu): %s", code)
	}

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop
	log.Printf("đang dừng...")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := httpSrv.Shutdown(ctx); err != nil && !errors.Is(err, context.DeadlineExceeded) {
		log.Printf("dừng web lỗi: %v", err)
	}
	sched.Stop()
	agent.Stop()
	mgr.Stop()
	return nil
}

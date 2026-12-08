// Lệnh hrmgo: backend chạy một tài khoản HRM Extreme Việt Nam. Giữ session bằng ping định kỳ,
// phục vụ giao diện web và bot Telegram. Cài đặt lần đầu làm trên giao diện web.
//
//	hrmgo [-addr 127.0.0.1:8080] [-data ./data]
package main

import (
	"fmt"
	"os"

	"hrmgo/internal/config"
	"hrmgo/internal/server"
)

func main() {
	cfg, err := config.Parse(os.Args[1:])
	if err != nil {
		os.Exit(2) // flag đã in lỗi
	}
	if err := server.Run(cfg); err != nil {
		fmt.Fprintln(os.Stderr, "lỗi:", err)
		os.Exit(1)
	}
}

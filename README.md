# hrmgo

Công cụ cho một tài khoản HRM Extreme Việt Nam: giữ session bằng ping định kỳ, check-in/check-out,
xem chấm công, nghỉ phép, log time Redmine. Dùng qua giao diện web, bot Telegram, hoặc trang điều khiển từ xa trên Vercel.

## Chạy

```
hrmgo [-addr 127.0.0.1:8080] [-data ./data]
```

- `-addr`: địa chỉ giao diện web. Dùng `0.0.0.0:8080` để máy khác trong mạng truy cập.
- `-data`: thư mục lưu `hrmgo.db` (SQLite) và `hrmgo.key` (khoá mã hoá bí mật).

Mọi cài đặt khác (bot, chu kỳ ping, cookie, mật khẩu, Redmine, điều khiển từ xa) nằm trong DB và đặt qua giao diện web.

## Cài đặt lần đầu (setup wizard)

Mở `http://127.0.0.1:8080`:

1. Tạo mật khẩu web (8 ký tự trở lên). Nếu web mở cho cả mạng (không phải loopback), bước này đòi **mã cài đặt** in trong log của server.
2. Nhập API key Redmine.
3. Tuỳ chọn: token bot Telegram và chat ID, cookie HRM.

## Giao diện web

- Tổng quan: trạng thái hôm nay, heartbeat (đếm ngược tới lần ping tiếp theo), CPU/RAM/pin, thời tiết.
- Chấm công, Nghỉ phép (lọc theo năm/tháng), Log time Redmine, Logs sự kiện.
- Cài đặt: cookie HRM, chu kỳ ping, giờ vào làm, bot Telegram, Redmine, điều khiển từ xa, mật khẩu, dữ liệu.
- Phiên đăng nhập web sống 30 ngày.

## Bot Telegram

Chỉ chat ID đã cấu hình được ra lệnh. Tin từ chat khác bị bỏ qua. Bot trả lời bằng ảnh, kèm chú thích dạng chữ.

| Lệnh | Tác dụng |
|---|---|
| `/status` | Thông tin và trạng thái check-in hôm nay |
| `/check_in`, `/check_out` | Check-in hoặc check-out ngay, không hỏi xác nhận |
| `/logs` hoặc `/logs 2026-11-01 2026-11-30` | Nhật ký chấm công từ đầu tháng hoặc theo khoảng ngày |
| `/session` | Session còn sống không, đã sống bao lâu, ping OK gần nhất |
| `/login` | Link đăng nhập một lần cho trang điều khiển từ xa (xem `web-remote/README.md`) |
| `/logout_all` | Đăng xuất mọi thiết bị khỏi trang điều khiển từ xa (cũng có nút trong Cài đặt > Điều khiển từ xa) |
| `/cookie <cookie>` | Đổi cookie HRM. Bot xoá tin chứa cookie ngay khi nhận |
| `/help` | Danh sách lệnh |

## Điều khiển từ xa

Trang Next.js trên Vercel trong `web-remote/` cho phép check-in, check-out và xem trạng thái từ xa.
hrmgo chỉ gọi ra ngoài qua HTTPS, không cần mở cổng hay tunnel. Dữ liệu đi thẳng từ hrmgo lên Vercel và lưu trong Upstash Redis,
hrmgo không ghi file trạng thái nào. Cấu hình ở Cài đặt > Điều khiển từ xa, hướng dẫn triển khai ở `web-remote/README.md`.

## Bảo mật

- Cookie HRM, token bot, API key Redmine và mã bí mật điều khiển từ xa được mã hoá trong DB bằng `hrmgo.key`.
- Không bao giờ ghi cookie, token hay mật khẩu vào log.
- API web có bảo vệ CSRF (header tự đặt + `Sec-Fetch-Site`/Origin) và giới hạn số lần đăng nhập sai.
- Web dùng HTTP thuần: khi mở cho cả mạng, chỉ dùng trong mạng nội bộ tin cậy hoặc đặt sau reverse proxy HTTPS.

## Build

```
.\build.ps1                 # giao diện + hrmgo.exe
.\build.ps1 -Run            # build rồi chạy
.\build.ps1 -Check          # vet, test, tsc, lint trước khi build
.\build.ps1 -Target linux   # dist\linux-amd64
```

Giao diện web (`web/`) được build vào `internal/webui/dist` và nhúng vào binary.

Đóng gói mã nguồn: `.\zip-project.ps1` nén cả dự án thành một file zip cạnh thư mục hrmgo, bỏ mọi file trong `.gitignore` và luôn bỏ file `.env` thật (`-List` để xem trước, `-Source web-remote` để chỉ nén phần Vercel).

## Triển khai Ubuntu (systemd)

```
.\build.ps1 -Target linux
# chép dist\linux-amd64 lên server
sudo ./install.sh
journalctl -u hrmgo | grep 'MÃ CÀI ĐẶT'
```

Service chạy bằng user `hrmgo`, dữ liệu ở `/opt/hrmgo/data` (giữ nguyên khi cập nhật).

## Cấu trúc mã nguồn

| Thư mục | Nội dung |
|---|---|
| `cmd/hrmgo` | điểm vào |
| `internal/server` | ghép các thành phần |
| `internal/app` | nghiệp vụ: cài đặt, đăng nhập, session, chấm công, Redmine, điều khiển từ xa |
| `internal/hrm` | client HRM |
| `internal/redmine` | client Redmine |
| `internal/httpapi` | API REST (Gin) và phục vụ giao diện |
| `internal/bot`, `internal/telegram` | bot Telegram |
| `internal/report` | vẽ ảnh báo cáo cho Telegram |
| `internal/remote` | agent đồng bộ với trang điều khiển từ xa |
| `internal/store` | SQLite, mã hoá bí mật |
| `internal/sysinfo`, `internal/weather` | CPU/RAM/pin, thời tiết |
| `web/` | giao diện React |
| `web-remote/` | trang Next.js điều khiển từ xa |
| `deploy/` | systemd service và script cài đặt |

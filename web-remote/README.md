# HRM từ xa (Next.js trên Vercel)

Trang web nhỏ để check-in, check-out và xem trạng thái chấm công từ điện thoại hoặc máy khác.
Đăng nhập bằng lệnh `/login` của bot Telegram.

```
Trình duyệt ──HTTPS──▶ Vercel (Next.js) ──REST──▶ Upstash Redis ◀──HTTPS── hrmgo (máy công ty)
                         /api/state, /api/command               /api/agent/sync (hrmgo gọi ra, hỏi lệnh)
```

hrmgo chỉ gọi RA Vercel nên không cần mở cổng hay tunnel. Dữ liệu đi thẳng từ bộ nhớ hrmgo lên Vercel, không qua file nào.
Redis chỉ được truy cập từ Vercel, hrmgo không nói chuyện trực tiếp với Redis.

## Triển khai

> Hướng dẫn từng bước, kèm kiểm tra sau deploy và xử lý sự cố: [HUONG-DAN-VERCEL.md](HUONG-DAN-VERCEL.md). Nén cả dự án hrmgo (bỏ file trong .gitignore): chạy `zip-project.ps1` ở thư mục gốc hrmgo, xem mục 1.2 của hướng dẫn.

1. **Biến môi trường** (Vercel > Project > Settings > Environment Variables, chọn cả Production và Preview):

   | Biến | Giá trị |
   |---|---|
   | `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Vercel tự thêm khi nối Upstash DB với project (hoặc `UPSTASH_REDIS_REST_URL`/`_TOKEN`) |
   | `AGENT_SECRET` | chuỗi ngẫu nhiên >= 32 ký tự, dán cùng giá trị vào hrmgo |
   | `SESSION_SECRET` | chuỗi ngẫu nhiên >= 32 ký tự khác, ký cookie đăng nhập |

   Tạo chuỗi ngẫu nhiên (PowerShell):
   `[Convert]::ToBase64String((1..48 | % { Get-Random -Max 256 }) -as [byte[]])`

2. **Deploy** từ thư mục này:
   - Vercel CLI: `cd web-remote; npx vercel --prod`, hoặc
   - Git: đẩy repo lên GitHub, import vào Vercel và đặt **Root Directory** là `web-remote`.

   Sửa biến môi trường xong phải deploy lại thì mới có hiệu lực.

3. **hrmgo**: mở Cài đặt > Điều khiển từ xa, nhập địa chỉ trang (`https://<project>.vercel.app`) và `AGENT_SECRET`, bật rồi bấm Kiểm tra kết nối.

4. **Đăng nhập**: gửi `/login` cho bot Telegram, mở link nhận được (dùng một lần, hết hạn sau 3 phút). Phiên đăng nhập 30 ngày và tự gia hạn mỗi lần bạn mở trang. Bỏ không mở quá 30 ngày thì trang hỏi mật khẩu hrmgo (mật khẩu giao diện web) để gia hạn; quá 60 ngày thì cần link `/login` mới. Mất điện thoại hoặc nghi lộ link: gửi `/logout_all` cho bot hoặc bấm **Đăng xuất mọi thiết bị** trong Cài đặt > Điều khiển từ xa của hrmgo; mọi phiên bị huỷ, kể cả phiên đang chờ gia hạn bằng mật khẩu.

## Test local

1. `copy .env.example .env.local`, điền `KV_REST_API_URL`/`KV_REST_API_TOKEN` (Vercel > Storage > DB > tab `.env.local`, hoặc `npx vercel env pull .env.local`), `AGENT_SECRET`, `SESSION_SECRET`.
2. `npm run dev` (http://localhost:3000).
3. Trong hrmgo: địa chỉ `http://localhost:3000` (chỉ localhost được dùng http), mã bí mật là `AGENT_SECRET`.
4. Gửi `/login` cho bot, mở link trên chính máy đó.

## Cách hoạt động

- hrmgo gọi `POST /api/agent/sync` mỗi 20 giây khi không ai mở trang, mỗi 2 giây khi có người mở trang. Mỗi lần gọi đẩy ảnh chụp trạng thái (nếu có) và nhận lệnh đang chờ. Lệnh đầu tiên sau khi mở trang có thể mất tới 20 giây, các lệnh sau khoảng 2 giây.
- Lệnh hỗ trợ: `checkin`, `checkout`, `refresh`. Mọi lệnh đi qua cùng kiểm tra như web và bot (nút đang mở, session còn sống). Mỗi lệnh gửi thêm một tin Telegram để bạn biết.
- hrmgo bỏ lệnh cũ hơn 90 giây và lệnh trùng id.
- Ảnh chụp trạng thái lưu trong Redis (khoá `hrm:snapshot`, 7 ngày), không chứa cookie, token hay mã bí mật.

## Giao diện

Thanh điều hướng đáy có 4 tab, mỗi tab là một route trong `app/(app)/` dùng chung layout và `components/AppShell.tsx` (polling `/api/state`, gửi lệnh, toast thông báo kết quả), nên đổi tab không tải lại hay mất dữ liệu:

| Route | Nội dung |
|---|---|
| `/` | Hôm nay: vào/ra/đã làm/đi muộn, nút Check-in/Check-out |
| `/month` | Danh sách ngày trong tháng |
| `/schedule` | Lịch hẹn tự check-in/out (thêm, sửa, bật/tắt, xoá, lịch sử chạy). Cần hrmgo bản có lịch hẹn |
| `/account` | Session HRM, kết nối máy, đăng xuất |

Lệnh đi qua máy hrmgo nên lần đầu có thể trễ tới ~20 giây, giao diện hiện trạng thái chờ cho tới khi máy trả kết quả.

Giao diện dùng shadcn/ui bộ **base-nova** (cùng bộ với app `web`), dựng trên **Base UI** (`@base-ui/react`, dùng prop `render` thay cho `asChild`), Tailwind v4 và `tw-animate-css`. Màu là token oklch trung tính trong `app/globals.css`; dark mode bằng class `.dark` qua `next-themes` (chọn Hệ thống/Sáng/Tối ở tab Tài khoản). Thông báo kết quả lệnh dùng toast `sonner`. Màu ngữ nghĩa (thành công, cảnh báo) dùng lớp Tailwind trực tiếp kèm `dark:`, ví dụ `bg-emerald-500/15 text-emerald-700 dark:text-emerald-400`.

Thêm component shadcn: `npx shadcn@latest add <tên>` (ghi vào `components/ui/`).
## Mức dùng Upstash (gói miễn phí 500K lệnh/tháng)

Không ai mở trang: khoảng 2 lệnh mỗi 20 giây, tức khoảng 260K lệnh/tháng khi hrmgo chạy 24/7. Mở trang thì dày hơn, nhưng chỉ trong lúc mở. Nếu cần tiết kiệm, tăng `idlePoll` trong `internal/remote/agent.go`.

## Bảo mật

- Đăng nhập bằng mã dùng một lần, lưu dạng băm SHA-256, hết hạn sau 3 phút. Mã nằm ở phần `#` của link nên không gửi tới máy chủ và bản xem trước link của Telegram không dùng hết mã. Giới hạn 10 lần thử/5 phút theo IP.
- Cookie `HttpOnly`, `Secure`, `SameSite=Strict`, ký HS256.
- Request đổi dữ liệu phải có header `X-Requested-With` và `Sec-Fetch-Site: same-origin`.
- API của agent chỉ nhận `Authorization: Bearer <AGENT_SECRET>` (so sánh thời gian không đổi).
- Check-in/out: một lệnh cùng loại mỗi 15 giây, tối đa 12 lệnh/phút.
- Ai có `AGENT_SECRET` thì giả được hrmgo và đọc được trạng thái chấm công: đừng commit, đừng dán vào chat.

## Phát triển

```
npm install
npm test            # vitest: route, xác thực, CSRF, định dạng
npm run typecheck
npm run dev         # cần file .env.local theo .env.example
```

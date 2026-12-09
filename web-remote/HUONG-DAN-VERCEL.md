# Hướng dẫn build và deploy web-remote lên Vercel

Tài liệu này đi từ máy trắng đến lúc bấm Check-in từ điện thoại. Làm lần lượt từ mục 1. Nếu gặp lỗi, xem mục 13.

Tên nút và menu trên giao diện Vercel có thể khác đôi chút theo thời điểm, nhưng vị trí các mục (Settings, Storage, Environment Variables, Functions, Deployment Protection) ổn định.

## 0. Tổng quan

```
Điện thoại --HTTPS--> Vercel: giao diện Next.js + API (/api/...) <--HTTPS-- hrmgo (máy công ty)
                                       |
                                Upstash Redis (lưu ảnh chụp trạng thái, hàng đợi lệnh)
```

- `web-remote` là một app Next.js. Vercel build và chạy nó, cả giao diện lẫn các API.
- hrmgo chỉ gọi RA Vercel nên máy công ty không cần mở cổng hay dùng tunnel.
- Redis (Upstash) là nơi hai bên trao đổi dữ liệu. Chỉ Vercel nói chuyện với Redis.

Bạn cần có:

| Thứ | Ghi chú |
|---|---|
| Tài khoản Vercel | Gói Hobby là đủ cho một người dùng cá nhân. |
| Một kho Git (GitHub, GitLab hoặc Bitbucket) | Cách dễ nhất. Hoặc dùng Vercel CLI, xem mục 5.2. |
| Upstash Redis | Tạo ngay trong Vercel (mục 3), gói Free. |
| hrmgo bản mới, đã cấu hình bot Telegram | Bản có lịch hẹn, nghỉ phép/ngày lễ trong snapshot và gửi link đăng nhập qua Telegram. |
| Node.js 22 và git trên máy bạn | Chỉ để kiểm tra trước khi deploy và để chạy `zip-project.ps1`. |

## 1. Chuẩn bị mã nguồn

### 1.1. Kiểm tra trên máy (nên làm)

Chạy trong thư mục `web-remote`:

```powershell
npm ci               # cài đúng phiên bản theo package-lock.json
npm run typecheck    # kiểm tra kiểu
npm test             # chạy test
npm run build        # build giống hệt Vercel sẽ làm
```

`npm run build` thành công nghĩa là Vercel cũng build được. Các lỗi hay gặp xem mục 13.

### 1.2. Đóng gói bằng script zip (tuỳ chọn)

Script `zip-project.ps1` nằm ở **gốc dự án hrmgo** (cạnh `build.ps1`), không nằm trong `web-remote`. Nó nén **toàn bộ dự án hrmgo** (Go, giao diện `web`, `web-remote`...), chỉ lấy file KHÔNG bị `.gitignore` loại. Nó dùng danh sách file của git (kể cả các `.gitignore` lồng nhau) nên không có `node_modules`, `.next`, bản build, `hrmgo.exe`, `hrmgo.db`, `data/`, `*.key` hay `*.tsbuildinfo`.

Chạy ở thư mục gốc hrmgo:

```powershell
.\zip-project.ps1                              # tạo ..\hrmgo-yyyyMMdd-HHmmss.zip (cạnh thư mục hrmgo)
.\zip-project.ps1 -Output C:\Temp\hrmgo.zip    # chọn nơi lưu
.\zip-project.ps1 -List                        # chỉ liệt kê file sẽ nén, không tạo zip
.\zip-project.ps1 -NoRootFolder                # file nằm thẳng ở gốc zip, không bọc thư mục hrmgo/
.\zip-project.ps1 -Source web-remote           # chỉ nén riêng phần web-remote
```

Yêu cầu: đã cài git và thư mục nằm trong một git repo (nếu chưa, chạy `git init` một lần, không cần commit).

An toàn: file env thật (`.env`, `.env.local`, `.env.production`...) luôn bị bỏ khỏi gói, kể cả khi `.gitignore` chưa loại chúng, và script in cảnh báo. File mẫu `.env.example` vẫn được nén. Đừng gửi cho người khác các file này qua đường khác.

Lưu ý: Vercel Dashboard không nhận file zip để deploy. Zip dùng để sao lưu, chuyển sang máy khác, hoặc giải nén rồi đẩy lên Git (khi đó Root Directory trên Vercel là `web-remote`, xem mục 2).
### 1.3. Đưa mã lên Git

Nếu `web-remote` nằm trong một repo lớn (ví dụ cả `hrmgo`), bạn sẽ đặt Root Directory là `web-remote` ở mục 2. Nếu repo chỉ chứa `web-remote`, để trống Root Directory.

Trước khi commit, kiểm tra không có bí mật lọt vào:

```powershell
git status --short          # không được thấy .env.local
git ls-files | Select-String "\.env"   # chỉ được thấy .env.example
```

## 2. Tạo project trên Vercel

1. Vào https://vercel.com/new và chọn **Import** kho Git của bạn (lần đầu sẽ phải cho Vercel quyền truy cập kho).
2. Ở màn hình cấu hình:

   | Mục | Giá trị |
   |---|---|
   | Framework Preset | **Next.js** (Vercel tự nhận) |
   | Root Directory | `web-remote` nếu nằm trong repo lớn, ngược lại để trống. Bấm **Edit** để đổi. |
   | Build Command | để mặc định (`next build`) |
   | Install Command | để mặc định (`npm install`, dùng `package-lock.json`) |
   | Output Directory | để mặc định |
   | Node.js Version | `22.x`. `package.json` đã ghi `"engines": { "node": "22.x" }` nên Vercel tự chọn đúng. |

3. **Chưa bấm Deploy.** Mở mục **Environment Variables** và làm mục 3 và 4 trước. Nếu lỡ deploy trước thì không sao: trang vẫn lên nhưng các API trả lỗi 500 thiếu biến môi trường cho tới khi bạn thêm biến và deploy lại.

## 3. Tạo cơ sở dữ liệu Upstash Redis

1. Mở project vừa tạo, vào tab **Storage** (hoặc **Marketplace**) và chọn **Upstash** > **Redis** > **Create**.
2. Chọn:
   - Region: gần nhất với bạn, ví dụ **Singapore (ap-southeast-1)**. Nên cùng khu vực với Function Region ở mục 6.
   - Gói: **Free**.
3. Bấm **Connect Project**, chọn project của bạn, tick cả **Production** và **Preview** (và **Development** nếu muốn dùng `vercel env pull`).
4. Kiểm tra trong **Settings > Environment Variables** đã có `KV_REST_API_URL` và `KV_REST_API_TOKEN`. Code cũng chấp nhận tên `UPSTASH_REDIS_REST_URL` và `UPSTASH_REDIS_REST_TOKEN`.

Chỉ dùng cặp REST (`..._REST_API_URL` và `..._REST_API_TOKEN`). Không dùng `REDIS_URL` hay `KV_URL`, vì ứng dụng gọi Redis qua HTTPS.

## 4. Biến môi trường

Vào **Settings > Environment Variables** và thêm các biến sau. Chọn **Production** và **Preview**.

| Biến | Bắt buộc | Giá trị |
|---|---|---|
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Có | Tự thêm ở mục 3. |
| `AGENT_SECRET` | Có | Chuỗi ngẫu nhiên, **từ 32 ký tự** trở lên (tối thiểu 16). Dán đúng giá trị này vào hrmgo ở mục 8. |
| `SESSION_SECRET` | Có | Chuỗi ngẫu nhiên **từ 32 ký tự** trở lên, **khác** `AGENT_SECRET`. Dùng để ký cookie đăng nhập. |
| `WEATHER_LAT`, `WEATHER_LON` | Không | Toạ độ mặc định cho thẻ thời tiết, ví dụ `10.78` và `106.70`. Chỉ dùng khi không lấy được vị trí. |
| `WEATHER_PLACE` | Không | Tên hiển thị cho toạ độ trên, ví dụ `TP.HCM`. |

Tạo chuỗi ngẫu nhiên (PowerShell):

```powershell
[Convert]::ToBase64String((1..48 | % { Get-Random -Max 256 }) -as [byte[]])
```

Hoặc với openssl: `openssl rand -base64 48`. Chạy hai lần để có hai giá trị khác nhau.

Lưu ý:

- Bật **Sensitive** cho `AGENT_SECRET` và `SESSION_SECRET` nếu giao diện có tuỳ chọn này (giá trị sẽ không đọc lại được sau khi lưu, nên hãy cất một bản ở nơi an toàn).
- Dán giá trị không có khoảng trắng hay xuống dòng ở đầu hoặc cuối.
- **Mỗi lần thêm hoặc sửa biến môi trường phải deploy lại** thì mới có hiệu lực (Deployments > menu ba chấm > Redeploy).
- Thẻ thời tiết lấy vị trí theo thứ tự: toạ độ trình duyệt (khi bạn bấm "Dùng vị trí chính xác"), rồi ước lượng theo IP do Vercel cung cấp, rồi `WEATHER_*`, cuối cùng là Hà Nội. Khi chạy local không có thông tin IP của Vercel nên sẽ rơi về `WEATHER_*` hoặc Hà Nội.

## 5. Deploy

### 5.1. Qua Git (khuyên dùng)

Bấm **Deploy** ở màn hình mục 2 (hoặc push một commit lên nhánh production, thường là `main`). Vercel tự:

1. Cài thư viện (`npm install`).
2. Chạy `next build` (mất khoảng vài chục giây đến 1-2 phút).
3. Phát hành lên `https://<tên-project>.vercel.app`.

Mở tab **Deployments** > bấm vào lần deploy > **Build Logs**. Bản build đúng kết thúc bằng danh sách route, trong đó có `/api/agent/sync`, `/api/state`, `/api/command`, `/api/weather`, `/login`, `/month`, `/schedule`, `/account`.

Mỗi lần push về sau sẽ tự build và deploy lại. Push lên nhánh khác tạo bản **Preview** với địa chỉ riêng.

### 5.2. Qua Vercel CLI (không cần Git)

```powershell
npm i -g vercel          # hoặc dùng: npx vercel
cd web-remote
vercel login
vercel link              # chọn scope, tạo project mới hoặc nối project có sẵn
```

Thêm biến môi trường (CLI sẽ hỏi giá trị, dán vào rồi Enter):

```powershell
vercel env add AGENT_SECRET production
vercel env add AGENT_SECRET preview
vercel env add SESSION_SECRET production
vercel env add SESSION_SECRET preview
```

`KV_REST_API_URL` và `KV_REST_API_TOKEN` thêm tương tự, hoặc kết nối Upstash ở mục 3 (khuyên dùng vì Vercel tự điền). Rồi deploy:

```powershell
vercel --prod
```

CLI chỉ tải lên file không bị `.gitignore` (hoặc `.vercelignore` nếu có) loại, nên `.env.local` và `node_modules` không bị gửi đi. Để lấy biến môi trường về chạy local:

```powershell
vercel env pull .env.local
```

### 5.3. Từ file zip

Giải nén zip ở mục 1.2, vào thư mục `hrmgo` vừa giải nén, chạy `git init`, commit, đẩy lên một kho GitHub rồi làm theo mục 5.1 (nhớ đặt Root Directory là `web-remote`).

## 6. Chọn vùng chạy (Function Region)

Mặc định Vercel chạy hàm ở Washington D.C. (`iad1`), xa Việt Nam và xa Redis ở Singapore, làm mỗi request chậm thêm vài trăm mili giây.

1. **Settings > Functions > Function Region** (tên có thể là **Regions**).
2. Chọn **Singapore (`sin1`)**, hoặc Hong Kong (`hkg1`), cùng khu vực với Upstash.
3. Deploy lại.

Nếu gói của bạn không cho đổi vùng thì bỏ qua, ứng dụng vẫn chạy bình thường.

## 7. Deployment Protection

Vào **Settings > Deployment Protection**. Mặc định Vercel bảo vệ các bản **Preview** và địa chỉ riêng của từng lần deploy (dạng `ten-abc123-ten-ban.vercel.app`) bằng đăng nhập Vercel.

**Quan trọng:** hrmgo phải trỏ vào địa chỉ **Production** (`https://<tên-project>.vercel.app` hoặc tên miền riêng của bạn), không dùng địa chỉ riêng của một lần deploy. Nếu hrmgo bị Vercel chặn bằng trang đăng nhập, nó nhận mã 401 và báo nhầm là "mã bí mật không khớp".

## 8. Kết nối hrmgo

1. Build lại hrmgo từ mã nguồn mới nhất (ví dụ `go build ./cmd/hrmgo` hoặc dùng `build.ps1`) và chạy lại.
2. Mở giao diện hrmgo, vào **Cài đặt > Điều khiển từ xa** và điền:
   - **Địa chỉ trang**: `https://<tên-project>.vercel.app` (không có dấu `/` hay đường dẫn ở cuối).
   - **Mã bí mật**: đúng giá trị `AGENT_SECRET` ở mục 4.
   - Bật công tắc, lưu, rồi bấm **Kiểm tra kết nối**.
3. Kết quả đúng: hrmgo báo đã kết nối. Trong vòng khoảng 20 giây hrmgo gửi ảnh chụp trạng thái đầu tiên lên.

Nếu bot Telegram chưa cấu hình trong hrmgo thì phải làm trước (Cài đặt > Telegram), vì link đăng nhập được gửi qua đó.

## 9. Đăng nhập lần đầu

1. Mở `https://<tên-project>.vercel.app/login` trên điện thoại.
2. Bấm **Gửi link qua Telegram**. Trong khoảng 20 giây bot gửi cho bạn một link.
3. Mở link đó (dùng được một lần, hết hạn sau 3 phút) rồi bấm **Đăng nhập**.
4. Phiên đăng nhập 30 ngày và tự gia hạn mỗi lần bạn mở trang. Bỏ không mở quá 30 ngày thì trang hỏi mật khẩu hrmgo (mật khẩu giao diện web) để gia hạn; quá 60 ngày thì lặp lại bước 2.
5. Mất điện thoại hoặc nghi lộ link: gửi `/logout_all` cho bot hoặc bấm **Đăng xuất mọi thiết bị** trong Cài đặt > Điều khiển từ xa của hrmgo. Mọi phiên bị huỷ, kể cả phiên đang chờ gia hạn bằng mật khẩu.

Cách khác: gửi `/login` cho bot Telegram để nhận link ngay.

Thêm vào màn hình chính để dùng như app:

- iPhone (Safari): nút Chia sẻ > **Thêm vào Màn hình chính**.
- Android (Chrome): menu ba chấm > **Cài đặt ứng dụng** hoặc **Thêm vào màn hình chính**.

## 10. Kiểm tra sau khi deploy

Đặt biến cho tiện (PowerShell):

```powershell
$site = "https://<tên-project>.vercel.app"
$secret = "<AGENT_SECRET>"
```

| Kiểm tra | Lệnh | Kết quả đúng |
|---|---|---|
| Giao diện lên | mở `$site/login` | Thấy nút "Gửi link qua Telegram" |
| Chưa đăng nhập bị chặn | `curl.exe -s -o NUL -w "%{http_code}" "$site/api/state"` | In ra `401` |
| Agent xác thực được | xem bên dưới | JSON có `commands`, `active`, `loginRequest` |
| Agent sai mã | chạy lệnh trên với `$secret` sai | Báo lỗi 401 (Unauthorized) |

Gọi thử API của agent:

```powershell
Invoke-RestMethod -Method Post -Uri "$site/api/agent/sync" `
  -Headers @{ Authorization = "Bearer $secret" } `
  -ContentType "application/json" -Body "{}"
```

Kết quả mong đợi: `commands` rỗng, `active` là `False`, `loginRequest` là `False`.

Sau khi đăng nhập, các việc nên thử: tab **Hôm nay** có trạng thái "Máy trực tuyến", bấm làm mới; tab **Lịch hẹn** thêm một lịch tắt rồi xoá; tab **Tháng** có biểu đồ.

## 11. Cập nhật và vận hành

- **Cập nhật mã**: push lên Git, Vercel tự build và deploy. Xem tiến trình ở tab Deployments.
- **Quay lại bản cũ**: Deployments > chọn bản ổn định trước đó > **Promote to Production** (hoặc **Instant Rollback**).
- **Đổi `AGENT_SECRET`**: sửa trên Vercel, deploy lại, rồi sửa cùng giá trị trong hrmgo. Trong khoảng giữa hai bước hrmgo sẽ báo lỗi 401, là bình thường.
- **Đổi `SESSION_SECRET`**: mọi phiên đăng nhập hiện có hết hiệu lực, phải đăng nhập lại.
- **Xem log**: Project > **Logs**, hoặc `vercel logs <địa-chỉ-deploy>`. Log không chứa mã bí mật hay cookie.
- **Xoá dữ liệu**: trong bảng điều khiển Upstash. Dữ liệu chỉ là ảnh chụp trạng thái (giữ 7 ngày), hàng đợi lệnh và các khoá giới hạn tần suất, hrmgo tự tạo lại.
- **Tên miền riêng**: Settings > **Domains** > thêm tên miền, rồi nhớ đổi địa chỉ trong hrmgo.

## 12. Giới hạn và chi phí

- **Vercel Hobby** dành cho dự án cá nhân, phi thương mại. Hàm có giới hạn thời gian chạy ngắn, các API của ứng dụng đều trả lời trong dưới một giây nên không bị ảnh hưởng.
- **Upstash Free** có hạn mức khoảng 500 nghìn lệnh mỗi tháng (kiểm tra lại gói hiện hành trên Upstash). Khi không ai mở trang, hrmgo gọi mỗi 20 giây, tương đương khoảng 260 nghìn lệnh mỗi tháng nếu chạy 24/7. Mở trang thì dày hơn nhưng chỉ trong lúc mở. Muốn tiết kiệm, tăng `idlePoll` trong `internal/remote/agent.go` rồi build lại hrmgo.
- **Thời tiết** dùng Open-Meteo (miễn phí, không cần khoá), kết quả được cache 15 phút.
- Hrmgo chỉ làm mới đơn nghỉ phép và ngày lễ từ HRM mỗi 10 phút, nên đơn vừa được duyệt có thể mất đến chừng đó mới phản ánh vào biểu đồ.

## 13. Xử lý sự cố

| Triệu chứng | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| Build lỗi `ERESOLVE` khi cài thư viện | Xung đột phiên bản, hoặc thiếu `package-lock.json` | Đảm bảo `package-lock.json` đã commit, Node 22; chạy `npm ci` trên máy để tái hiện |
| Build đỏ ở bước TypeScript | Lỗi kiểu trong mã | Chạy `npm run typecheck` và `npm run build` trên máy, sửa rồi push |
| Mọi trang 404 hoặc không nhận ra Next.js | Root Directory sai | Settings > General > Root Directory, đặt đúng `web-remote` rồi Redeploy |
| API trả 500 "Thiếu biến môi trường KV_REST_API_URL..." | Chưa kết nối Upstash, hoặc chưa deploy lại sau khi thêm biến | Làm mục 3, rồi Redeploy |
| API trả 500 "SESSION_SECRET phải dài ít nhất 32 ký tự" | Biến thiếu hoặc quá ngắn | Tạo lại chuỗi ở mục 4, Redeploy |
| hrmgo báo "mã bí mật không khớp với AGENT_SECRET" | Giá trị khác nhau, có khoảng trắng thừa, hoặc đang trỏ vào địa chỉ bị Deployment Protection chặn | So lại giá trị hai bên; dùng địa chỉ Production (mục 7) |
| hrmgo báo "không tìm thấy /api/agent/sync" | Địa chỉ sai hoặc chưa deploy xong | Kiểm tra địa chỉ trong hrmgo, mở `$site/login` thử |
| Đăng xuất mọi thiết bị báo "không tìm thấy /api/agent/revoke" | Trang trên Vercel là bản cũ, chưa có chức năng này | Deploy lại `web-remote` bản mới nhất |
| Trang báo "Chưa nhận được dữ liệu" | hrmgo chưa bật điều khiển từ xa, đang tắt hoặc mất mạng | Kiểm tra mục 8, chờ tối đa 20 giây sau khi hrmgo kết nối |
| Bấm "Gửi link qua Telegram" nhưng không thấy tin | hrmgo đang tắt, bot chưa cấu hình, hoặc đang bị giới hạn tần suất (lỗi 429) | Mở hrmgo kiểm tra Telegram và kết nối từ xa; đợi vài phút; hoặc gửi `/login` cho bot |
| Đăng nhập xong bị đưa ra màn hình đăng nhập | Cookie `Secure` chỉ hoạt động trên HTTPS; hoặc `SESSION_SECRET` vừa đổi | Dùng địa chỉ `https://`; đăng nhập lại |
| Lệnh Check-in/out chờ rất lâu | hrmgo ở chế độ rảnh, hỏi lệnh 20 giây một lần | Bình thường với lệnh đầu tiên sau khi mở trang; các lệnh sau khoảng 2 giây |
| Biểu đồ vẫn báo muộn dù đã nghỉ phép | Đơn chưa được duyệt, hoặc hrmgo bản cũ chưa gửi dữ liệu nghỉ phép | Chỉ đơn có trạng thái Approved mới được tính; cập nhật hrmgo; đợi tối đa 10 phút |
| Thẻ thời tiết "ước lượng" hoặc sai thành phố | Vị trí lấy theo IP | Bấm "Dùng vị trí chính xác", hoặc đặt `WEATHER_LAT`, `WEATHER_LON`, `WEATHER_PLACE` |
| Sửa biến môi trường mà không thấy đổi | Chưa deploy lại | Redeploy |
| Bản Preview không hoạt động | Biến chưa được thêm cho môi trường Preview | Thêm biến cho Preview (mục 4) |
| Lỗi 500 hàng loạt sau một thời gian dùng | Hết hạn mức lệnh Redis của Upstash | Xem mức dùng trên Upstash, tăng `idlePoll` hoặc nâng gói |

Nếu vẫn chưa rõ, mở **Logs** của project trên Vercel, lọc theo `/api/` và đọc thông báo lỗi của lần gọi gần nhất. Phía hrmgo, xem nhật ký trong tab Logs của giao diện hrmgo.

## 14. Phụ lục: lệnh hay dùng

```powershell
npm run dev          # chạy local (http://localhost:3000), cần .env.local
npm run build        # build production
npm run typecheck    # kiểm tra kiểu
npm test             # chạy test
# Nén cả dự án hrmgo (chạy ở gốc hrmgo, không phải trong web-remote):  ..\zip-project.ps1
vercel               # deploy bản Preview
vercel --prod        # deploy Production
vercel env ls        # liệt kê biến môi trường
vercel env pull .env.local   # kéo biến về file local
vercel logs <địa-chỉ-deploy> # xem log
```

Tạo file `.env.local` để chạy local: `copy .env.example .env.local`, điền các biến ở mục 4 (file này đã nằm trong `.gitignore`, không bị commit và không bị nén vào zip).

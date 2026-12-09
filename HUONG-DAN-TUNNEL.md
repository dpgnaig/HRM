# Hướng dẫn: đưa hrmgo ra internet qua SSH tunnel và Caddy trên VPS

Tài liệu này ghi lại toàn bộ quá trình cấu hình (09/12/2026). Kết quả: dùng điện thoại (4G) mở được hrmgo đang chạy trên máy công ty, website cũ trên VPS vẫn chạy như trước.

> ⚠️ Không ghi mật khẩu basic auth, chuỗi băm `$2a$...`, token DuckDNS hay private key vào file này.

---

## 1. Tổng quan

```
Điện thoại ──HTTPS──> Caddy (VPS, :443) ──> 127.0.0.1:18080 (VPS) ──SSH tunnel──> hrmgo (máy công ty, 127.0.0.1:8080)
```

- Máy công ty nằm sau firewall nên không ai gọi vào được. Máy công ty **chủ động mở SSH ra VPS** (`ssh -R`), rồi VPS chuyển request ngược về qua kết nối đó.
- Caddy trên VPS nhận HTTPS, tự lấy chứng chỉ Let's Encrypt, chặn bằng basic auth, rồi chuyển tiếp vào cổng tunnel.
- Cổng 18080 chỉ nghe trên loopback của VPS, không lộ ra internet, không cần mở firewall.

### Vì sao website cũ không bị ảnh hưởng

- hrmgo dùng **tên miền riêng** (`ezhrmgo.duckdns.org`). Caddy chọn site theo tên miền.
- Cấu hình hrmgo nằm trong **file riêng** `/etc/caddy/hrmgo.caddy`. Caddyfile cũ chỉ thêm một dòng `import`.
- `systemctl reload caddy` áp cấu hình mới không ngắt kết nối. Cấu hình sai thì Caddy giữ cấu hình cũ.
- Cấu hình sshd mới chỉ áp dụng cho user `tunnel` (block `Match`), user `ubuntu` không đổi.

## 2. Thông số

| Mục | Giá trị |
| --- | --- |
| VPS | Oracle Cloud, 1 core / 1 GB RAM, Ubuntu (`ubuntu@quoteflow`), không dùng Docker |
| IP VPS | `141.147.169.225` |
| Host key VPS (ED25519) | `SHA256:hEz0Bjq3IhLBVuh4Nb2I+C3r8KlAdsBgAyh5JT7GwqM` |
| Caddy | v2.11.9, chạy bằng systemd: `caddy run --environ --config /etc/caddy/Caddyfile` |
| Website cũ (không sửa) | `apiquoteflow.duckdns.org` |
| Tên miền hrmgo | `ezhrmgo.duckdns.org` (DuckDNS, tên riêng, không dùng chung với website cũ) |
| Cổng tunnel trên VPS | `127.0.0.1:18080` |
| hrmgo trên máy công ty | `127.0.0.1:8080` (`-addr 127.0.0.1:8080`) |
| User SSH cho tunnel | `tunnel` (trên VPS) |
| Key tunnel (máy công ty) | `%USERPROFILE%\.ssh\hrmgo_tunnel` và `hrmgo_tunnel.pub` |
| File cấu hình Caddy cho hrmgo | `/etc/caddy/hrmgo.caddy` |

---

## Bước 0. Máy công ty: đặt mật khẩu web hrmgo

Mở `http://127.0.0.1:8080`, đặt mật khẩu web **trước khi** bật tunnel. Giữ hrmgo chạy với `-addr 127.0.0.1:8080`.

## Bước 1. VPS: kiểm tra trước khi sửa

```bash
systemctl cat caddy | grep ExecStart      # xem file config đang dùng
caddy version                              # >= 2.8 thì dùng được basic_auth
sudo ss -ltnp | grep 18080                 # không in gì = cổng trống
curl -sI https://apiquoteflow.duckdns.org | head -1   # mốc của website cũ
```

Kết quả thực tế:
- `ExecStart=/usr/bin/caddy run --environ --config /etc/caddy/Caddyfile`: không có `--resume`, Caddy đọc thẳng Caddyfile, sửa file là an toàn.
- `v2.11.9`: dùng được `basic_auth`.
- Cổng 18080 trống.

> Nếu `ExecStart` có `--resume` thì Caddy chạy cấu hình lưu tự động, reload từ Caddyfile có thể ghi đè cấu hình website cũ. Khi đó phải dừng lại xem xét.

> Chú ý gõ đúng `.org`. Lần đầu gõ nhầm `apiquoteflow.duckdns.com` ra `HTTP/2 302` của một tên miền khác.

## Bước 2. VPS: tạo user `tunnel` và cấu hình sshd

### 2.1. Tạo user

```bash
sudo adduser --disabled-password --gecos "" tunnel
sudo install -d -m 700 -o tunnel -g tunnel /home/tunnel/.ssh
sudo install -m 600 -o tunnel -g tunnel /dev/null /home/tunnel/.ssh/authorized_keys
```

### 2.2. Kiểm tra sshd có giới hạn user không

```bash
sudo sshd -T | grep -iE 'allowusers|allowgroups'
```
Nếu in ra danh sách thì thêm `tunnel` vào danh sách đó. Không in gì thì bỏ qua.

### 2.3. Thêm block `Match` (chỉ áp dụng cho user `tunnel`)

```bash
sudo cp /etc/ssh/sshd_config /etc/ssh/sshd_config.bak.$(date +%F)
sudo tee -a /etc/ssh/sshd_config > /dev/null <<'EOF'

Match User tunnel
    AllowTcpForwarding remote
    PermitTTY no
    X11Forwarding no
    ClientAliveInterval 30
    ClientAliveCountMax 3
EOF
sudo sshd -t && sudo systemctl restart ssh
```

Kiểm tra:
```bash
sudo sshd -T -C user=tunnel,host=x,addr=1.2.3.4 | grep -E 'allowtcpforwarding|permittty|clientaliveinterval'
```
Kết quả đúng: `allowtcpforwarding remote`, `permittty no`, `clientaliveinterval 30`.

> ⚠️ Giữ nguyên phiên SSH đang mở. Mở cửa sổ mới SSH vào bằng `ubuntu`, vào được rồi mới đóng phiên cũ.

## Bước 3. Máy công ty: tạo key cho tunnel

**cmd** (dấu nhắc `C:\Users\...>`):
```cmd
ssh-keygen -t ed25519 -f %USERPROFILE%\.ssh\hrmgo_tunnel -C hrmgo
type %USERPROFILE%\.ssh\hrmgo_tunnel.pub
```

**PowerShell**:
```powershell
Test-NetConnection 141.147.169.225 -Port 22
ssh-keygen -t ed25519 -f "$HOME\.ssh\hrmgo_tunnel" -C hrmgo
Get-Content "$HOME\.ssh\hrmgo_tunnel.pub"
```

Khi hỏi passphrase: nhấn Enter hai lần (không dùng `-N '""'` vì PowerShell 7 có thể truyền nguyên hai dấu `"` làm passphrase).

> ⚠️ Trong **cmd**, `$HOME` không được thay thành thư mục người dùng. Phải dùng `%USERPROFILE%`. Lỗi đã gặp: `Identity file $HOME\.ssh\hrmgo_tunnel not accessible` rồi `Permission denied (publickey)`.

### Thêm key vào VPS (một dòng duy nhất)

Thay `ssh-ed25519 AAAA... hrmgo` bằng đúng dòng vừa in ra:
```bash
echo 'restrict,port-forwarding,permitlisten="127.0.0.1:18080",command="/bin/false" ssh-ed25519 AAAA... hrmgo' \
  | sudo tee -a /home/tunnel/.ssh/authorized_keys
sudo cat /home/tunnel/.ssh/authorized_keys    # phải đúng 1 dòng
```

Với các tuỳ chọn này, key chỉ mở được đúng cổng `127.0.0.1:18080` trên VPS, không chạy được lệnh, không có shell.

## Bước 4. Thử tunnel bằng tay

Máy công ty (giữ cửa sổ này chạy; lần đầu gõ `yes` để lưu host key):

**cmd** (một dòng):
```cmd
ssh -N -i %USERPROFILE%\.ssh\hrmgo_tunnel -o ExitOnForwardFailure=yes -R 127.0.0.1:18080:127.0.0.1:8080 tunnel@141.147.169.225
```

**PowerShell**:
```powershell
ssh -N -i "$HOME\.ssh\hrmgo_tunnel" -o ExitOnForwardFailure=yes `
    -R 127.0.0.1:18080:127.0.0.1:8080 tunnel@141.147.169.225
```

Chạy đúng thì lệnh **không in gì và không thoát**.

Xác minh host key trên VPS (phải trùng fingerprint ở mục 2):
```bash
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```

Kiểm tra tunnel trên VPS:
```bash
curl -I http://127.0.0.1:18080
```
Kết quả thực tế: `HTTP/1.1 200 OK` kèm các header bảo mật của hrmgo (`Content-Security-Policy`, `X-Frame-Options: DENY`...). Tunnel đã thông.

## Bước 5. Tạo tên miền DuckDNS riêng cho hrmgo

Không dùng chung `apiquoteflow` để hrmgo tách hẳn khỏi website cũ.

1. Vào `https://www.duckdns.org`, đăng nhập đúng tài khoản đang giữ `apiquoteflow` (miễn phí tối đa 5 tên).
2. Gõ `ezhrmgo` vào ô **sub domain**, bấm **add domain**.
3. ⚠️ Ô **current ip** tự điền IP máy đang dùng (IP public công ty). Sửa thành `141.147.169.225`, bấm **update ip**.
4. Không chia sẻ **token** DuckDNS với ai.

Kiểm tra trên VPS (TTL 60 giây, chưa đúng thì đợi 1 phút):
```bash
getent hosts ezhrmgo.duckdns.org     # phải ra 141.147.169.225
```

> DNS của công ty vẫn phân giải DuckDNS bình thường (`Resolve-DnsName apiquoteflow.duckdns.org` ra `141.147.169.225`). Dù vậy máy công ty không cần dùng tên miền: tunnel nối thẳng bằng IP. Chỉ điện thoại dùng tên miền.

## Bước 6. VPS: thêm site hrmgo vào Caddy

### 6.1. Sao lưu và tạo mật khẩu basic auth

```bash
sudo cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak.$(date +%F)
caddy hash-password          # nhập mật khẩu 2 lần, copy chuỗi băm $2a$14$... in ra
```

### 6.2. Tạo file riêng `/etc/caddy/hrmgo.caddy`

```bash
sudo nano /etc/caddy/hrmgo.caddy
```
```
ezhrmgo.duckdns.org {
    encode gzip
    basic_auth {
        admin <chuỗi băm từ caddy hash-password>
    }
    reverse_proxy 127.0.0.1:18080
}
```

- Ghi chuỗi băm bằng `nano`. Không dùng `echo`/`tee` với nháy kép vì shell sẽ hiểu `$` trong chuỗi băm là biến.
- Chuỗi băm dài khoảng 60 ký tự, một dòng, không có nháy hay khoảng trắng thừa.

```bash
sudo chown root:caddy /etc/caddy/hrmgo.caddy
sudo chmod 640 /etc/caddy/hrmgo.caddy
```

### 6.3. Import vào Caddyfile, kiểm tra rồi reload

```bash
grep -q 'import /etc/caddy/hrmgo.caddy' /etc/caddy/Caddyfile \
  || echo 'import /etc/caddy/hrmgo.caddy' | sudo tee -a /etc/caddy/Caddyfile
tail -3 /etc/caddy/Caddyfile        # dòng import nằm riêng, ngoài mọi dấu { }
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
```

Chỉ khi báo `Valid configuration` mới chạy:
```bash
sudo systemctl reload caddy
journalctl -u caddy -n 40 --no-pager | grep -iE 'ezhrmgo|certificate|error'
curl -sI https://apiquoteflow.duckdns.org | head -1   # website cũ, phải như mốc ở Bước 1
curl -sI https://ezhrmgo.duckdns.org | head -1        # mong đợi: HTTP/2 401
```

`401` nghĩa là chứng chỉ đã lấy được và basic auth đang chặn đúng.

## Bước 7. Kiểm tra bằng điện thoại (4G)

Tắt Wi-Fi, mở `https://ezhrmgo.duckdns.org`. Có **hai lớp mật khẩu khác nhau**:

1. **Hộp basic auth (Caddy)**
   - Username: `admin` (chữ đứng trước chuỗi băm trong `hrmgo.caddy`).
   - Password=[REDACTED_PASSWORD] mật khẩu gốc đã gõ khi chạy `caddy hash-password`, **không phải** chuỗi `$2a$14$...`.
2. **Trang đăng nhập hrmgo**: mật khẩu web đặt ở Bước 0.

Đăng nhập xong, bấm refresh thử. Nếu bấm nút bị **403**, nhiều khả năng do `csrfGuard` (kiểm tra `Sec-Fetch-Site`/Origin) chặn, cần sửa phía code.

### Quên mật khẩu basic auth

Chuỗi băm không giải ngược được, phải tạo mới:
```bash
caddy hash-password                  # nhập mật khẩu mới, copy chuỗi băm
sudo nano /etc/caddy/hrmgo.caddy     # thay chuỗi băm cũ (đổi luôn username nếu muốn)
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo systemctl reload caddy
```
Trình duyệt có thể nhớ lần nhập sai: mở tab ẩn danh rồi vào lại.

Đúng mật khẩu mà vẫn không vào được, kiểm tra file:
```bash
sudo cat /etc/caddy/hrmgo.caddy | sed -n '3,5p' | cat -A
```
Cuối dòng chuỗi băm chỉ được có `$`, không có `^M` hay khoảng trắng thừa.

## Bước 8. Máy công ty: cho tunnel tự chạy

Tắt lệnh `ssh` chạy tay ở Bước 4, tạo `C:\hrmgo\tunnel.ps1`:
```powershell
while ($true) {
  ssh -N -i "$HOME\.ssh\hrmgo_tunnel" `
      -o ServerAliveInterval=30 -o ServerAliveCountMax=3 `
      -o ExitOnForwardFailure=yes -o StrictHostKeyChecking=yes `
      -R 127.0.0.1:18080:127.0.0.1:8080 tunnel@141.147.169.225
  Start-Sleep -Seconds 10
}
```

Script chạy bằng PowerShell nên `$HOME` dùng được. `StrictHostKeyChecking=yes` dựa vào host key đã lưu ở Bước 4.

Đăng ký chạy khi đăng nhập Windows:
```powershell
schtasks /Create /TN "hrmgo-tunnel" /SC ONLOGON /RL LIMITED /TR "powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File C:\hrmgo\tunnel.ps1"
schtasks /Run /TN "hrmgo-tunnel"
```

Kiểm tra trên VPS: `curl -I http://127.0.0.1:18080` ra `200`.

---

## Xử lý sự cố

| Triệu chứng | Nguyên nhân / cách xử lý |
| --- | --- |
| `Identity file $HOME\.ssh\hrmgo_tunnel not accessible` | Đang chạy trong cmd. Dùng `%USERPROFILE%` hoặc chuyển sang PowerShell. |
| `Permission denied (publickey)` | Key không được gửi hoặc chưa có trong `authorized_keys`. Xem `sudo journalctl -u ssh -n 30 --no-pager`. Log có `locked` thì chạy `sudo usermod -p '*' tunnel`. |
| `remote port forwarding failed` | Sai `permitlisten="127.0.0.1:18080"` trong `authorized_keys`, hoặc cổng 18080 trên VPS đang bị chiếm (`sudo ss -ltnp`). |
| `curl` trên VPS báo `Connection refused` | Tunnel chưa chạy, hoặc hrmgo trên máy công ty không nghe ở `127.0.0.1:8080`. |
| Caddy báo `challenge failed` / `timeout` | DNS `ezhrmgo.duckdns.org` chưa trỏ về `141.147.169.225`. |
| Basic auth không nhận mật khẩu | Nhập mật khẩu gốc, không phải chuỗi băm. Xem mục "Quên mật khẩu basic auth". |
| 403 khi bấm nút trong hrmgo | `csrfGuard` chặn, cần sửa phía code. |

## Lưu ý vận hành

- **Giới hạn đăng nhập sai**: qua tunnel, hrmgo thấy mọi request đến từ `127.0.0.1`, nên giới hạn "10 lần sai / 5 phút" tính chung cho tất cả. Basic auth chặn người lạ từ trước nên thực tế không sao, nhưng tự gõ sai nhiều lần thì phải chờ 5 phút.
- **IP của VPS**: nếu là Reserved Public IP thì không đổi. Nếu là Ephemeral IP, stop/start instance có thể đổi IP; khi đó sửa IP cho cả `apiquoteflow` và `ezhrmgo` trên DuckDNS, và sửa IP trong `tunnel.ps1`. Xem loại IP ở Oracle Console > Instance > Attached VNICs > IPv4 Addresses.
- **Quy định công ty**: mở SSH tunnel từ máy công ty ra ngoài có thể nằm trong phạm vi quy định IT. Tự cân nhắc.
- **Tài nguyên**: tunnel SSH vài MB RAM, Caddy thêm một site gần như không tốn thêm. 1 core / 1 GB là đủ.

## Gỡ bỏ / hoàn tác

VPS, gỡ site hrmgo khỏi Caddy (website cũ không bị ảnh hưởng):
```bash
sudo sed -i '\|import /etc/caddy/hrmgo.caddy|d' /etc/caddy/Caddyfile
sudo systemctl reload caddy
```
Hoặc khôi phục bản sao lưu:
```bash
sudo cp /etc/caddy/Caddyfile.bak.<ngày> /etc/caddy/Caddyfile && sudo systemctl reload caddy
```

Máy công ty, tắt tunnel:
```powershell
schtasks /Delete /TN "hrmgo-tunnel" /F
```

VPS, thu hồi quyền tunnel: xoá dòng key trong `/home/tunnel/.ssh/authorized_keys` (hoặc `sudo deluser --remove-home tunnel` và xoá block `Match User tunnel` trong `/etc/ssh/sshd_config`, rồi `sudo sshd -t && sudo systemctl restart ssh`).

DuckDNS: xoá tên `ezhrmgo` nếu không dùng nữa.

---

## Trạng thái (09/12/2026)

- [x] Bước 1: kiểm tra VPS (Caddy v2.11.9, không `--resume`, cổng 18080 trống)
- [x] Bước 2: user `tunnel` + sshd
- [x] Bước 3: key `hrmgo_tunnel`
- [x] Bước 4: tunnel chạy tay, `curl` trên VPS ra `200 OK`
- [x] Bước 5: tên miền `ezhrmgo.duckdns.org`
- [x] Bước 6: site Caddy `/etc/caddy/hrmgo.caddy`
- [ ] Bước 7: đăng nhập qua 4G (đã hiện hộp basic auth, đang đăng nhập)
- [ ] Bước 8: tunnel tự chạy bằng Task Scheduler

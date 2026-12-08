#!/usr/bin/env bash
# Cài đặt hoặc cập nhật hrmgo thành systemd service.
# Chạy trong thư mục chứa: hrmgo (binary), hrmgo.service
#   sudo ./install.sh
# Dữ liệu trong /opt/hrmgo/data được giữ nguyên khi cập nhật.
set -euo pipefail

DIR=/opt/hrmgo
SVC=/etc/systemd/system/hrmgo.service

[ "$(id -u)" -eq 0 ] || { echo "Cần chạy bằng sudo"; exit 1; }
[ -f hrmgo ] || { echo "Thiếu file binary 'hrmgo'"; exit 1; }
[ -f hrmgo.service ] || { echo "Thiếu file 'hrmgo.service'"; exit 1; }

id hrmgo >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin hrmgo

install -d -o hrmgo -g hrmgo -m 700 "$DIR" "$DIR/data"
install -o root -g root -m 755 hrmgo "$DIR/hrmgo"
install -o root -g root -m 644 hrmgo.service "$SVC"

systemctl daemon-reload
systemctl enable hrmgo
systemctl restart hrmgo
sleep 2
systemctl --no-pager status hrmgo || true

echo
echo "Mở http://<địa-chỉ-máy-này>:8080 để cài đặt lần đầu."
echo "Mã cài đặt (cần nhập ở bước tạo mật khẩu) nằm trong log:"
echo "  journalctl -u hrmgo | grep 'MÃ CÀI ĐẶT'"
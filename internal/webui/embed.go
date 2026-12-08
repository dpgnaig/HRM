// Package webui nhúng giao diện web đã build (thư mục dist) vào binary.
// Build giao diện bằng `npm run build` trong thư mục web ở gốc dự án; kết quả ghi vào đây.
package webui

import (
	"embed"
	"io/fs"
)

//go:embed all:dist
var files embed.FS

// Dist trả về hệ thống file chứa index.html và assets.
func Dist() fs.FS {
	sub, err := fs.Sub(files, "dist")
	if err != nil {
		panic(err) // đường dẫn cố định, không thể lỗi
	}
	return sub
}

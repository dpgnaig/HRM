// Package store là lớp lưu trữ SQLite của một người dùng: cài đặt (bí mật được mã hoá),
// sự kiện, phiên đăng nhập web và chấm công đã lưu.
package store

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	_ "modernc.org/sqlite" // driver SQLite thuần Go, không cần cgo
)

// Store là kho dữ liệu. An toàn khi dùng từ nhiều goroutine.
type Store struct {
	db   *sql.DB
	aead cipher.AEAD
}

const schema = `
CREATE TABLE IF NOT EXISTS settings (
	key   TEXT PRIMARY KEY,
	value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
	id      INTEGER PRIMARY KEY AUTOINCREMENT,
	ts      INTEGER NOT NULL,
	level   TEXT NOT NULL,
	kind    TEXT NOT NULL,
	message TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_ts ON events(ts);

CREATE TABLE IF NOT EXISTS web_sessions (
	token_hash TEXT PRIMARY KEY,
	created_at INTEGER NOT NULL,
	expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS attendance (
	day        TEXT PRIMARY KEY, -- ISO yyyy-mm-dd nếu đọc được, nếu không thì giữ nguyên giá trị HRM trả về
	raw_date   TEXT NOT NULL,
	in_time    TEXT NOT NULL,
	status_in  TEXT NOT NULL,
	out_time   TEXT NOT NULL,
	status_out TEXT NOT NULL,
	leave      TEXT NOT NULL,
	fetched_at INTEGER NOT NULL
);
`

// KeySize là độ dài khoá mã hoá (AES-256).
const KeySize = 32

// LoadOrCreateKey đọc khoá mã hoá từ file, hoặc tạo khoá ngẫu nhiên mới nếu chưa có.
// File khoá nằm riêng với file DB (quyền 0600) nên một bản sao DB đơn lẻ không lộ bí mật.
func LoadOrCreateKey(path string) ([]byte, error) {
	data, err := os.ReadFile(path)
	if err == nil {
		key, derr := hex.DecodeString(strings.TrimSpace(string(data)))
		if derr != nil || len(key) != KeySize {
			return nil, fmt.Errorf("file khoá %s hỏng (cần %d byte dạng hex)", path, KeySize)
		}
		return key, nil
	}
	if !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	key := make([]byte, KeySize)
	if _, err := rand.Read(key); err != nil {
		return nil, err
	}
	if err := os.WriteFile(path, []byte(hex.EncodeToString(key)+"\n"), 0o600); err != nil {
		return nil, err
	}
	return key, nil
}

// Open mở (hoặc tạo mới) cơ sở dữ liệu SQLite. key dùng để mã hoá các giá trị bí mật.
func Open(path string, key []byte) (*Store, error) {
	if len(key) != KeySize {
		return nil, fmt.Errorf("khoá mã hoá phải dài %d byte", KeySize)
	}
	blk, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(blk)
	if err != nil {
		return nil, err
	}
	dsn := "file:" + path + "?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)"
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1) // SQLite chỉ có một writer; một kết nối tránh lỗi "database is locked"
	if _, err := db.Exec(schema); err != nil {
		db.Close()
		return nil, fmt.Errorf("khởi tạo cơ sở dữ liệu %s: %w", path, err)
	}
	if err := os.Chmod(path, 0o600); err != nil && !errors.Is(err, os.ErrNotExist) {
		db.Close()
		return nil, err
	}
	return &Store{db: db, aead: aead}, nil
}

// Close đóng kho.
func (s *Store) Close() error { return s.db.Close() }

// ---- cài đặt ----

// Get đọc một cài đặt dạng thường.
func (s *Store) Get(key string) (string, bool) {
	var v string
	if err := s.db.QueryRow("SELECT value FROM settings WHERE key = ?", key).Scan(&v); err != nil {
		return "", false
	}
	return v, true
}

// Set ghi một cài đặt dạng thường.
func (s *Store) Set(key, value string) error {
	_, err := s.db.Exec(`INSERT INTO settings (key, value) VALUES (?, ?)
		ON CONFLICT(key) DO UPDATE SET value = excluded.value`, key, value)
	return err
}

// Delete xoá một cài đặt.
func (s *Store) Delete(key string) error {
	_, err := s.db.Exec("DELETE FROM settings WHERE key = ?", key)
	return err
}

// SetSecret mã hoá rồi ghi một giá trị bí mật (cookie, token). Bản mã gắn với tên khoá.
func (s *Store) SetSecret(key, plain string) error {
	nonce := make([]byte, s.aead.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return err
	}
	out := s.aead.Seal(nonce, nonce, []byte(plain), []byte(key))
	return s.Set(key, base64.StdEncoding.EncodeToString(out))
}

// GetSecret đọc và giải mã một giá trị bí mật. ok=false nếu chưa có.
func (s *Store) GetSecret(key string) (plain string, ok bool, err error) {
	enc, found := s.Get(key)
	if !found || enc == "" {
		return "", false, nil
	}
	raw, derr := base64.StdEncoding.DecodeString(enc)
	n := s.aead.NonceSize()
	if derr != nil || len(raw) < n {
		return "", false, errors.New("giá trị lưu không hợp lệ")
	}
	b, derr := s.aead.Open(nil, raw[:n], raw[n:], []byte(key))
	if derr != nil {
		return "", false, errors.New("không giải mã được (file khoá không khớp với cơ sở dữ liệu)")
	}
	return string(b), true, nil
}

// ---- sự kiện (log hiển thị trên web) ----

// Event là một dòng log hoạt động.
type Event struct {
	ID      int64     `json:"id"`
	TS      time.Time `json:"ts"`
	Level   string    `json:"level"`
	Kind    string    `json:"kind"`
	Message string    `json:"message"`
}

// AddEvent ghi một sự kiện. Lỗi ghi bị bỏ qua có chủ đích: ghi log không được làm hỏng thao tác chính.
func (s *Store) AddEvent(level, kind, msg string) {
	s.db.Exec("INSERT INTO events (ts, level, kind, message) VALUES (?,?,?,?)", time.Now().Unix(), level, kind, msg)
}

// EventQuery là bộ lọc sự kiện. Giá trị rỗng nghĩa là không lọc.
type EventQuery struct {
	Level    string
	Kind     string
	From, To time.Time
	Before   int64 // phân trang: chỉ lấy id nhỏ hơn
	Limit    int
}

// Events trả về sự kiện mới nhất trước.
func (s *Store) Events(q EventQuery) ([]Event, error) {
	var where []string
	var args []any
	if q.Level != "" {
		where, args = append(where, "level = ?"), append(args, q.Level)
	}
	if q.Kind != "" {
		where, args = append(where, "kind = ?"), append(args, q.Kind)
	}
	if !q.From.IsZero() {
		where, args = append(where, "ts >= ?"), append(args, q.From.Unix())
	}
	if !q.To.IsZero() {
		where, args = append(where, "ts < ?"), append(args, q.To.Unix())
	}
	if q.Before > 0 {
		where, args = append(where, "id < ?"), append(args, q.Before)
	}
	if q.Limit <= 0 || q.Limit > 500 {
		q.Limit = 100
	}
	sqlq := "SELECT id, ts, level, kind, message FROM events"
	if len(where) > 0 {
		sqlq += " WHERE " + strings.Join(where, " AND ")
	}
	sqlq += " ORDER BY id DESC LIMIT ?"
	rows, err := s.db.Query(sqlq, append(args, q.Limit)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Event{}
	for rows.Next() {
		var e Event
		var ts int64
		if err := rows.Scan(&e.ID, &ts, &e.Level, &e.Kind, &e.Message); err != nil {
			return nil, err
		}
		e.TS = time.Unix(ts, 0)
		out = append(out, e)
	}
	return out, rows.Err()
}

// ClearEvents xoá toàn bộ sự kiện.
func (s *Store) ClearEvents() error {
	_, err := s.db.Exec("DELETE FROM events")
	return err
}

// ResetAll xoá mọi dữ liệu: cài đặt (gồm mật khẩu, cookie, token), sự kiện, phiên web và chấm công.
// File khoá mã hoá được giữ nguyên.
func (s *Store) ResetAll() error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, t := range []string{"settings", "events", "web_sessions", "attendance"} {
		if _, err := tx.Exec("DELETE FROM " + t); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// PruneEvents xoá sự kiện cũ hơn mốc before.
func (s *Store) PruneEvents(before time.Time) (int64, error) {
	res, err := s.db.Exec("DELETE FROM events WHERE ts < ?", before.Unix())
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// ---- phiên đăng nhập web ----

// WebSessionTTL là thời gian sống của phiên web. Mỗi lần dùng được gia hạn (xem RefreshWebSession),
// nên người dùng thường xuyên không bao giờ bị hỏi lại mật khẩu.
const WebSessionTTL = 30 * 24 * time.Hour

func hashHex(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

// NewWebSession tạo phiên đăng nhập web, trả về token (chỉ lưu băm của token).
func (s *Store) NewWebSession() (string, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	token := base64.RawURLEncoding.EncodeToString(raw)
	now := time.Now()
	_, err := s.db.Exec("INSERT INTO web_sessions (token_hash, created_at, expires_at) VALUES (?,?,?)",
		hashHex(token), now.Unix(), now.Add(WebSessionTTL).Unix())
	return token, err
}

// WebSessionValid cho biết token còn hiệu lực không.
func (s *Store) WebSessionValid(token string) bool {
	valid, _ := s.RefreshWebSession(token)
	return valid
}

// RefreshWebSession kiểm tra token và gia hạn thêm WebSessionTTL nếu đã qua hơn một giờ kể từ lần gia hạn trước
// (để không ghi DB ở mọi request). refreshed=true khi cần đặt lại cookie với thời hạn mới.
func (s *Store) RefreshWebSession(token string) (valid, refreshed bool) {
	if token == "" {
		return false, false
	}
	h := hashHex(token)
	var exp int64
	if err := s.db.QueryRow("SELECT expires_at FROM web_sessions WHERE token_hash = ?", h).Scan(&exp); err != nil {
		return false, false
	}
	now := time.Now()
	if now.Unix() > exp {
		return false, false
	}
	if time.Unix(exp, 0).Sub(now) < WebSessionTTL-time.Hour {
		if _, err := s.db.Exec("UPDATE web_sessions SET expires_at = ? WHERE token_hash = ?", now.Add(WebSessionTTL).Unix(), h); err == nil {
			refreshed = true
		}
	}
	return true, refreshed
}

// DeleteAllWebSessions huỷ mọi phiên (khi đổi mật khẩu hoặc đặt lại).
func (s *Store) DeleteAllWebSessions() {
	s.db.Exec("DELETE FROM web_sessions")
}

// PruneAuth xoá phiên đã hết hạn.
func (s *Store) PruneAuth() {
	s.db.Exec("DELETE FROM web_sessions WHERE expires_at < ?", time.Now().Unix())
}

// ---- chấm công lưu tạm ----

// Attendance là chấm công của một ngày.
type Attendance struct {
	Day       string    `json:"day"`  // ISO nếu đọc được
	Date      string    `json:"date"` // nguyên văn từ HRM
	In        string    `json:"in"`
	StatusIn  string    `json:"status_in"`
	Out       string    `json:"out"`
	StatusOut string    `json:"status_out"`
	Leave     string    `json:"leave"`
	FetchedAt time.Time `json:"fetched_at"`
}

// SaveAttendance ghi đè các ngày vừa lấy được từ HRM (khoá là ngày ISO).
func (s *Store) SaveAttendance(rows []Attendance) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	now := time.Now().Unix()
	for _, a := range rows {
		if _, err := tx.Exec(`INSERT INTO attendance (day, raw_date, in_time, status_in, out_time, status_out, leave, fetched_at)
			VALUES (?,?,?,?,?,?,?,?)
			ON CONFLICT(day) DO UPDATE SET raw_date = excluded.raw_date, in_time = excluded.in_time,
				status_in = excluded.status_in, out_time = excluded.out_time, status_out = excluded.status_out,
				leave = excluded.leave, fetched_at = excluded.fetched_at`,
			a.Day, a.Date, a.In, a.StatusIn, a.Out, a.StatusOut, a.Leave, now); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// ClearAttendance xoá toàn bộ chấm công đã lưu (khi đổi sang nhân viên khác).
func (s *Store) ClearAttendance() error {
	_, err := s.db.Exec("DELETE FROM attendance")
	return err
}

// LoadAttendance đọc chấm công đã lưu trong khoảng [from, to] (ISO yyyy-mm-dd).
func (s *Store) LoadAttendance(from, to string) ([]Attendance, error) {
	rows, err := s.db.Query(`SELECT day, raw_date, in_time, status_in, out_time, status_out, leave, fetched_at
		FROM attendance WHERE day >= ? AND day <= ? ORDER BY day`, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Attendance{}
	for rows.Next() {
		var a Attendance
		var ts int64
		if err := rows.Scan(&a.Day, &a.Date, &a.In, &a.StatusIn, &a.Out, &a.StatusOut, &a.Leave, &ts); err != nil {
			return nil, err
		}
		a.FetchedAt = time.Unix(ts, 0)
		out = append(out, a)
	}
	return out, rows.Err()
}

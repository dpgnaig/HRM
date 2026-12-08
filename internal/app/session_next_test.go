package app

import (
	"testing"
	"time"
)

func TestSessionInfoNextPing(t *testing.T) {
	s := &Session{start: time.Now(), lastOK: time.Now()}
	if got := s.Info(time.Minute); got.NextPing != nil {
		t.Fatalf("chưa lên lịch mà NextPing = %v", got.NextPing)
	}

	at := time.Now().Add(90 * time.Second)
	s.setNext(at)
	got := s.Info(time.Minute)
	if got.NextPing == nil || !got.NextPing.Equal(at) {
		t.Fatalf("NextPing = %v, muốn %v", got.NextPing, at)
	}

	s.markExpired()
	if got := s.Info(time.Minute); got.State != "expired" || got.NextPing != nil {
		t.Fatalf("hết hạn phải bỏ NextPing: %+v", got)
	}
}

package weather

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
)

const sample = `{"current":{"temperature_2m":30.46,"apparent_temperature":35.1,"relative_humidity_2m":71.4,"weather_code":61,"wind_speed_10m":9.2},
"daily":{"temperature_2m_max":[33.2],"temperature_2m_min":[26.04],"precipitation_probability_max":[80]}}`

func TestGetParsesAndCaches(t *testing.T) {
	var hits atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		if r.URL.Query().Get("latitude") != "21.03" || r.URL.Query().Get("longitude") != "105.83" {
			t.Errorf("toạ độ chưa được làm tròn: %s", r.URL.RawQuery)
		}
		_, _ = w.Write([]byte(sample))
	}))
	defer srv.Close()

	c := NewClient()
	c.Base = srv.URL
	got, err := c.Get(context.Background(), 21.0278, 105.8342)
	if err != nil {
		t.Fatal(err)
	}
	if got.Temp != 30.5 || got.Humidity != 71 || got.Code != 61 || got.TempMax != 33.2 || got.TempMin != 26 || got.RainChance != 80 {
		t.Errorf("parse sai: %+v", got)
	}
	if _, err := c.Get(context.Background(), 21.0278, 105.8342); err != nil {
		t.Fatal(err)
	}
	if hits.Load() != 1 {
		t.Errorf("gọi upstream %d lần, muốn 1 (cache)", hits.Load())
	}
}

func TestGetErrors(t *testing.T) {
	c := NewClient()
	if _, err := c.Get(context.Background(), 91, 0); err == nil {
		t.Error("toạ độ ngoài phạm vi phải lỗi")
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(500) }))
	defer srv.Close()
	c.Base = srv.URL
	if _, err := c.Get(context.Background(), 10, 10); err == nil {
		t.Error("upstream 500 phải lỗi")
	}
}

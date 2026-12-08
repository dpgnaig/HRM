// Package weather lấy dự báo hôm nay từ Open-Meteo (miễn phí, không cần API key).
package weather

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"sync"
	"time"
)

const (
	baseURL  = "https://api.open-meteo.com/v1/forecast"
	cacheTTL = 15 * time.Minute
	maxBody  = 1 << 20
)

// Today là dự báo hôm nay tại một toạ độ.
type Today struct {
	Temp        float64 `json:"temp"`
	FeelsLike   float64 `json:"feels_like"`
	Humidity    int     `json:"humidity"`
	WindKmh     float64 `json:"wind_kmh"`
	Code        int     `json:"code"` // mã thời tiết WMO
	TempMax     float64 `json:"temp_max"`
	TempMin     float64 `json:"temp_min"`
	RainChance  int     `json:"rain_chance"` // xác suất mưa lớn nhất trong ngày, %
	UpdatedAtMs int64   `json:"updated_at_ms"`
}

// Client gọi Open-Meteo và nhớ kết quả theo toạ độ trong 15 phút.
type Client struct {
	HTTP *http.Client
	// Base thay được trong test.
	Base string

	mu    sync.Mutex
	cache map[string]cached
}

type cached struct {
	at time.Time
	v  Today
}

func NewClient() *Client {
	return &Client{HTTP: &http.Client{Timeout: 8 * time.Second}, Base: baseURL, cache: map[string]cached{}}
}

// ValidCoord báo toạ độ nằm trong phạm vi hợp lệ.
func ValidCoord(lat, lon float64) bool {
	return !math.IsNaN(lat) && !math.IsNaN(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180
}

// Get trả về dự báo hôm nay. Toạ độ được làm tròn 2 chữ số (khoảng 1km) để dùng chung cache và không gửi vị trí quá chính xác.
func (c *Client) Get(ctx context.Context, lat, lon float64) (Today, error) {
	if !ValidCoord(lat, lon) {
		return Today{}, fmt.Errorf("toạ độ không hợp lệ")
	}
	lat, lon = round2(lat), round2(lon)
	key := fmt.Sprintf("%.2f,%.2f", lat, lon)

	c.mu.Lock()
	if e, ok := c.cache[key]; ok && time.Since(e.at) < cacheTTL {
		c.mu.Unlock()
		return e.v, nil
	}
	c.mu.Unlock()

	q := url.Values{}
	q.Set("latitude", fmt.Sprintf("%.2f", lat))
	q.Set("longitude", fmt.Sprintf("%.2f", lon))
	q.Set("current", "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m")
	q.Set("daily", "temperature_2m_max,temperature_2m_min,precipitation_probability_max")
	q.Set("timezone", "auto")
	q.Set("forecast_days", "1")

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.Base+"?"+q.Encode(), nil)
	if err != nil {
		return Today{}, err
	}
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return Today{}, fmt.Errorf("không gọi được dịch vụ thời tiết: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return Today{}, fmt.Errorf("dịch vụ thời tiết trả về %d", resp.StatusCode)
	}
	var raw struct {
		Current struct {
			Temp     float64 `json:"temperature_2m"`
			Feels    float64 `json:"apparent_temperature"`
			Humidity float64 `json:"relative_humidity_2m"`
			Code     int     `json:"weather_code"`
			Wind     float64 `json:"wind_speed_10m"`
		} `json:"current"`
		Daily struct {
			Max  []float64 `json:"temperature_2m_max"`
			Min  []float64 `json:"temperature_2m_min"`
			Rain []float64 `json:"precipitation_probability_max"`
		} `json:"daily"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, maxBody)).Decode(&raw); err != nil {
		return Today{}, fmt.Errorf("không đọc được dữ liệu thời tiết: %w", err)
	}
	if len(raw.Daily.Max) == 0 || len(raw.Daily.Min) == 0 {
		return Today{}, fmt.Errorf("dữ liệu thời tiết thiếu dự báo ngày")
	}
	t := Today{
		Temp:        round1(raw.Current.Temp),
		FeelsLike:   round1(raw.Current.Feels),
		Humidity:    int(math.Round(raw.Current.Humidity)),
		WindKmh:     round1(raw.Current.Wind),
		Code:        raw.Current.Code,
		TempMax:     round1(raw.Daily.Max[0]),
		TempMin:     round1(raw.Daily.Min[0]),
		UpdatedAtMs: time.Now().UnixMilli(),
	}
	if len(raw.Daily.Rain) > 0 {
		t.RainChance = int(math.Round(raw.Daily.Rain[0]))
	}

	c.mu.Lock()
	c.cache[key] = cached{time.Now(), t}
	c.mu.Unlock()
	return t, nil
}

func round1(f float64) float64 { return math.Round(f*10) / 10 }
func round2(f float64) float64 { return math.Round(f*100) / 100 }

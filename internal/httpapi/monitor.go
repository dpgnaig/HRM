package httpapi

import (
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"

	"hrmgo/internal/sysinfo"
	"hrmgo/internal/weather"
)

var wx = weather.NewClient()

// system trả về CPU, RAM và pin của máy đang chạy hrmgo.
func (s *Server) system(c *gin.Context) {
	in, err := sysinfo.Read()
	if err != nil {
		c.JSON(http.StatusServiceUnavailable, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, in)
}

// weatherToday trả về dự báo hôm nay tại toạ độ lat, lon. Server gọi hộ vì CSP của trang không cho trình duyệt gọi ra ngoài.
func (s *Server) weatherToday(c *gin.Context) {
	lat, err1 := strconv.ParseFloat(c.Query("lat"), 64)
	lon, err2 := strconv.ParseFloat(c.Query("lon"), 64)
	if err1 != nil || err2 != nil || !weather.ValidCoord(lat, lon) {
		c.JSON(http.StatusBadRequest, gin.H{"error": "lat và lon phải là toạ độ hợp lệ"})
		return
	}
	t, err := wx.Get(c.Request.Context(), lat, lon)
	if err != nil {
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, t)
}

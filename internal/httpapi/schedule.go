package httpapi

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	"hrmgo/internal/app"
)

// scheduleList là danh sách lịch kèm lịch sử chạy gần đây.
func (s *Server) scheduleList(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"schedules": s.svc.ScheduleViews(time.Now()),
		"history":   s.svc.ScheduleHistory(20),
	})
}

// bindSchedule đọc nội dung lịch từ body. ID lấy từ đường dẫn, không tin body.
func bindSchedule(c *gin.Context, id string) (app.ScheduleInput, bool) {
	var in app.ScheduleInput
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "yêu cầu không hợp lệ"})
		return in, false
	}
	in.ID = id
	return in, true
}

func (s *Server) scheduleView(sc app.Schedule, now time.Time) app.ScheduleView {
	v := app.ScheduleView{Schedule: sc}
	if at, ok := sc.Next(now); ok {
		v.NextRun = at.Format(time.RFC3339)
	}
	return v
}

func (s *Server) scheduleCreate(c *gin.Context) {
	in, ok := bindSchedule(c, "")
	if !ok {
		return
	}
	now := time.Now()
	sc, _, err := s.svc.SaveSchedule(in, now)
	if err != nil {
		fail(c, http.StatusBadRequest, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"schedule": s.scheduleView(sc, now)})
}

func (s *Server) scheduleUpdate(c *gin.Context) {
	in, ok := bindSchedule(c, c.Param("id"))
	if !ok {
		return
	}
	now := time.Now()
	sc, _, err := s.svc.SaveSchedule(in, now)
	if err != nil {
		fail(c, http.StatusBadRequest, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"schedule": s.scheduleView(sc, now)})
}

func (s *Server) scheduleDelete(c *gin.Context) {
	if _, err := s.svc.DeleteSchedule(c.Param("id")); err != nil {
		fail(c, http.StatusBadRequest, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

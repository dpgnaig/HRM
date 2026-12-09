package httpapi

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"hrmgo/internal/app"
	"hrmgo/internal/redmine"
)

// redmineFail chuyển lỗi của lớp Redmine thành phản hồi. Chưa cấu hình hoặc key sai là 409 để web hiện nút mở Cài đặt.
func redmineFail(c *gin.Context, err error) {
	var re *redmine.Error
	switch {
	case errors.Is(err, app.ErrNoRedmine):
		c.JSON(http.StatusConflict, gin.H{"error": err.Error(), "code": "no_redmine"})
	case errors.Is(err, redmine.ErrAuth):
		c.JSON(http.StatusConflict, gin.H{"error": err.Error() + ", hãy đổi API key ở Cài đặt", "code": "redmine_auth"})
	case isUserErr(err):
		fail(c, http.StatusBadRequest, err)
	case errors.As(err, &re):
		c.JSON(http.StatusBadGateway, gin.H{"error": re.Msg, "code": "redmine_error"})
	default:
		c.JSON(http.StatusBadGateway, gin.H{"error": err.Error(), "code": "redmine_error"})
	}
}

func isUserErr(err error) bool {
	_, ok := app.IsUserError(err)
	return ok
}

func (s *Server) saveRedmine(c *gin.Context) {
	var in struct {
		URL string `json:"url"`
		Key string `json:"key"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "yêu cầu không hợp lệ"})
		return
	}
	user, err := s.svc.SetRedmine(in.URL, in.Key)
	if err != nil {
		redmineFail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "user": user})
}

func (s *Server) clearRedmine(c *gin.Context) { s.done(c, s.svc.ClearRedmine()) }

func (s *Server) redmineProjects(c *gin.Context) {
	ps, err := s.svc.RedmineProjects()
	if err != nil {
		redmineFail(c, err)
		return
	}
	if ps == nil {
		ps = []redmine.Project{}
	}
	c.JSON(http.StatusOK, gin.H{"projects": ps})
}

func (s *Server) redmineStatuses(c *gin.Context) {
	ss, err := s.svc.RedmineStatuses()
	if err != nil {
		redmineFail(c, err)
		return
	}
	if ss == nil {
		ss = []redmine.IssueStatus{}
	}
	c.JSON(http.StatusOK, gin.H{"statuses": ss})
}

func (s *Server) redmineProjectActivities(c *gin.Context) {
	id, _ := strconv.Atoi(c.Param("id"))
	as, err := s.svc.RedmineProjectActivities(id)
	if err != nil {
		redmineFail(c, err)
		return
	}
	if as == nil {
		as = []redmine.Activity{}
	}
	c.JSON(http.StatusOK, gin.H{"activities": as})
}

// redmineIssues: ?project_id=&status_id=open|closed|*|<id>&assigned_to=me
func (s *Server) redmineIssues(c *gin.Context) {
	pid, _ := strconv.Atoi(c.Query("project_id"))
	is, err := s.svc.RedmineIssues(pid, c.DefaultQuery("status_id", "open"), c.Query("assigned_to") == "me")
	if err != nil {
		redmineFail(c, err)
		return
	}
	if is == nil {
		is = []redmine.Issue{}
	}
	c.JSON(http.StatusOK, gin.H{"issues": is})
}

func (s *Server) redmineTimeEntries(c *gin.Context) {
	es, err := s.svc.RedmineTimeEntries(c.Query("from"), c.Query("to"))
	if err != nil {
		redmineFail(c, err)
		return
	}
	if es == nil {
		es = []redmine.TimeEntry{}
	}
	c.JSON(http.StatusOK, gin.H{"time_entries": es})
}

func (s *Server) redmineCategory(c *gin.Context) {
	f, err := s.svc.RedmineCategory()
	if err != nil {
		redmineFail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"field": f}) // field là null nếu Redmine không có
}

type timeEntryJSON struct {
	IssueID    int     `json:"issue_id"`
	ProjectID  int     `json:"project_id"`
	SpentOn    string  `json:"spent_on"`
	Hours      float64 `json:"hours"`
	ActivityID int     `json:"activity_id"`
	Category   string  `json:"activity_category"`
	Comments   string  `json:"comments"`
}

func (t timeEntryJSON) input() app.TimeEntryInput {
	return app.TimeEntryInput{IssueID: t.IssueID, ProjectID: t.ProjectID, SpentOn: strings.TrimSpace(t.SpentOn), Hours: t.Hours,
		ActivityID: t.ActivityID, Category: t.Category, Comments: t.Comments}
}

func (s *Server) redmineLogTime(c *gin.Context) {
	var in timeEntryJSON
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "yêu cầu không hợp lệ"})
		return
	}
	id, err := s.svc.LogTime(in.input())
	if err != nil {
		redmineFail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "id": id})
}

func (s *Server) redmineLogTimeBulk(c *gin.Context) {
	var in struct {
		Entries []timeEntryJSON `json:"entries"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "yêu cầu không hợp lệ"})
		return
	}
	ins := make([]app.TimeEntryInput, len(in.Entries))
	for i, e := range in.Entries {
		ins[i] = e.input()
	}
	res, err := s.svc.LogTimeBulk(ins)
	if err != nil {
		redmineFail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"results": res})
}

// entryID đọc :id của time entry. Không hợp lệ thì trả 400 và false.
func entryID(c *gin.Context) (int, bool) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "time entry không hợp lệ"})
		return 0, false
	}
	return id, true
}

// redmineUpdateTimeEntry sửa ngày, giờ, activity, category, ghi chú. issue_id và project_id trong body bị bỏ qua.
func (s *Server) redmineUpdateTimeEntry(c *gin.Context) {
	id, ok := entryID(c)
	if !ok {
		return
	}
	var in timeEntryJSON
	if err := c.ShouldBindJSON(&in); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "yêu cầu không hợp lệ"})
		return
	}
	if err := s.svc.UpdateTimeEntry(id, in.input()); err != nil {
		redmineFail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (s *Server) redmineDeleteTimeEntry(c *gin.Context) {
	id, ok := entryID(c)
	if !ok {
		return
	}
	if err := s.svc.DeleteTimeEntry(id); err != nil {
		redmineFail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

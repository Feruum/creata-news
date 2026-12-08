package news

import (
	"context"
	"fmt"
)

// Background saves must never create a stage transition or invalidate a decision
// (even if a stale client still thinks the current revision is only a draft).
func articleAutosaveAllowed(a Doc) bool {
	return has([]string{"new", "writing", "review", "rework", "rejected"}, str(a["status"])) && integer(a["approvedRevision"]) == 0 && str(a["scheduledAt"]) == ""
}

func reviseArticleDraft(a Doc, autosave bool) {
	status := a["status"]
	revise(a)
	if autosave {
		a["status"] = status
	}
}

func (t *Tx) validateArticleAutosave(ctx context.Context, a Doc) error {
	if !articleAutosaveAllowed(a) {
		return errStatus(409, "This workflow state requires an explicit save")
	}
	if activeID := str(a["activeAIJobId"]); activeID != "" {
		j, e := t.Get(ctx, "job", activeID)
		if e != nil {
			if ae, ok := e.(*apiError); ok && ae.status == 404 {
				return errStatus(409, "Article processing status is unknown; explicit save required")
			}
			return e
		}
		// Translation fills only missing fields of its exact revision. A later
		// autosave is allowed to supersede it while the writer keeps editing.
		if str(j["kind"]) != articleTranslationJob && !has([]string{"failed", "cancelled", "not_configured"}, str(j["status"])) {
			return errStatus(409, "Article is being processed; explicit manual takeover required")
		}
	}
	// Pre-activeAIJobId jobs can still apply their revision, so block them too.
	if has([]string{"writing", "rework"}, str(a["status"])) {
		var active bool
		e := t.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM creata_records WHERE kind='job'
			AND data->>'kind' IN ('draft','rework') AND data->>'status' IN ('queued','running')
			AND data#>>'{payload,article,id}'=$1 AND data#>>'{payload,expectedRevision}'=$2)`, str(a["id"]), fmt.Sprint(integer(a["revision"]))).Scan(&active)
		if e != nil {
			return e
		}
		if active {
			return errStatus(409, "Article is being processed; explicit manual takeover required")
		}
	}
	return nil
}

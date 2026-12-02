package news

import (
	"context"
	"testing"
	"time"
)

func TestAutosaveDraftStatusAndRevision(t *testing.T) {
	for _, status := range []string{"new", "writing", "review", "rework", "rejected"} {
		a := Doc{"status": status, "revision": 5, "publishedRevision": 2, "activeAIJobId": "old-job"}
		if !articleAutosaveAllowed(a) {
			t.Fatalf("autosave unexpectedly blocked for %s", status)
		}
		reviseArticleDraft(a, true)
		if str(a["status"]) != status || integer(a["revision"]) != 6 || integer(a["publishedRevision"]) != 2 || str(a["activeAIJobId"]) != "" {
			t.Fatalf("autosave must preserve workflow status and public snapshot: %v", a)
		}
	}
	for _, status := range []string{"approved", "scheduled", "published", "unpublished"} {
		if articleAutosaveAllowed(Doc{"status": status, "revision": 2}) {
			t.Fatalf("autosave allowed for protected status %s", status)
		}
	}
	for _, a := range []Doc{{"status": "review", "approvedRevision": 2}, {"status": "writing", "scheduledAt": "2027-01-01T00:00:00Z"}} {
		if articleAutosaveAllowed(a) {
			t.Fatalf("autosave must not clear an extant approval or schedule: %v", a)
		}
	}
	manual := Doc{"status": "new", "revision": 5}
	reviseArticleDraft(manual, false)
	if str(manual["status"]) != "review" || integer(manual["revision"]) != 6 {
		t.Fatal("explicit manual save behavior changed")
	}
}

func TestAPIArticleAutosavePreservesWorkflowAndProtectsActiveJobs(t *testing.T) {
	a := setupAPI(t)
	a.login("admin")
	article := a.request("POST", "/admin/articles", validArticle(), 201, "")
	path := "/admin/articles/" + str(article["id"])
	updated := a.request("PATCH", path, Doc{"expectedRevision": 1, "autosave": true, "body": localized("Autosaved draft")}, 200, "")
	if str(updated["status"]) != "new" || integer(updated["revision"]) != 2 {
		t.Fatalf("autosave silently submitted a draft: %v", updated)
	}
	a.request("PATCH", path, Doc{"expectedRevision": 1, "autosave": true, "body": localized("Stale draft")}, 409, "")
	a.request("PATCH", path, Doc{"expectedRevision": 2, "autosave": "true"}, 400, "")
	a.request("POST", path+"/actions", Doc{"action": "submit", "expectedRevision": 2}, 200, "")
	updated = a.request("PATCH", path, Doc{"expectedRevision": 2, "autosave": true, "body": localized("Review revision")}, 200, "")
	if str(updated["status"]) != "review" || integer(updated["revision"]) != 3 {
		t.Fatalf("autosave must retain review status: %v", updated)
	}
	a.request("POST", path+"/actions", Doc{"action": "approve", "expectedRevision": 3}, 200, "")
	a.request("PATCH", path, Doc{"expectedRevision": 3, "autosave": true, "body": localized("No background edit")}, 409, "")
	a.request("POST", path+"/actions", Doc{"action": "schedule", "expectedRevision": 3, "scheduledAt": time.Now().Add(time.Hour).UTC().Format(time.RFC3339)}, 200, "")
	a.request("PATCH", path, Doc{"expectedRevision": 3, "autosave": true, "body": localized("No schedule change")}, 409, "")
	if scheduled := a.request("GET", path, nil, 200, ""); str(scheduled["status"]) != "scheduled" || str(scheduled["scheduledAt"]) == "" {
		t.Fatal("background save cancelled the scheduled release")
	}

	// A new rework job for this exact revision blocks a background save even
	// if the browser observed an older (nonprocessing) workflow state.
	if e := a.store.Write(context.Background(), func(tx *Tx) error {
		current, e := tx.Get(context.Background(), "article", str(article["id"]))
		if e != nil {
			return e
		}
		current["status"] = "rework"
		delete(current, "approvedRevision")
		delete(current, "scheduledAt")
		if e := tx.Put(context.Background(), "article", current); e != nil {
			return e
		}
		return enqueuePipelineJob(tx, context.Background(), newJob("rework", Doc{"article": current, "expectedRevision": current["revision"], "note": "Review needed"}))
	}); e != nil {
		t.Fatal(e)
	}
	a.request("PATCH", path, Doc{"expectedRevision": 3, "autosave": true, "body": localized("No active AI change")}, 409, "")
	manual := a.request("PATCH", path, Doc{"expectedRevision": 3, "body": localized("Explicit takeover")}, 200, "")
	if str(manual["status"]) != "review" || integer(manual["revision"]) != 4 {
		t.Fatalf("manual takeover should still succeed: %v", manual)
	}
}

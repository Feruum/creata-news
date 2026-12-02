package news

import (
	"context"
	"fmt"
	"strings"
	"testing"
)

func fixtureSource(a *apiTest, active bool) Doc {
	return a.request("POST", "/admin/sources", Doc{
		"name": "Schedule fixture", "url": "https://example.org/feed", "type": "rss",
		"locale": "en", "intervalMinutes": 60, "active": active,
	}, 200, "")
}

func claimSourceJob(a *apiTest, kind string) Doc {
	return object(a.request("POST", "/internal/jobs/claim", Doc{
		"workerId": "schedule-fixture", "kinds": []any{kind},
	}, 200, a.worker)["job"])
}

func TestSourceCheckDoesNotIngestOrDelayTheSchedule(t *testing.T) {
	a := setupAPI(t)
	a.login("admin")
	source := fixtureSource(a, true)
	sourcePath := "/admin/sources/" + str(source["id"])
	a.request("POST", sourcePath+"/check", nil, 202, "")
	job := claimSourceJob(a, "check")
	a.request("POST", "/internal/jobs/"+str(job["id"])+"/complete", Doc{
		"leaseToken": job["leaseToken"], "result": Doc{"items": []any{
			Doc{"title": "Diagnostic sample", "url": "https://example.org/sample", "text": "Sample only", "locale": "en"},
		}},
	}, 200, a.worker)
	stories, err := a.store.List(context.Background(), "story")
	if err != nil || len(stories) != 0 {
		t.Fatalf("diagnostics added %d bank records: %v", len(stories), err)
	}
	current, err := a.store.Get(context.Background(), "source", str(source["id"]))
	if err != nil || current["nextRunAt"] != source["nextRunAt"] || current["lastRunAt"] != nil {
		t.Fatalf("diagnostics changed collection timestamps: %v", err)
	}
	if err = a.app.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	if job := claimSourceJob(a, "collect"); str(job["id"]) == "" {
		t.Fatal("scheduled collect was postponed by connection check")
	}
}

func TestSourceEditCancelsQueuedAndInFlightOldConfiguration(t *testing.T) {
	a := setupAPI(t)
	a.login("admin")
	source := fixtureSource(a, true)
	sourcePath := "/admin/sources/" + str(source["id"])
	if err := a.app.Tick(context.Background()); err != nil {
		t.Fatal(err)
	}
	job := claimSourceJob(a, "collect")
	a.request("POST", sourcePath+"/check", nil, 202, "")
	a.request("PATCH", sourcePath, Doc{"active": false}, 200, "")
	if job := claimSourceJob(a, "check"); len(job) != 0 {
		t.Fatal("claimed a stale connection check")
	}
	a.request("POST", "/internal/jobs/"+str(job["id"])+"/complete", Doc{
		"leaseToken": job["leaseToken"], "result": Doc{"items": []any{
			Doc{"title": "Old feed", "url": "https://example.org/old", "text": "Stale result"},
		}},
	}, 409, a.worker)
	a.request("POST", "/admin/jobs/"+str(job["id"])+"/retry", nil, 409, "")
	a.request("POST", sourcePath+"/run", nil, 202, "")
	if job := claimSourceJob(a, "collect"); str(job["id"]) == "" {
		t.Fatal("explicit one-off collection of an inactive source stopped working")
	}
}

func TestWorkerAcceptsLargeCollectionAndKeepsTextInBank(t *testing.T) {
	a := setupAPI(t)
	a.login("admin")
	source := fixtureSource(a, false)
	a.request("POST", "/admin/sources/"+str(source["id"])+"/run", nil, 202, "")
	job := claimSourceJob(a, "collect")
	items := make([]any, 80)
	for i := range items {
		items[i] = Doc{
			"locale": "ru", "url": fmt.Sprintf("https://example.org/story/%d", i),
			"title": fmt.Sprintf("Проверка новостей %d", i),
			"text":  fmt.Sprintf("Сюжет %d. ", i) + strings.Repeat("Актуальные новости. ", 850),
		}
	}
	result := a.request("POST", "/internal/jobs/"+str(job["id"])+"/complete", Doc{
		"leaseToken": job["leaseToken"], "result": Doc{"items": items},
	}, 200, a.worker)
	recorded := array(object(object(result["job"])["result"])["items"])
	if len(recorded) != len(items) || object(recorded[0])["text"] != nil {
		t.Fatalf("job log should contain %d summaries without source bodies", len(items))
	}
	stories, err := a.store.List(context.Background(), "story")
	if err != nil || len(stories) != len(items) {
		t.Fatalf("collected %d of %d bank items: %v", len(stories), len(items), err)
	}
	if len(str(stories[0]["text"])) < 26000 {
		t.Fatal("collected text was truncated")
	}
}

func TestLegacySourceNameEditPreservesAQueuedCollection(t *testing.T) {
	a := setupAPI(t)
	a.login("admin")
	source := fixtureSource(a, true)
	delete(source, "trust")
	delete(source, "region")
	ctx := context.Background()
	if err := a.store.Write(ctx, func(tx *Tx) error { return tx.Put(ctx, "source", source) }); err != nil {
		t.Fatal(err)
	}
	if err := a.app.Tick(ctx); err != nil {
		t.Fatal(err)
	}
	current, err := a.store.Get(ctx, "source", str(source["id"]))
	if err != nil {
		t.Fatal(err)
	}
	check := a.request("POST", "/admin/sources/"+str(source["id"])+"/check", nil, 202, "")
	checkPath := "/admin/jobs/" + str(check["id"])
	a.request("POST", checkPath+"/cancel", nil, 200, "")
	renamed := a.request("PATCH", "/admin/sources/"+str(source["id"]), Doc{"name": "Renamed"}, 200, "")
	a.request("POST", checkPath+"/retry", nil, 200, "")
	if renamed["nextRunAt"] != current["nextRunAt"] {
		t.Fatal("renaming a legacy source reset its schedule")
	}
	if job := claimSourceJob(a, "collect"); str(job["id"]) == "" {
		t.Fatal("renaming a legacy source cancelled the pending job")
	}
}

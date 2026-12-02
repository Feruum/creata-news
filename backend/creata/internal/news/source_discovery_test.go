package news

import (
	"context"
	"sync"
	"testing"
	"time"
)

func claimDiscovery(a *apiTest) Doc {
	return object(a.request("POST", "/internal/jobs/claim", Doc{
		"workerId": "discovery-fixture", "kinds": []any{sourceDiscoveryJob}, "sourceDiscovery": true,
	}, 200, a.worker)["job"])
}

func discoveryFixture(host, path string) Doc {
	return Doc{"publisherUrl": "https://" + host + "/", "feedUrl": "https://" + host + path,
		"name": host, "format": "rss", "locale": "en", "sampleTitle": "A sample headline"}
}

func (a *apiTest) completeDiscovery(job Doc, candidates ...any) Doc {
	return a.request("POST", "/internal/jobs/"+str(job["id"])+"/complete", Doc{
		"leaseToken": job["leaseToken"], "result": Doc{"candidates": candidates},
	}, 200, a.worker)
}

func TestScheduledDiscoveryStartsEmptyAndRequiresAnAdminDecision(t *testing.T) {
	a := setupAPI(t)
	a.app.Config.SourceDiscoveryEnabled = true
	ctx := context.Background()
	var group sync.WaitGroup
	results := make(chan error, 3)
	for range 3 {
		group.Go(func() { results <- a.app.tickSourceDiscovery(ctx) })
	}
	group.Wait()
	close(results)
	for err := range results {
		if err != nil {
			t.Fatal(err)
		}
	}
	a.login("admin")
	if jobs := array(a.request("GET", "/admin/runs", nil, 200, "")["items"]); len(jobs) != 1 {
		t.Fatalf("expected one scheduled job, got %v", jobs)
	}
	if len(claimSourceJob(a, sourceDiscoveryJob)) != 0 {
		t.Fatal("a legacy worker could claim discovery")
	}
	job := claimDiscovery(a)
	if str(job["id"]) == "" {
		t.Fatal("new worker could not claim the first job")
	}
	foreign := discoveryFixture("foreign.example", "/feed")
	foreign["feedUrl"] = "https://different.example/feed"
	completed := a.completeDiscovery(job, discoveryFixture("publisher.example", "/feed/?UTM_medium=test"),
		discoveryFixture("www.publisher.example", "/other.xml"), discoveryFixture("decline.example", "/rss.xml"), foreign)
	a.completeDiscovery(job, discoveryFixture("duplicate-completion.example", "/feed"))
	result := object(object(completed["job"])["result"])
	if integer(result["added"]) != 2 || result["candidates"] != nil {
		t.Fatalf("expected a deduplicated job summary, got %v", result)
	}
	for _, kind := range []string{"source", "story"} {
		items, err := a.store.List(ctx, kind)
		if err != nil || len(items) > 0 {
			t.Fatalf("discovery created %d %s records: %v", len(items), kind, err)
		}
	}
	view := a.request("GET", "/admin/source-discovery", nil, 200, "")
	if !boolean(view["enabled"]) || !parseTime(view["nextRunAt"]).After(time.Now().Add(23*time.Hour)) ||
		str(object(view["lastRun"])["status"]) != "succeeded" || len(array(view["items"])) != 2 {
		t.Fatalf("unexpected discovery view: %v", view)
	}
	sourcePaths := map[string]string{}
	for _, item := range array(view["items"]) {
		candidate := object(item)
		sourcePaths[str(candidate["name"])] = "/admin/source-discovery/" + str(candidate["id"])
	}
	a.login("chief_editor")
	a.request("GET", "/admin/source-discovery", nil, 403, "")
	a.request("POST", sourcePaths["publisher.example"]+"/accept", nil, 403, "")
	a.login("admin")
	accepted := a.request("POST", sourcePaths["publisher.example"]+"/accept", nil, 200, "")
	repeat := a.request("POST", sourcePaths["publisher.example"]+"/accept", nil, 200, "")
	if str(accepted["sourceId"]) == "" || accepted["sourceId"] != repeat["sourceId"] {
		t.Fatal("accept retry did not return the same source")
	}
	a.request("POST", sourcePaths["publisher.example"]+"/dismiss", nil, 409, "")
	a.request("POST", sourcePaths["decline.example"]+"/dismiss", nil, 200, "")
	a.request("POST", sourcePaths["decline.example"]+"/accept", nil, 409, "")
	if err := a.app.Tick(ctx); err != nil {
		t.Fatal(err)
	}
	collect := claimSourceJob(a, "collect")
	source := object(object(collect["payload"])["source"])
	if !boolean(source["active"]) || str(source["trust"]) != "unreviewed" ||
		str(source["url"]) != "https://publisher.example/feed/" || source["id"] != accepted["sourceId"] {
		t.Fatalf("accepted source was not queued for collection: %v", source)
	}

	if err := a.store.Write(ctx, func(tx *Tx) error {
		schedule, err := sourceDiscoverySchedule(ctx, tx)
		if err != nil {
			return err
		}
		schedule["nextRunAt"] = time.Now().Add(-time.Minute).UTC().Format(time.RFC3339)
		return tx.Put(ctx, "source_discovery_schedule", schedule)
	}); err != nil {
		t.Fatal(err)
	}
	if err := a.app.tickSourceDiscovery(ctx); err != nil {
		t.Fatal(err)
	}
	job = claimDiscovery(a)
	if payload := object(job["payload"]); integer(payload["cycle"]) != 1 ||
		!has(payload["knownPublishers"], "decline.example") {
		t.Fatalf("next run did not preserve rotation or decisions: %v", payload)
	}
	a.completeDiscovery(job, discoveryFixture("www.decline.example", "/other.xml"), discoveryFixture("publisher.example", "/other.xml"))
	if items := array(a.request("GET", "/admin/source-discovery", nil, 200, "")["items"]); len(items) > 0 {
		t.Fatalf("dismissed and accepted publishers reappeared: %v", items)
	}
}

func TestDiscoveryDoesNotActivateAnExistingSourceWhenAccepting(t *testing.T) {
	a := setupAPI(t)
	a.app.Config.SourceDiscoveryEnabled = true
	a.login("admin")
	if err := a.app.tickSourceDiscovery(context.Background()); err != nil {
		t.Fatal(err)
	}
	a.completeDiscovery(claimDiscovery(a), discoveryFixture("already.example", "/rss"))
	items := array(a.request("GET", "/admin/source-discovery", nil, 200, "")["items"])
	manual := a.request("POST", "/admin/sources", Doc{"name": "Existing", "url": "https://www.already.example/alternate-feed",
		"active": false, "trust": "restricted"}, 200, "")
	decision := "/admin/source-discovery/" + str(object(items[0])["id"]) + "/accept"
	accepted := a.request("POST", decision, nil, 200, "")
	if accepted["sourceId"] != manual["id"] {
		t.Fatal("existing source was duplicated")
	}
	source, err := a.store.Get(context.Background(), "source", str(manual["id"]))
	if err != nil || boolean(source["active"]) || str(source["trust"]) != "restricted" {
		t.Fatalf("accept changed existing settings: %v %v", source, err)
	}
}

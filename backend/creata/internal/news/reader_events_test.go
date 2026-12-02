package news

import (
	"context"
	"net/http"
	"net/url"
	"testing"
	"time"
)

func readerFixtureSession(t *testing.T, a *apiTest, userID string) {
	t.Helper()
	ctx := context.Background()
	token := id() + id()
	if err := a.store.Write(ctx, func(tx *Tx) error {
		if err := tx.Put(ctx, "user", newUser(userID, "Fixture reader", "en")); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, "INSERT INTO creata_sessions(token_hash,user_id,expires_at) VALUES($1,$2,$3)", hash(token), userID, time.Now().Add(time.Hour))
		return err
	}); err != nil {
		t.Fatal(err)
	}
	u, _ := url.Parse(a.server.URL)
	a.client.Jar.SetCookies(u, []*http.Cookie{{Name: "creata_session", Value: token, Path: "/"}})
	a.csrf = a.app.csrf(token)
}

func TestReaderEventV2ValidatesPublishedLocaleAndReplay(t *testing.T) {
	a := setupAPI(t)
	ctx := context.Background()
	if err := a.store.Write(ctx, func(tx *Tx) error {
		article := validArticle()
		article["id"] = "reader-event-publication"
		article["status"] = "published"
		article["revision"] = 2
		article["body"] = Doc{"en": "Full text", "ru": "Полный текст", "kk": ""}
		article["slug"] = "reader-event-publication"
		return tx.Put(ctx, "publication", article)
	}); err != nil {
		t.Fatal(err)
	}
	readerFixtureSession(t, a, "reader-fixture-one")
	event := Doc{"schemaVersion": 2, "type": "view", "targetId": "reader-event-publication", "targetKind": "article", "targetVersion": "2", "eventId": "fixture-view-1", "locale": "en", "context": "public_detail"}
	a.request("POST", "/public/events", event, 200, "")
	a.request("POST", "/public/events", event, 200, "")
	var n int
	if err := a.store.Pool.QueryRow(ctx, "SELECT count(*) FROM creata_events WHERE schema_version=2 AND actor_scope='reader' AND user_id=$1 AND target_version='2'", "reader-fixture-one").Scan(&n); err != nil || n != 1 {
		t.Fatalf("expected one qualified event, got %d: %v", n, err)
	}
	event["locale"] = "ru"
	a.request("POST", "/public/events", event, 409, "")
	event["eventId"] = "fixture-view-2"
	event["locale"] = "kk"
	a.request("POST", "/public/events", event, 404, "")
	event["locale"] = "en"
	event["targetVersion"] = "1"
	a.request("POST", "/public/events", event, 409, "")
	event["targetVersion"] = "2"
	event["eventId"] = "fixture-view-1"
	readerFixtureSession(t, a, "reader-fixture-two")
	a.request("POST", "/public/events", event, 200, "")
	if err := a.store.Pool.QueryRow(ctx, "SELECT count(*) FROM creata_events WHERE schema_version=2 AND actor_scope='reader'").Scan(&n); err != nil || n != 2 {
		t.Fatalf("cross-reader replay missed: %d %v", n, err)
	}
}

func TestReaderMetricsV2DistinctDaysAndIndependentCoverage(t *testing.T) {
	a := setupAPI(t)
	ctx := context.Background()
	start := time.Date(2026, 11, 22, 19, 0, 0, 0, time.UTC)
	if _, err := a.store.Pool.Exec(ctx, "INSERT INTO creata_metric_series(id,series_type,reader_since,scope_label,method_version) VALUES('invite-fixture','invite',$1,'fixture',2)", start); err != nil {
		t.Fatal(err)
	}
	if _, err := a.store.Pool.Exec(ctx, "INSERT INTO creata_metric_coverage(series,week_start,reader_observed,action_observed,scope_label,method_version) VALUES('invite-fixture','2026-11-23',true,false,'fixture',2)"); err != nil {
		t.Fatal(err)
	}
	for _, v := range []struct {
		user  string
		at    time.Time
		scope string
	}{{"reader-a", start.Add(time.Hour), "reader"}, {"reader-a", start.Add(2 * time.Hour), "reader"}, {"reader-a", start.Add(25 * time.Hour), "reader"}, {"reader-b", start.Add(26 * time.Hour), "reader"}, {"", start.Add(3 * time.Hour), "anonymous"}} {
		if _, err := a.store.Pool.Exec(ctx, "INSERT INTO creata_events(id,kind,target_id,user_id,created_at,schema_version,actor_scope,measurement_series) VALUES($1,'view','story',NULLIF($2,''),$3,2,$4,'invite-fixture')", id(), v.user, v.at, v.scope); err != nil {
			t.Fatal(err)
		}
	}
	report, err := a.app.readerMetricsV2(ctx, time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC), "invite-fixture")
	if err != nil {
		t.Fatal(err)
	}
	weeks, ok := report["weeks"].([]Doc)
	if !ok || len(weeks) != 4 {
		t.Fatalf("unexpected weeks: %#v", report)
	}
	week := weeks[len(weeks)-1]
	if week["weekStart"] != "2026-11-23" || integer(week["uniqueReaders"]) != 2 || integer(week["wrrAuth"]) != 1 || number(week["wrrRate"]) != 0.5 || integer(week["anonymousViews"]) != 1 || week["anonymousOutbounds"] != nil || week["actionStatus"] != "not_measured" {
		t.Fatalf("unexpected week: %#v", week)
	}
	if weeks[0]["uniqueReaders"] != nil {
		t.Fatal("unobserved weeks must not report zero")
	}
}

func TestConfirmedOpportunitySaveReceiptAndOutbound(t *testing.T) {
	a := setupAPI(t)
	a.app.Config.P0ReleaseMode = true
	ctx := context.Background()
	at := time.Now()
	offer := Doc{"id": "verified-action", "status": "approved", "title": localized("Grant"), "description": localized("Eligibility"), "organization": "Fixture", "type": "grant", "country": "KZ", "url": "https://example.org/official", "deadline": at.Add(48 * time.Hour).UTC().Format(time.RFC3339)}
	if err := verifyOpportunity(offer, Doc{"evidenceUrl": "https://example.org/official", "deadlineTimezone": "UTC"}, "editor-fixture", at); err != nil {
		t.Fatal(err)
	}
	if err := a.store.Write(ctx, func(tx *Tx) error { return tx.Put(ctx, "opportunity", offer) }); err != nil {
		t.Fatal(err)
	}
	readerFixtureSession(t, a, "reader-actions")
	body := Doc{"eventId": "save-A", "verificationId": object(offer["verification"])["id"], "locale": "en", "context": "catalog"}
	path := "/account/saved/opportunity/verified-action"
	a.request("POST", path, body, 200, "")
	body["eventId"] = "save-B"
	a.request("POST", path, body, 200, "")
	a.request("DELETE", path, nil, 200, "")
	a.request("POST", path, body, 200, "")
	if saves := a.request("GET", "/account/saved", nil, 200, ""); len(array(saves["opportunities"])) != 0 {
		t.Fatal("replayed no-op resurrected a deleted save")
	}
	body["eventId"] = "save-C"
	a.request("POST", path, body, 200, "")
	body["eventId"] = "outbound-A"
	out := a.request("POST", "/public/opportunities/verified-action/outbound", body, 200, "")
	if out["url"] != offer["url"] {
		t.Fatalf("wrong URL: %#v", out)
	}
	a.request("POST", "/public/opportunities/verified-action/outbound", body, 200, "")
	var n int
	if err := a.store.Pool.QueryRow(ctx, "SELECT count(*) FROM creata_events WHERE schema_version=2 AND kind='opportunity_save'").Scan(&n); err != nil || n != 2 {
		t.Fatalf("save events: %d %v", n, err)
	}
	if err := a.store.Pool.QueryRow(ctx, "SELECT count(*) FROM creata_events WHERE schema_version=2 AND kind='opportunity_click'").Scan(&n); err != nil || n != 1 {
		t.Fatalf("outbound events: %d %v", n, err)
	}
	offer["status"] = "pending"
	if err := a.store.Write(ctx, func(tx *Tx) error { return tx.Put(ctx, "opportunity", offer) }); err != nil {
		t.Fatal(err)
	}
	a.request("POST", "/public/opportunities/verified-action/outbound", body, 409, "")
	unavailable := array(a.request("GET", "/account/saved", nil, 200, "")["unavailableOpportunities"])
	if len(unavailable) != 1 {
		t.Fatalf("missing unavailable saved item: %#v", unavailable)
	}
	a.request("DELETE", path, nil, 200, "")
}

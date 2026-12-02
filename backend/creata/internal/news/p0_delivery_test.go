package news

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

func p0DeliveryFixture(t *testing.T) (*apiTest, Doc) {
	t.Helper()
	a := setupAPI(t)
	a.app.Config.P0ReleaseMode = true
	a.app.Config.Environment = "test"
	a.app.Config.P0DeliveryAdmission = "fixture"
	// Development login is deliberately performed before switching the environment;
	// sessions are used for the request, not any real account or integration.
	a.app.Config.Environment = "development"
	a.login("chief_editor")
	a.app.Config.Environment = "test"
	ctx := context.Background()
	cutoff := time.Now().UTC().Truncate(24 * time.Hour)
	if err := a.store.Write(ctx, func(tx *Tx) error {
		settings := DefaultSettings()
		settings["timezone"] = "UTC"
		settings["morningDigestHour"] = 0
		if err := tx.Put(ctx, "settings", settings); err != nil {
			return err
		}
		for i := 1; i <= 2; i++ {
			key := fmt.Sprintf("p0-story-%d", i)
			p := Doc{"id": key, "slug": key, "region": "KZ", "status": "published", "revision": 1, "title": localized(key), "lead": localized("Lead"), "body": localized("Body"), "publishedAt": cutoff.Add(-time.Duration(i) * time.Hour).Format(time.RFC3339)}
			if err := tx.Put(ctx, "publication", p); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	d := a.request("POST", "/admin/digests/preview", Doc{"locale": "en"}, 201, "")
	return a, d
}

func TestP0DigestEditionRecomposeAndFrozenWindow(t *testing.T) {
	a, d := p0DeliveryFixture(t)
	day := time.Now().UTC().Format(time.DateOnly)
	if d["id"] != "morning-"+day || d["locale"] != "ru" || integer(d["editionRevision"]) != 1 || len(array(d["articles"])) != 2 || str(d["windowStart"]) == "" || str(d["windowEndExclusive"]) == "" {
		t.Fatalf("not canonical edition: %v", d)
	}
	path := "/admin/digests/" + str(d["id"])
	repeated := a.request("POST", "/admin/digests/preview", Doc{"locale": "kk"}, 201, "")
	if repeated["id"] != d["id"] {
		t.Fatal("duplicate edition")
	}
	a.request("POST", path+"/approve", Doc{"expectedEditionRevision": 1}, 200, "")
	a.request("POST", path+"/send", Doc{"expectedEditionRevision": 1}, 200, "")
	ctx := context.Background()
	deliveries, err := a.store.List(ctx, "delivery")
	if err != nil || len(deliveries) != 1 {
		t.Fatalf("queue: %v %v", deliveries, err)
	}
	oldID := str(deliveries[0]["id"])
	if err = a.store.Write(ctx, func(tx *Tx) error {
		if err := tx.Delete(ctx, "publication", "p0-story-1"); err != nil {
			return err
		}
		settings := DefaultSettings()
		settings["timezone"] = "Asia/Almaty"
		settings["morningDigestHour"] = 12
		return tx.Put(ctx, "settings", settings)
	}); err != nil {
		t.Fatal(err)
	}
	if c := a.request("POST", "/internal/deliveries/claim", Doc{"workerId": "fixture"}, 200, a.bot); c["delivery"] != nil {
		t.Fatal("stale delivery claimed")
	}
	old, err := a.store.Get(ctx, "delivery", oldID)
	if err != nil || old["status"] != "cancelled" {
		t.Fatalf("cancellation not durable: %v %v", old, err)
	}
	a.request("POST", path+"/recompose", Doc{"expectedEditionRevision": 0}, 409, "")
	next := a.request("POST", path+"/recompose", Doc{"expectedEditionRevision": 1}, 200, "")
	if integer(next["editionRevision"]) != 2 || next["windowStart"] != d["windowStart"] || next["windowEndExclusive"] != d["windowEndExclusive"] || len(array(next["articles"])) != 1 || next["approvedBy"] != nil {
		t.Fatalf("bad recompose: %v", next)
	}
	history, err := a.store.List(ctx, "digest_version")
	if err != nil || len(history) != 1 || integer(history[0]["editionRevision"]) != 1 {
		t.Fatalf("old edition missing: %v %v", history, err)
	}
	a.request("POST", path+"/approve", Doc{"expectedEditionRevision": 2}, 200, "")
	a.request("POST", path+"/send", Doc{"expectedEditionRevision": 2}, 200, "")
	claim := object(a.request("POST", "/internal/deliveries/claim", Doc{"workerId": "fixture"}, 200, a.bot)["delivery"])
	if str(claim["id"]) == oldID || integer(claim["editionRevision"]) != 2 || !boolean(claim["authorizeRequired"]) {
		t.Fatalf("invalid replacement claim: %v", claim)
	}
}

func TestP0DeliveryHandoffAndReceipt(t *testing.T) {
	a, d := p0DeliveryFixture(t)
	path := "/admin/digests/" + str(d["id"])
	a.request("POST", path+"/approve", Doc{"expectedEditionRevision": 1}, 200, "")
	a.request("POST", path+"/send", Doc{"expectedEditionRevision": 1}, 200, "")
	claim := object(a.request("POST", "/internal/deliveries/claim", Doc{"workerId": "fixture"}, 200, a.bot)["delivery"])
	delivery := "/internal/deliveries/" + str(claim["id"])
	token := Doc{"leaseToken": claim["leaseToken"]}
	a.request("POST", delivery+"/complete", Doc{"leaseToken": claim["leaseToken"], "messageId": "123"}, 409, a.bot)
	a.request("POST", delivery+"/authorize", token, 200, a.bot)
	a.request("POST", delivery+"/authorize", token, 409, a.bot)
	a.request("POST", delivery+"/complete", token, 400, a.bot)
	receipt := Doc{"leaseToken": claim["leaseToken"], "messageId": "123"}
	a.request("POST", delivery+"/complete", receipt, 200, a.bot)
	a.request("POST", delivery+"/complete", receipt, 200, a.bot)
	a.request("POST", delivery+"/complete", Doc{"leaseToken": claim["leaseToken"], "messageId": "124"}, 409, a.bot)
	a.request("POST", path+"/recompose", Doc{"expectedEditionRevision": 1}, 409, "")
}

func TestP0DeliveryAuthorizeRechecksBeforeHandoff(t *testing.T) {
	a, d := p0DeliveryFixture(t)
	path := "/admin/digests/" + str(d["id"])
	a.request("POST", path+"/approve", Doc{"expectedEditionRevision": 1}, 200, "")
	a.request("POST", path+"/send", Doc{"expectedEditionRevision": 1}, 200, "")
	claim := object(a.request("POST", "/internal/deliveries/claim", Doc{"workerId": "fixture"}, 200, a.bot)["delivery"])
	ctx := context.Background()
	if err := a.store.Write(ctx, func(tx *Tx) error { return tx.Delete(ctx, "publication", "p0-story-2") }); err != nil {
		t.Fatal(err)
	}
	a.request("POST", "/internal/deliveries/"+str(claim["id"])+"/authorize", Doc{"leaseToken": claim["leaseToken"]}, 409, a.bot)
	stored, err := a.store.Get(ctx, "delivery", str(claim["id"]))
	if err != nil || stored["status"] != "cancelled" || stored["handoffAuthorizedAt"] != nil {
		t.Fatalf("stale handoff was not cancelled: %v %v", stored, err)
	}
}

func TestP0DeliveryFailureClassificationAndLeaseExpiry(t *testing.T) {
	a, d := p0DeliveryFixture(t)
	path := "/admin/digests/" + str(d["id"])
	a.request("POST", path+"/approve", Doc{"expectedEditionRevision": 1}, 200, "")
	a.request("POST", path+"/send", Doc{"expectedEditionRevision": 1}, 200, "")
	ctx := context.Background()
	claim := func() Doc {
		return object(a.request("POST", "/internal/deliveries/claim", Doc{"workerId": "fixture"}, 200, a.bot)["delivery"])
	}
	mutate := func(id string, fn func(Doc)) {
		t.Helper()
		if err := a.store.Write(ctx, func(tx *Tx) error {
			v, e := tx.Get(ctx, "delivery", id)
			if e != nil {
				return e
			}
			fn(v)
			return tx.Put(ctx, "delivery", v)
		}); err != nil {
			t.Fatal(err)
		}
	}
	v := claim()
	did := str(v["id"])
	endpoint := "/internal/deliveries/" + did
	// A claimed but not authorized lease can be retried without transport ambiguity.
	mutate(did, func(v Doc) { v["leaseUntil"] = time.Now().Add(-time.Minute).Format(time.RFC3339) })
	if str(claim()["id"]) != "" {
		t.Fatal("expired lease immediately reclaimed")
	}
	stored, _ := a.store.Get(ctx, "delivery", did)
	if stored["status"] != "queued" {
		t.Fatalf("pre-handoff retry: %v", stored)
	}
	mutate(did, func(v Doc) { delete(v, "retryAt") })
	v = claim()
	a.request("POST", endpoint+"/authorize", Doc{"leaseToken": v["leaseToken"]}, 200, a.bot)
	a.request("POST", endpoint+"/fail", Doc{"leaseToken": v["leaseToken"], "failureKind": "rate_limited", "retryAfterSeconds": 45}, 200, a.bot)
	stored, _ = a.store.Get(ctx, "delivery", did)
	if stored["status"] != "queued" || stored["handoffAuthorizedAt"] != nil || !parseTime(stored["retryAt"]).After(time.Now()) {
		t.Fatalf("rate limit retry: %v", stored)
	}
	mutate(did, func(v Doc) { delete(v, "retryAt") })
	v = claim()
	a.request("POST", endpoint+"/authorize", Doc{"leaseToken": v["leaseToken"]}, 200, a.bot)
	mutate(did, func(v Doc) { v["leaseUntil"] = time.Now().Add(-time.Minute).Format(time.RFC3339) })
	if str(claim()["id"]) != "" {
		t.Fatal("authorized expired lease resent")
	}
	stored, _ = a.store.Get(ctx, "delivery", did)
	if stored["status"] != "unknown" {
		t.Fatalf("missing unknown outcome: %v", stored)
	}
	a.request("POST", path+"/recompose", Doc{"expectedEditionRevision": 1}, 409, "")
	a.request("POST", "/admin/deliveries/"+did+"/resolve", Doc{"action": "retry"}, 409, "")
	a.request("POST", "/admin/deliveries/"+did+"/resolve", Doc{"action": "mark_sent", "messageId": "not-a-message", "proof": "fixture"}, 400, "")
}

func TestP0RecallBetweenClaimAndHandoffDoesNotCreateFalseRemoteTask(t *testing.T) {
	a, d := p0DeliveryFixture(t)
	path := "/admin/digests/" + str(d["id"])
	a.request("POST", path+"/approve", Doc{"expectedEditionRevision": 1}, 200, "")
	a.request("POST", path+"/send", Doc{"expectedEditionRevision": 1}, 200, "")
	v := object(a.request("POST", "/internal/deliveries/claim", Doc{"workerId": "fixture"}, 200, a.bot)["delivery"])
	ctx := context.Background()
	if err := a.store.Write(ctx, func(tx *Tx) error {
		p, e := tx.Get(ctx, "publication", "p0-story-1")
		if e != nil {
			return e
		}
		if e = recallPublication(ctx, tx, Doc{"id": "dev-chief_editor"}, p, "ordinary", "fixture recall"); e != nil {
			return e
		}
		return tx.Delete(ctx, "publication", "p0-story-1")
	}); err != nil {
		t.Fatal(err)
	}
	a.request("POST", "/internal/deliveries/"+str(v["id"])+"/authorize", Doc{"leaseToken": v["leaseToken"]}, 409, a.bot)
	tasks, err := a.store.List(ctx, "publication_recall_task")
	if err != nil || len(tasks) != 0 {
		t.Fatalf("pre-handoff recall generated remote task: %v %v", tasks, err)
	}
}

func TestP0TelegramHTTPFixture(t *testing.T) {
	if os.Getenv("CREATA_LOCAL_TELEGRAM_FIXTURE") != "1" {
		t.Skip("Set CREATA_LOCAL_TELEGRAM_FIXTURE=1 in isolated integration run")
	}
	a, d := p0DeliveryFixture(t)
	path := "/admin/digests/" + str(d["id"])
	a.request("POST", path+"/approve", Doc{"expectedEditionRevision": 1}, 200, "")
	a.request("POST", path+"/send", Doc{"expectedEditionRevision": 1}, 200, "")
	bun, err := exec.LookPath("bun")
	if err != nil {
		t.Fatal(err)
	}
	script, err := filepath.Abs("../../../../scripts/test-p0-telegram-http.ts")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, bun, "--no-env-file", script)
	cmd.Env = []string{"PATH=" + os.Getenv("PATH"), "HOME=" + os.Getenv("HOME"), "CREATA_ENV=test", "CREATA_TEST_API_ORIGIN=" + a.server.URL, "CREATA_BOT_SERVICE_TOKEN=" + a.bot}
	output, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("P0 Telegram local transport failed: %v %s", err, output)
	}
	t.Log(string(output))
	deliveries, err := a.store.List(ctx, "delivery")
	if err != nil || len(deliveries) != 1 || deliveries[0]["status"] != "sent" || receiptID(deliveries[0]["messageId"]) != "42" {
		t.Fatalf("missing proof of delivery: %v %v", deliveries, err)
	}
}

func TestP0PostizAdmissionWithdrawalAndUnknownReceipt(t *testing.T) {
	a := setupAPI(t)
	a.login("admin")
	a.app.Config.P0ReleaseMode = true
	f := attachPostiz(t, a, "draft")
	first := a.request("POST", "/admin/articles", validArticle(), 201, "")
	postizAction(a, first, "approve", nil, 200)
	postizAction(a, first, "publish", selections("one"), 409)
	if len(f.posts) != 0 {
		t.Fatal("disabled P0 admission dispatched provider")
	}
	a.app.Config.Environment = "test"
	a.app.Config.P0DeliveryAdmission = "fixture"
	postizAction(a, first, "publish", selections("one"), 200)
	postizAction(a, first, "unpublish", Doc{"recallKind": "mandatory", "note": "Fixture rights recall"}, 200)
	postizRun(t, a)
	if len(f.posts) != 0 || postizItems(a, first)["one/en"]["status"] != "cancelled" {
		t.Fatal("withdrawal did not cancel undelivered target")
	}
	fields := validArticle()
	fields["title"] = localized("P0 accepted draft fixture")
	second := a.request("POST", "/admin/articles", fields, 201, "")
	postizAction(a, second, "approve", nil, 200)
	postizAction(a, second, "publish", selections("one"), 200)
	f.failures["one"] = 503
	postizRun(t, a)
	if len(f.posts) != 1 {
		t.Fatal("fixture did not simulate a single ambiguous post creation")
	}
	postizAction(a, second, "unpublish", Doc{"recallKind": "mandatory", "note": "Fixture unknown provider recall"}, 200)
	tasks, err := a.store.List(context.Background(), "publication_recall_task")
	if err != nil || len(tasks) != 1 || tasks[0]["provider"] != "postiz" {
		t.Fatalf("missing remote recall evidence: %v %v", tasks, err)
	}
	makeDue(t, a)
	postizRun(t, a)
	if len(f.posts) != 1 {
		t.Fatal("uncertain provider create was repeated")
	}
}

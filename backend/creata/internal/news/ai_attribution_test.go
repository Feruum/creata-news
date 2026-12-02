package news

import (
	"context"
	"testing"
	"time"
)

func contextualAIFixture(t *testing.T) (*apiTest, Doc) {
	t.Helper()
	a := setupAPI(t)
	a.login("admin")
	a.request("PATCH", "/admin/settings", Doc{"ai": Doc{"endpoint": "http://127.0.0.1:1/v1", "model": "fixture-model", "apiKey": "fixture-key", "dailyBudgetUsd": 5, "inputPricePerMillion": 1, "outputPricePerMillion": 1}}, 200, "")
	ctx := context.Background()
	if err := a.store.Write(ctx, func(tx *Tx) error {
		return tx.Put(ctx, "job", Doc{"id": "ai-attribution-fixture", "kind": "classify", "status": "running", "leaseToken": "fixture-lease", "leaseUntil": time.Now().Add(time.Hour).Format(time.RFC3339), "attempts": 1})
	}); err != nil {
		t.Fatal(err)
	}
	return a, Doc{"requestId": "fixture-request", "estimatedCostUsd": 0.2, "jobId": "ai-attribution-fixture", "phase": "classification", "model": "fixture-model", "leaseToken": "fixture-lease"}
}

func TestAIAttributionHandoffReconciliation(t *testing.T) {
	a, input := contextualAIFixture(t)
	reserve := a.request("POST", "/internal/ai/reserve", input, 200, a.worker)
	rid := str(reserve["reservationId"])
	if !boolean(reserve["handoffRequired"]) {
		t.Fatal("contextual accounting must require handoff")
	}
	replay := a.request("POST", "/internal/ai/reserve", input, 200, a.worker)
	if replay["reservationId"] != rid {
		t.Fatal("reservation replay changed identity")
	}
	conflict := clone(input)
	conflict["model"] = "other-model"
	a.request("POST", "/internal/ai/reserve", conflict, 409, a.worker)
	endpoint := "/internal/ai/" + rid
	lease := Doc{"jobId": input["jobId"], "phase": input["phase"], "leaseToken": input["leaseToken"]}
	if result := a.request("POST", endpoint+"/handoff", lease, 200, a.worker); !boolean(result["authorized"]) {
		t.Fatal("first handoff was not authorized")
	}
	if result := a.request("POST", endpoint+"/handoff", lease, 200, a.worker); boolean(result["authorized"]) {
		t.Fatal("handoff replay authorized a second paid call")
	}
	second := clone(input)
	second["requestId"] = "another-request"
	a.request("POST", "/internal/ai/reserve", second, 409, a.worker)
	a.request("POST", endpoint+"/unknown", lease, 200, a.worker)
	a.request("POST", "/internal/jobs/ai-attribution-fixture/fail", Doc{"leaseToken": "fixture-lease", "error": "Ambiguous transport", "retryable": true, "errorClass": "unknown_after_handoff"}, 200, a.worker)
	feedback, err := a.store.Get(context.Background(), "job", "ai-attribution-fixture")
	if err != nil || feedback["status"] != "failed" || !boolean(feedback["requiresAIReconciliation"]) {
		t.Fatalf("job did not stop for reconciliation: %v %v", feedback, err)
	}
	a.request("POST", "/admin/jobs/ai-attribution-fixture/retry", Doc{}, 409, "")
	action := "/admin/jobs/ai-attribution-fixture/reconcile-ai"
	a.request("POST", action, Doc{"reservationId": rid, "outcome": "charged", "actualCostUsd": 0.1, "inputTokens": 10, "outputTokens": 25}, 400, "")
	evidence := Doc{"reservationId": rid, "outcome": "charged", "actualCostUsd": 0.1, "inputTokens": 10, "outputTokens": 25, "proof": "Fixture provider statement"}
	a.request("POST", action, evidence, 200, "")
	a.request("POST", action, evidence, 200, "")
	evidence["proof"] = "different"
	a.request("POST", action, evidence, 409, "")
	status := a.request("GET", endpoint+"/status", nil, 200, a.worker)
	if status["outcome"] != "committed" || status["resolvedAt"] == nil {
		t.Fatalf("missing resolution: %v", status)
	}
	a.request("POST", "/admin/jobs/ai-attribution-fixture/retry", Doc{}, 200, "")
	var job, phase, model string
	var cost float64
	if err = a.store.Pool.QueryRow(context.Background(), "SELECT job_id,phase,model,cost FROM creata_ai_reservations WHERE id=$1", rid).Scan(&job, &phase, &model, &cost); err != nil || job != input["jobId"] || phase != "classification" || model != "fixture-model" || cost != 0.1 {
		t.Fatalf("wrong attribution: %s %s %s %v %v", job, phase, model, cost, err)
	}
}

func TestAIAttributionCommitReceiptAndAbandonedHandoff(t *testing.T) {
	a, input := contextualAIFixture(t)
	invalid := clone(input)
	invalid["phase"] = "review"
	a.request("POST", "/internal/ai/reserve", invalid, 400, a.worker)
	r := a.request("POST", "/internal/ai/reserve", input, 200, a.worker)
	rid := str(r["reservationId"])
	receipt := Doc{"reservationId": rid, "costUsd": 0.01, "inputTokens": 4, "outputTokens": 8}
	a.request("POST", "/internal/ai/commit", receipt, 409, a.worker)
	endpoint := "/internal/ai/" + rid
	a.request("POST", endpoint+"/handoff", Doc{"jobId": input["jobId"], "phase": input["phase"], "leaseToken": input["leaseToken"]}, 200, a.worker)
	ctx := context.Background()
	if err := a.store.Write(ctx, func(tx *Tx) error {
		j, e := tx.Get(ctx, "job", "ai-attribution-fixture")
		if e != nil {
			return e
		}
		j["leaseUntil"] = time.Now().Add(-time.Minute).Format(time.RFC3339)
		return tx.Put(ctx, "job", j)
	}); err != nil {
		t.Fatal(err)
	}
	if claim := a.request("POST", "/internal/jobs/claim", Doc{"workerId": "replacement"}, 200, a.worker); claim["job"] != nil {
		t.Fatal("replacement worker claimed unresolved paid job")
	}
	stopped, err := a.store.Get(ctx, "job", "ai-attribution-fixture")
	if err != nil || !boolean(stopped["requiresAIReconciliation"]) {
		t.Fatalf("abandoned handoff not held: %v %v", stopped, err)
	}
}

func TestAIAttributionPeriodMetricsAndCommitTime(t *testing.T) {
	a, input := contextualAIFixture(t)
	rid := str(a.request("POST", "/internal/ai/reserve", input, 200, a.worker)["reservationId"])
	a.request("POST", "/internal/ai/"+rid+"/handoff", Doc{"jobId": input["jobId"], "phase": input["phase"], "leaseToken": input["leaseToken"]}, 200, a.worker)
	receipt := Doc{"reservationId": rid, "costUsd": 0.12, "inputTokens": 30, "outputTokens": 40}
	a.request("POST", "/internal/ai/commit", receipt, 200, a.worker)
	ctx := context.Background()
	var first, after time.Time
	if err := a.store.Pool.QueryRow(ctx, "SELECT committed_at FROM creata_ai_reservations WHERE id=$1", rid).Scan(&first); err != nil {
		t.Fatal(err)
	}
	a.request("POST", "/internal/ai/commit", receipt, 200, a.worker)
	if err := a.store.Pool.QueryRow(ctx, "SELECT committed_at FROM creata_ai_reservations WHERE id=$1", rid).Scan(&after); err != nil || !first.Equal(after) {
		t.Fatalf("commit time changed: %v %v", after, err)
	}
	a.request("POST", "/internal/ai/commit", Doc{"reservationId": rid, "costUsd": 0.13, "inputTokens": 30, "outputTokens": 40}, 409, a.worker)
	a.request("POST", "/internal/jobs/ai-attribution-fixture/fail", Doc{"leaseToken": "fixture-lease", "error": "Invalid output", "errorClass": "validation"}, 200, a.worker)
	if err := a.store.Write(ctx, func(tx *Tx) error {
		if _, err := tx.Exec(ctx, "INSERT INTO creata_ai_reservations(id,request_id,reserved,cost,committed) VALUES('legacy-ai','legacy-request',0.2,0.2,true)"); err != nil {
			return err
		}
		return tx.Put(ctx, "job", Doc{"id": "fixture-success", "kind": "draft", "status": "succeeded", "finishedAt": now()})
	}); err != nil {
		t.Fatal(err)
	}
	location, _ := time.LoadLocation("Asia/Qyzylorda")
	today := time.Now().In(location)
	query := "?from=" + today.Format(time.DateOnly) + "&to=" + today.AddDate(0, 0, 1).Format(time.DateOnly)
	data := a.request("GET", "/admin/analytics"+query, nil, 200, "")
	m := object(data["editorialMetricsV2"])
	ai := object(m["ai"])
	if number(ai["attributedCostUsd"]) != 0.12 || number(ai["legacyUnattributedCostUsd"]) != 0.2 || number(ai["operationalFailureShare"]) != 0.5 || integer(object(ai["errorsByClass"])["validation"]) != 1 || len(array(ai["attribution"])) != 1 {
		t.Fatalf("bad attributable metrics: %v", m)
	}
	a.request("GET", "/admin/analytics?from=invalid&to=2026-12-02", nil, 400, "")
	a.login("editor")
	d := a.request("GET", "/admin/analytics"+query, nil, 200, "")
	if d["editorialMetricsV2"] != nil {
		t.Fatal("private cost attribution visible to ordinary editor")
	}
}

func TestAIHandoffRevalidatesDayAndCompletedPhase(t *testing.T) {
	a, input := contextualAIFixture(t)
	a.app.Config.P0ReleaseMode = true
	a.request("POST", "/internal/ai/reserve", Doc{"requestId": "legacy", "estimatedCostUsd": 0.1}, 409, a.worker)
	rid := str(a.request("POST", "/internal/ai/reserve", input, 200, a.worker)["reservationId"])
	lookup := a.request("GET", "/internal/ai/requests/fixture-request", nil, 200, a.worker)
	if lookup["reservationId"] != rid {
		t.Fatal("pending reservation lookup failed")
	}
	ctx := context.Background()
	if err := a.store.Write(ctx, func(tx *Tx) error {
		_, err := tx.Exec(ctx, "UPDATE creata_ai_reservations SET day=CURRENT_DATE-1 WHERE id=$1", rid)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, "INSERT INTO creata_ai_reservations(id,request_id,reserved) VALUES('current-day','current-day',4.9)")
		return err
	}); err != nil {
		t.Fatal(err)
	}
	lease := Doc{"jobId": input["jobId"], "phase": input["phase"], "leaseToken": input["leaseToken"]}
	endpoint := "/internal/ai/" + rid
	a.request("POST", endpoint+"/handoff", lease, 429, a.worker)
	var outcome string
	if err := a.store.Pool.QueryRow(ctx, "SELECT outcome FROM creata_ai_reservations WHERE id=$1", rid).Scan(&outcome); err != nil || outcome != "reserved" {
		t.Fatalf("rollover incorrectly authorized: %s %v", outcome, err)
	}
	if err := a.store.Write(ctx, func(tx *Tx) error {
		job, e := tx.Get(ctx, "job", str(input["jobId"]))
		if e != nil {
			return e
		}
		job["checkpoints"] = Doc{"classification": Doc{"status": "succeeded"}}
		return tx.Put(ctx, "job", job)
	}); err != nil {
		t.Fatal(err)
	}
	a.request("POST", endpoint+"/handoff", lease, 409, a.worker)
}

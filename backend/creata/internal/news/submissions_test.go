package news

import (
	"context"
	"testing"
)

func TestSubmissionProjectionDoesNotExposeRestrictedArticles(t *testing.T) {
	u := Doc{"id": "a", "roles": []any{"author"}}
	job := Doc{"id": "job", "status": "succeeded", "createdAt": "2026-11-30T00:00:00Z", "updatedAt": "2026-11-30T00:00:00Z", "payload": Doc{"source": Doc{"url": "https://example.org/story"}}}
	story := Doc{"id": "story", "title": "Story", "categoryId": "ai", "status": "classified"}
	other := Doc{"id": "article", "authorId": "b", "title": localized("Private headline"), "status": "writing"}
	cases := []struct {
		name                              string
		user, story, article              Doc
		classification, draftStatus       string
		wantState, wantStory, wantArticle string
	}{
		{"missing collection result", u, nil, nil, "", "", "no_result", "", ""},
		{"queued classification", u, Doc{"id": "story", "status": "new"}, nil, "queued", "", "classifying", "", ""},
		{"failed classification", u, Doc{"id": "story", "status": "new"}, nil, "failed", "", "selection_failed", "", ""},
		{"missing classification", u, Doc{"id": "story", "status": "new"}, nil, "", "", "selection_failed", "", ""},
		{"classified and ready", u, story, nil, "", "", "ready", "story", ""},
		{"outside editor vertical", Doc{"id": "e", "roles": []any{"editor"}, "verticals": []any{"science"}}, story, nil, "", "", "restricted", "", ""},
		{"other author's draft", u, Doc{"id": "story", "articleId": "article"}, other, "", "", "restricted", "", ""},
		{"chief can open draft", Doc{"id": "c", "roles": []any{"chief_editor"}}, Doc{"id": "story", "articleId": "article"}, other, "", "running", "drafting", "story", "article"},
		{"failed draft can be opened", Doc{"id": "c", "roles": []any{"chief_editor"}}, Doc{"id": "story", "articleId": "article"}, other, "", "failed", "draft_failed", "story", "article"},
		{"writing without a current AI job", Doc{"id": "c", "roles": []any{"chief_editor"}}, Doc{"id": "story", "articleId": "article"}, other, "", "", "article", "story", "article"},
		{"completed AI job is no longer drafting", Doc{"id": "c", "roles": []any{"chief_editor"}}, Doc{"id": "story", "articleId": "article"}, other, "", "succeeded", "article", "story", "article"},
		{"queued rework is drafting", u, Doc{"id": "story", "articleId": "article"}, Doc{"id": "article", "authorId": "a", "status": "rework"}, "", "queued", "drafting", "story", "article"},
		{"own finished draft", u, Doc{"id": "story", "articleId": "article"}, Doc{"id": "article", "authorId": "a", "status": "review", "title": localized("Review")}, "", "", "article", "story", "article"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			receipt := projectSubmission(tc.user, job, tc.story, tc.article, tc.classification, tc.draftStatus)
			if str(receipt["state"]) != tc.wantState || str(receipt["storyId"]) != tc.wantStory || str(receipt["articleId"]) != tc.wantArticle {
				t.Fatalf("incorrect projection: %v", receipt)
			}
			if tc.wantState == "restricted" && receipt["title"] != nil {
				t.Fatalf("private headline exposed: %v", receipt)
			}
			if boolean(receipt["canRetry"]) || receipt["payload"] != nil {
				t.Fatalf("successful collection is not retryable and exposes no job data: %v", receipt)
			}
		})
	}
}

func TestAPIManualSubmissionReceiptsOwnershipRetryAndResults(t *testing.T) {
	a := setupAPI(t)
	a.login("author")
	a.request("POST", "/admin/bank/collect", Doc{"url": "https://example.org/receipt", "locale": "ru"}, 202, "")
	job := object(a.request("POST", "/admin/bank/collect", Doc{"url": "https://example.org/receipt?utm_source=test", "locale": "ru"}, 202, "")["job"])
	jid := str(job["id"])
	items := array(a.request("GET", "/admin/bank/submissions", nil, 200, "")["items"])
	if len(items) != 1 || str(object(items[0])["id"]) != jid || str(object(items[0])["state"]) != "queued" || len(object(items[0])) != 6 {
		t.Fatalf("expected a single narrow receipt for duplicate active collection: %v", items)
	}
	a.request("POST", "/admin/jobs/"+jid+"/retry", nil, 403, "")
	a.request("POST", "/admin/bank/submissions/"+jid+"/retry", nil, 409, "")
	distinct := object(a.request("POST", "/admin/bank/collect", Doc{"url": "https://example.org/receipt", "locale": "ru", "topics": []any{"science"}}, 202, "")["job"])
	if str(distinct["id"]) == jid {
		t.Fatal("different topics were incorrectly deduplicated")
	}
	if e := a.store.Write(context.Background(), func(tx *Tx) error { return tx.Delete(context.Background(), "job", str(distinct["id"])) }); e != nil {
		t.Fatal(e)
	}
	a.login("editor")
	if own := array(a.request("GET", "/admin/bank/submissions", nil, 200, "")["items"]); len(own) != 0 {
		t.Fatalf("other actor's submission leaked: %v", own)
	}
	a.request("POST", "/admin/bank/submissions/"+jid+"/retry", nil, 404, "")
	a.login("author")
	claimed := object(a.request("POST", "/internal/jobs/claim", Doc{"workerId": "receipt-test", "kinds": []any{"collect"}}, 200, a.worker)["job"])
	if str(claimed["id"]) != jid {
		t.Fatal(claimed)
	}
	a.request("POST", "/internal/jobs/"+jid+"/fail", Doc{"leaseToken": claimed["leaseToken"], "error": "private diagnostics", "notConfigured": true}, 200, a.worker)
	receipt := object(array(a.request("GET", "/admin/bank/submissions", nil, 200, "")["items"])[0])
	if str(receipt["state"]) != "not_configured" || !boolean(receipt["canRetry"]) || receipt["error"] != nil || receipt["leaseToken"] != nil {
		t.Fatal(receipt)
	}
	retry := a.request("POST", "/admin/bank/submissions/"+jid+"/retry", nil, 200, "")
	if str(retry["state"]) != "queued" || boolean(retry["canRetry"]) {
		t.Fatal(retry)
	}
	claimed = object(a.request("POST", "/internal/jobs/claim", Doc{"workerId": "receipt-test", "kinds": []any{"collect"}}, 200, a.worker)["job"])
	a.request("POST", "/internal/jobs/"+jid+"/complete", Doc{"leaseToken": claimed["leaseToken"], "result": Doc{"items": []any{}}}, 200, a.worker)
	receipt = object(array(a.request("GET", "/admin/bank/submissions", nil, 200, "")["items"])[0])
	if str(receipt["state"]) != "no_result" || receipt["storyId"] != nil {
		t.Fatal(receipt)
	}

	a.login("admin")
	if e := a.store.Write(context.Background(), func(tx *Tx) error {
		u, e := tx.Get(context.Background(), "user", "dev-admin")
		if e != nil {
			return e
		}
		u["roles"] = []any{"admin"}
		return tx.Put(context.Background(), "user", u)
	}); e != nil {
		t.Fatal(e)
	}
	a.request("GET", "/admin/bank/submissions", nil, 403, "")
	a.request("POST", "/admin/bank/submissions/"+jid+"/retry", nil, 403, "")
}

func TestAPIManualSubmissionFollowsDuplicateAndMergedStory(t *testing.T) {
	a := setupAPI(t)
	a.login("author")
	job := object(a.request("POST", "/admin/bank/collect", Doc{"url": "https://example.org/submitted", "locale": "ru"}, 202, "")["job"])
	jid := str(job["id"])
	source := object(object(job["payload"])["source"])
	ctx := context.Background()
	if e := a.store.Write(ctx, func(tx *Tx) error {
		job["status"] = "succeeded"
		if e := tx.Put(ctx, "job", job); e != nil {
			return e
		}
		for _, doc := range []Doc{
			{"id": "donor", "mergedInto": "canonical", "status": "merged"},
			{"id": "canonical", "title": "Processed duplicate", "status": "classified", "categoryId": "ai"},
		} {
			if e := tx.Put(ctx, "story", doc); e != nil {
				return e
			}
		}
		return tx.Put(ctx, "raw_item", Doc{"id": "evidence-for-submission", "sourceId": source["id"], "storyId": "donor", "url": "https://example.org/redirected"})
	}); e != nil {
		t.Fatal(e)
	}
	receipt := object(array(a.request("GET", "/admin/bank/submissions", nil, 200, "")["items"])[0])
	if str(receipt["id"]) != jid || str(receipt["state"]) != "ready" || str(receipt["storyId"]) != "canonical" {
		t.Fatal(receipt)
	}
	if e := a.store.Write(ctx, func(tx *Tx) error {
		return tx.Put(ctx, "raw_item", Doc{"id": "second-evidence-for-submission", "sourceId": source["id"], "storyId": "different"})
	}); e != nil {
		t.Fatal(e)
	}
	receipt = object(array(a.request("GET", "/admin/bank/submissions", nil, 200, "")["items"])[0])
	if str(receipt["state"]) != "multiple" || receipt["storyId"] != nil {
		t.Fatal(receipt)
	}
}

func TestAPIManualSubmissionClassificationAndLinkedDraft(t *testing.T) {
	a := setupAPI(t)
	a.login("author")
	claim := func(kind string) Doc {
		return object(a.request("POST", "/internal/jobs/claim", Doc{"workerId": "manual-receipts", "kinds": []any{kind}}, 200, a.worker)["job"])
	}
	complete := func(job, result Doc) {
		a.request("POST", "/internal/jobs/"+str(job["id"])+"/complete", Doc{"leaseToken": job["leaseToken"], "result": result}, 200, a.worker)
	}
	fail := func(job Doc) {
		a.request("POST", "/internal/jobs/"+str(job["id"])+"/fail", Doc{"leaseToken": job["leaseToken"], "error": "private worker error"}, 200, a.worker)
	}
	submit := func() Doc {
		return object(a.request("POST", "/admin/bank/collect", Doc{"url": "https://example.org/intake", "locale": "ru"}, 202, "")["job"])
	}
	receiptFor := func(job Doc) Doc {
		items := array(a.request("GET", "/admin/bank/submissions", nil, 200, "")["items"])
		for _, item := range items {
			r := object(item)
			if str(r["id"]) == str(job["id"]) {
				return r
			}
		}
		t.Fatalf("missing receipt for %v", job["id"])
		return nil
	}
	checkState := func(job Doc, expected string) Doc {
		r := receiptFor(job)
		if str(r["state"]) != expected {
			t.Fatalf("expected %s, got %v", expected, r)
		}
		return r
	}
	job := submit()
	collection := claim("collect")
	// Hermes can return a canonical URL different from the submitted link.
	result := Doc{"items": []any{Doc{"url": "https://example.org/redirect", "title": "A supported scientific finding", "text": "The underlying study is available.", "locale": "ru"}}}
	complete(collection, result)
	checkState(job, "classifying")
	classification := claim("classify")
	fail(classification)
	checkState(job, "selection_failed")
	a.login("admin")
	a.request("POST", "/admin/jobs/"+str(classification["id"])+"/retry", nil, 200, "")
	a.login("author")
	checkState(job, "classifying")
	complete(claim("classify"), Doc{"categoryId": "science", "region": "KZ", "tags": []string{}, "score": 10, "reason": "Below the automatic selection threshold"})
	ready := checkState(job, "ready")
	// A second submission retains its own raw provenance to the same story.
	duplicate := submit()
	complete(claim("collect"), result)
	if other := checkState(duplicate, "ready"); str(other["storyId"]) != str(ready["storyId"]) {
		t.Fatal(other)
	}
	draft := a.request("POST", "/admin/bank/"+str(ready["storyId"])+"/draft", nil, 201, "")
	drafting := checkState(duplicate, "drafting")
	if str(drafting["articleId"]) != str(draft["id"]) || str(drafting["format"]) != "article" {
		t.Fatal(drafting)
	}
	draftJob := claim("draft")
	fail(draftJob)
	if failed := checkState(job, "draft_failed"); boolean(failed["canRetry"]) || str(failed["articleId"]) != str(draft["id"]) {
		t.Fatal(failed)
	}
	// The same source can resolve to another actor's draft but must not leak it.
	a.login("editor")
	editorJob := submit()
	complete(claim("collect"), result)
	checkState(editorJob, "draft_failed") // Editor has this vertical.
	ctx := context.Background()
	if e := a.store.Write(ctx, func(tx *Tx) error {
		editor, e := tx.Get(ctx, "user", "dev-editor")
		if e != nil {
			return e
		}
		editor["verticals"] = []any{"ai"}
		return tx.Put(ctx, "user", editor)
	}); e != nil {
		t.Fatal(e)
	}
	restricted := checkState(editorJob, "restricted")
	if restricted["articleId"] != nil || restricted["storyId"] != nil || restricted["title"] != nil || restricted["format"] != nil {
		t.Fatal(restricted)
	}
	if count := len(array(a.request("GET", "/public/articles", nil, 200, "")["items"])); count != 0 {
		t.Fatalf("draft leaked publicly: %d", count)
	}
}

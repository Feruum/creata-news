package news

import (
	"context"
	"testing"
	"time"
)

func TestP0OpportunityVerificationAndPublicProjection(t *testing.T) {
	a := setupAPI(t)
	a.app.Config.P0ReleaseMode = true
	a.login("editor")
	nowAt := time.Now()
	deadline := nowAt.Add(48 * time.Hour).UTC().Format(time.RFC3339)
	payload := Doc{"title": localized("Verified grant"), "description": localized("Official details"), "organization": "Fixture organization", "type": "grant", "country": "KZ", "categoryId": "ai", "url": "https://example.org/grant", "deadline": deadline, "status": "approved"}
	a.request("POST", "/admin/opportunities", payload, 409, "")
	payload["verify"] = Doc{"evidenceUrl": "https://example.org/grant", "deadlineTimezone": "UTC"}
	verified := a.request("POST", "/admin/opportunities", payload, 200, "")
	oid := str(verified["id"])
	if oid == "" || str(object(verified["verification"])["id"]) == "" {
		t.Fatalf("missing verification: %#v", verified)
	}
	public := a.request("GET", "/public/opportunities/"+oid, nil, 200, "")
	if public["verification"] != nil || str(public["verificationId"]) == "" {
		t.Fatalf("bad public projection: %#v", public)
	}
	a.request("PATCH", "/admin/opportunities/"+oid, Doc{"deadlineTimezone": "UTC", "expectedUpdatedAt": "stale", "verify": Doc{"evidenceUrl": "https://example.org/grant", "deadlineTimezone": "UTC"}}, 409, "")
	changed := a.request("PATCH", "/admin/opportunities/"+oid, Doc{"title": localized("Revised grant")}, 200, "")
	if str(changed["status"]) != "pending" || changed["verification"] != nil {
		t.Fatalf("edit did not invalidate verification: %#v", changed)
	}
	a.request("GET", "/public/opportunities/"+oid, nil, 404, "")
	ctx := context.Background()
	if err := a.store.Write(ctx, func(tx *Tx) error {
		return tx.Put(ctx, "opportunity", Doc{"id": "legacy-unverified", "status": "approved", "deadline": deadline})
	}); err != nil {
		t.Fatal(err)
	}
	items := a.request("GET", "/public/opportunities", nil, 200, "")
	if len(array(items["items"])) != 0 {
		t.Fatalf("unverified visible: %#v", items)
	}
}

func TestOpportunityVerificationFreshness(t *testing.T) {
	at := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	record := Doc{"id": "op", "status": "approved", "title": localized("A"), "description": localized("B"), "organization": "X", "type": "grant", "country": "KZ", "url": "https://example.org/grant", "deadline": at.Add(48 * time.Hour).Format(time.RFC3339)}
	if err := verifyOpportunity(record, Doc{"evidenceUrl": "https://example.org/grant", "deadlineTimezone": "UTC"}, "editor-one", at); err != nil {
		t.Fatal(err)
	}
	if !activeOpportunity(record, at.Add(time.Hour)) {
		t.Fatal("current verification rejected")
	}
	stale := clone(record)
	object(stale["verification"])["checkedAt"] = at.Add(-7*24*time.Hour - time.Second).Format(time.RFC3339)
	if activeOpportunity(stale, at) {
		t.Fatal("stale verification accepted")
	}
	record["title"] = localized("Changed")
	if activeOpportunity(record, at) {
		t.Fatal("modified record retained verification")
	}
}

package news

import (
	"context"
	"testing"
)

func TestBankManualClassification(t *testing.T) {
	a := setupAPI(t)
	a.login("admin")
	ctx := context.Background()
	story := Doc{"id": "manual-classification", "categoryId": "ai", "region": "World", "score": 12, "createdAt": now(), "sources": []any{Doc{"url": "https://example.org/source"}}}
	if err := a.store.Write(ctx, func(tx *Tx) error { return tx.Put(ctx, "story", story) }); err != nil {
		t.Fatal(err)
	}
	path := "/admin/bank/manual-classification/classification"
	input := Doc{"categoryId": "ai", "region": " Алматы ", "expectedUpdatedAt": story["createdAt"]}
	a.login("author")
	a.request("PATCH", path, input, 403, "")
	a.login("chief_editor")
	updated := a.request("PATCH", path, input, 200, "")
	if updated["region"] != "Алматы" || updated["classificationSource"] != "manual" || integer(updated["score"]) != 12 {
		t.Fatalf("manual classification lost evidence or score: %v", updated)
	}
	a.request("PATCH", path, input, 409, "")
	if err := a.store.Write(ctx, func(tx *Tx) error { updated["articleId"] = "existing"; return tx.Put(ctx, "story", updated) }); err != nil {
		t.Fatal(err)
	}
	a.request("PATCH", path, Doc{"categoryId": "ai", "region": "Astana", "expectedUpdatedAt": updated["updatedAt"]}, 409, "")
}

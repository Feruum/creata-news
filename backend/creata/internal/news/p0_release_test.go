package news

import (
	"context"
	"testing"
	"time"
)

func TestP0ChiefApprovalAndScheduledAuthority(t *testing.T) {
	a := setupAPI(t)
	a.app.Config.P0ReleaseMode = true
	a.login("admin")
	article := a.request("POST", "/admin/articles", validArticle(), 201, "")
	aid := str(article["id"])
	path := "/admin/articles/" + aid + "/actions"
	ctx := context.Background()
	a.login("editor")
	if err := a.store.Write(ctx, func(tx *Tx) error {
		u, err := tx.Get(ctx, "user", "dev-editor")
		if err != nil {
			return err
		}
		u["verticals"] = []any{article["categoryId"]}
		return tx.Put(ctx, "user", u)
	}); err != nil {
		t.Fatal(err)
	}
	a.request("POST", path, Doc{"action": "approve", "expectedRevision": 1}, 403, "")
	a.login("chief_editor")
	approved := a.request("POST", path, Doc{"action": "approve", "expectedRevision": 1}, 200, "")
	if str(approved["approvedBy"]) != "dev-chief_editor" {
		t.Fatal("approval lacks actor proof")
	}
	a.request("POST", path, Doc{"action": "schedule", "expectedRevision": 1, "scheduledAt": time.Now().Add(time.Hour).UTC().Format(time.RFC3339)}, 200, "")
	if err := a.store.Write(ctx, func(tx *Tx) error {
		u, err := tx.Get(ctx, "user", "dev-chief_editor")
		if err != nil {
			return err
		}
		u["roles"] = []any{"reader"}
		if err = tx.Put(ctx, "user", u); err != nil {
			return err
		}
		d, err := tx.Get(ctx, "article", aid)
		if err != nil {
			return err
		}
		d["scheduledAt"] = time.Now().Add(-time.Minute).UTC().Format(time.RFC3339)
		return tx.Put(ctx, "article", d)
	}); err != nil {
		t.Fatal(err)
	}
	if err := a.app.Tick(ctx); err != nil {
		t.Fatal(err)
	}
	draft, err := a.store.Get(ctx, "article", aid)
	if err != nil || draft["status"] != "review" || integer(draft["approvedRevision"]) != 0 {
		t.Fatalf("scheduled release retained invalid authority: %#v %v", draft, err)
	}
	a.request("GET", "/public/articles/"+str(article["slug"]), nil, 404, "")
}

func TestP0DeliveryAdmissionAndLaunchCommunityDisabled(t *testing.T) {
	a := setupAPI(t)
	a.app.Config.P0ReleaseMode = true
	a.login("admin")
	ctx := context.Background()
	if err := a.store.Write(ctx, func(tx *Tx) error {
		if err := tx.Put(ctx, "digest", Doc{"id": "p0-digest", "kind": "channel", "status": "approved", "articles": []any{}, "opportunities": []any{}}); err != nil {
			return err
		}
		if err := tx.Put(ctx, "delivery", Doc{"id": "p0-delivery", "chatId": a.app.Config.ChannelID, "status": "queued"}); err != nil {
			return err
		}
		return tx.Put(ctx, "launch", Doc{"id": "launch-p0", "slug": "launch-p0", "status": "published", "name": "Fixture launch", "photo": "/local-unverified.jpg", "logoUrl": "https://example.org/unverified.png"})
	}); err != nil {
		t.Fatal(err)
	}
	a.request("POST", "/admin/digests/p0-digest/send", Doc{}, 503, "")
	claim := a.request("POST", "/internal/deliveries/claim", Doc{"workerId": "test"}, 200, a.bot)
	if claim["delivery"] != nil {
		t.Fatal("disabled admission claimed a delivery")
	}
	item := a.request("GET", "/public/launches/launch-p0", nil, 200, "")
	if str(item["photo"]) != "" || str(item["logoUrl"]) != "" {
		t.Fatalf("unaccepted media published: %#v", item)
	}
	a.login("reader")
	a.request("POST", "/account/launches/launch-p0/vote", Doc{"voted": true}, 403, "")
	a.request("POST", "/account/launches/launch-p0/comments", Doc{"body": "Fixture comment", "clientId": "fixture-comment"}, 403, "")
	a.request("POST", "/account/telegram-link", Doc{}, 403, "")
	a.request("PATCH", "/account", Doc{"frequency": "weekly"}, 403, "")
	a.request("PATCH", "/account", Doc{"name": "Fixture reader"}, 200, "")
	if err := a.store.Write(ctx, func(tx *Tx) error {
		if err := tx.Put(ctx, "launch_comment", Doc{"id": "reader-cleanup", "launchId": "launch-p0", "authorId": "dev-reader", "authorName": "Reader", "body": "Own comment", "createdAt": now()}); err != nil {
			return err
		}
		return tx.Put(ctx, "launch_comment", Doc{"id": "other-comment", "launchId": "launch-p0", "authorId": "someone-else", "authorName": "Other", "body": "Other comment", "createdAt": now()})
	}); err != nil {
		t.Fatal(err)
	}
	own := a.request("GET", "/public/launches/launch-p0/comments", nil, 200, "")
	if integer(own["total"]) != 1 || str(object(array(own["items"])[0])["id"]) != "reader-cleanup" {
		t.Fatalf("private cleanup visibility: %v", own)
	}
	a.request("DELETE", "/account/launches/launch-p0/comments/other-comment", nil, 403, "")
	a.request("DELETE", "/account/launches/launch-p0/comments/reader-cleanup", nil, 200, "")
	a.login("chief_editor")
	mod := a.request("GET", "/public/launches/launch-p0/comments", nil, 200, "")
	if integer(mod["total"]) != 1 {
		t.Fatalf("moderation cleanup visibility: %v", mod)
	}
	a.request("DELETE", "/account/launches/launch-p0/comments/other-comment", nil, 200, "")

}

func TestP0MandatoryRecallPreservesHistory(t *testing.T) {
	a := setupAPI(t)
	a.app.Config.P0ReleaseMode = true
	a.login("chief_editor")
	article := a.request("POST", "/admin/articles", validArticle(), 201, "")
	aid := str(article["id"])
	path := "/admin/articles/" + aid + "/actions"
	a.request("POST", path, Doc{"action": "approve", "expectedRevision": 1}, 200, "")
	a.request("POST", path, Doc{"action": "publish", "expectedRevision": 1}, 200, "")
	ctx := context.Background()
	if err := a.store.Write(ctx, func(tx *Tx) error {
		for _, issue := range []string{"recall-issue-a", "recall-issue-b"} {
			if err := tx.Put(ctx, "newspaper_issue", Doc{"id": issue, "status": "published", "revision": 1, "publishedRevision": 1}); err != nil {
				return err
			}
			if err := tx.Put(ctx, "newspaper_publication", Doc{"id": issue, "revision": 1, "publishedAt": now(), "entries": []any{Doc{"articleId": aid}}}); err != nil {
				return err
			}
		}
		_, err := tx.Exec(ctx, `INSERT INTO creata_postiz_delivery(id,article_id,revision,channel_id,locale,snapshot,status) VALUES ('recall-delivery',$1,1,'fixture','ru','{}','draft'),('cancel-delivery',$1,1,'fixture','en','{}','queued')`, aid)
		if err != nil {
			return err
		}
		return tx.Put(ctx, "digest", Doc{"id": "recall-digest", "kind": "channel", "status": "approved", "articles": []any{Doc{"id": aid, "revision": 1}}})
	}); err != nil {
		t.Fatal(err)
	}
	a.request("POST", path, Doc{"action": "unpublish", "expectedRevision": 1}, 400, "")
	a.request("POST", path, Doc{"action": "unpublish", "expectedRevision": 1, "note": "Ordinary withdrawal", "recallKind": "ordinary"}, 200, "")
	if _, err := a.store.Get(ctx, "newspaper_publication", "recall-issue-a"); err != nil {
		t.Fatal("ordinary withdrawal must retain frozen issue")
	}
	a.request("POST", path, Doc{"action": "unpublish", "expectedRevision": 1, "note": "Rights withdrawn", "recallKind": "mandatory"}, 200, "")
	a.request("GET", "/public/articles/"+str(article["slug"]), nil, 404, "")
	a.request("POST", "/admin/digests/recall-digest/approve", Doc{}, 409, "")
	for _, issue := range []string{"recall-issue-a", "recall-issue-b"} {
		if _, err := a.store.Get(ctx, "newspaper_publication", issue); err == nil {
			t.Fatal("recalled issue remained public")
		}
	}
	history, err := a.store.List(ctx, "newspaper_recall")
	if err != nil || len(history) != 2 {
		t.Fatalf("frozen history lost: %v %v", history, err)
	}
	tasks, err := a.store.List(ctx, "publication_recall_task")
	if err != nil || len(tasks) != 1 || str(tasks[0]["deliveryId"]) != "recall-delivery" {
		t.Fatalf("manual recall tasks: %v %v", tasks, err)
	}
	var status string
	if err = a.store.Pool.QueryRow(ctx, "SELECT status FROM creata_postiz_delivery WHERE id='cancel-delivery'").Scan(&status); err != nil || status != "cancelled" {
		t.Fatalf("queued delivery not cancelled: %s %v", status, err)
	}
	a.request("GET", "/admin/publication-recalls", nil, 200, "")
	resolve := "/admin/publication-recalls/" + str(tasks[0]["id"]) + "/resolve"
	a.request("POST", resolve, Doc{"outcome": "removed", "proof": ""}, 400, "")
	a.request("POST", resolve, Doc{"outcome": "removed", "proof": "Fixture operator record"}, 200, "")
	a.request("POST", resolve, Doc{"outcome": "removed", "proof": "Fixture operator record"}, 200, "")
	a.request("POST", resolve, Doc{"outcome": "not_sent", "proof": "Other proof"}, 409, "")
}

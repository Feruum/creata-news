package news

import (
	"context"
	"crypto/sha256"
	"fmt"
	"net/http"
	"strings"
)

func recallKey(parts ...string) string {
	return fmt.Sprintf("%x", sha256.Sum256([]byte(strings.Join(parts, "\x00"))))
}

// Preserve handed-off transport evidence. A pending task is not a claim that a remote copy was removed.
func hasArticleRevision(entries []any, aid string, rev int) bool {
	for _, entry := range entries {
		item := object(entry)
		if str(item["id"]) == aid && integer(item["revision"]) == rev {
			return true
		}
	}
	return false
}
func recallPublication(ctx context.Context, t *Tx, actor, publication Doc, kind, reason string) error {
	aid, rev := str(publication["id"]), integer(publication["revision"])
	if aid == "" || rev <= 0 {
		return errStatus(409, "Publication snapshot is missing")
	}
	affected := []any{}
	if kind == "mandatory" {
		issues, err := t.List(ctx, "newspaper_publication")
		if err != nil {
			return err
		}
		for _, issue := range issues {
			// The original static issue has no verified article-to-page mapping.
			// Mandatory rights/safety recalls suppress the entire copy until
			// a chief editor has reviewed it; no guess about membership.
			match := str(issue["id"]) == "original-01" && len(array(issue["entries"])) == 0
			for _, entry := range array(issue["entries"]) {
				if str(object(entry)["articleId"]) == aid {
					match = true
					break
				}
			}
			if !match {
				continue
			}
			issueID := str(issue["id"])
			archived := clone(issue)
			archived["id"] = recallKey(issueID, fmt.Sprint(integer(issue["revision"])), str(issue["publishedAt"]))
			archived["issueId"] = issueID
			archived["recalledAt"] = now()
			archived["recallReason"] = reason
			if err = t.Put(ctx, "newspaper_recall", archived); err != nil {
				return err
			}
			if err = t.Delete(ctx, "newspaper_publication", issueID); err != nil {
				return err
			}
			if issueID == "original-01" {
				if err = t.Delete(ctx, "site_page_publication", "newspaper-01"); err != nil {
					return err
				}
				page, err := t.Get(ctx, "site_page", "newspaper-01")
				if err != nil {
					return err
				}
				page["status"] = "draft"
				delete(page, "publishedRevision")
				delete(page, "publishedAt")
				page["updatedAt"] = now()
				page["recallRequired"] = true
				if err = t.Put(ctx, "site_page", page); err != nil {
					return err
				}
				affected = append(affected, issueID)
				continue
			}
			draft, err := t.Get(ctx, "newspaper_issue", issueID)
			if err != nil {
				return err
			}
			draft["status"] = "draft"
			delete(draft, "publishedRevision")
			delete(draft, "publishedAt")
			draft["updatedAt"] = now()
			if err = t.Put(ctx, "newspaper_issue", draft); err != nil {
				return err
			}
			affected = append(affected, issueID)
		}
	}
	if _, err := t.Exec(ctx, `UPDATE creata_postiz_delivery SET status='cancelled',updated_at=now() WHERE article_id=$1 AND revision=$2 AND status IN ('scheduled','queued')`, aid, rev); err != nil {
		return err
	}
	task := func(provider, deliveryID string) error {
		key := recallKey(provider, deliveryID, aid, fmt.Sprint(rev))
		// The evidence record is immutable once created, including any operator resolution.
		_, err := t.Exec(ctx, `INSERT INTO creata_records(kind,id,data) VALUES ('publication_recall_task',$1,$2) ON CONFLICT(kind,id) DO NOTHING`, key, Doc{"id": key, "provider": provider, "deliveryId": deliveryID, "articleId": aid, "revision": rev, "reason": reason, "status": "pending", "createdAt": now()})
		if err == nil {
			affected = append(affected, key)
		}
		return err
	}
	rows, err := t.Query(ctx, `SELECT id FROM creata_postiz_delivery WHERE article_id=$1 AND revision=$2 AND status IN ('sending','uncertain','draft','accepted','published','sent','unknown')`, aid, rev)
	if err != nil {
		return err
	}
	ids := []string{}
	for rows.Next() {
		var value string
		if err = rows.Scan(&value); err != nil {
			rows.Close()
			return err
		}
		ids = append(ids, value)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, deliveryID := range ids {
		if err = task("postiz", deliveryID); err != nil {
			return err
		}
	}
	digests, err := t.List(ctx, "digest")
	if err != nil {
		return err
	}
	selected := map[string]Doc{}
	for _, digest := range digests {
		entries := array(digest["articles"])
		if outside := object(digest["outsideInterest"]); len(outside) > 0 {
			entries = append(entries, outside)
		}
		if !hasArticleRevision(entries, aid, rev) {
			continue
		}
		selected[str(digest["id"])] = digest
		digest["recallRequired"] = true
		if integer(digest["editionRevision"]) > 0 && has([]string{"draft", "approved", "queued"}, str(digest["status"])) {
			// Do not falsely declare an authorized/ambiguous handoff cancelled;
			// its delivery state is assessed below.
			if str(digest["status"]) != "queued" {
				if err = cancelP0Digest(t, ctx, digest, "Publication recalled: "+reason); err != nil {
					return err
				}
			} else if err = t.Put(ctx, "digest", digest); err != nil {
				return err
			}
		} else {
			if has([]string{"draft", "approved"}, str(digest["status"])) {
				digest["status"] = "draft"
			}
			if err = t.Put(ctx, "digest", digest); err != nil {
				return err
			}
		}
	}
	deliveries, err := t.List(ctx, "delivery")
	if err != nil {
		return err
	}
	for _, delivery := range deliveries {
		digest := selected[str(delivery["digestId"])]
		// Immutable references distinguish archived editions from a recomposed
		// current draft. Legacy records retain their conservative recall policy.
		p0 := boolean(delivery["authorizeRequired"]) && integer(delivery["editionRevision"]) > 0
		if p0 {
			if !hasArticleRevision(array(delivery["articleRefs"]), aid, rev) {
				continue
			}
		} else if digest == nil {
			continue
		}
		switch str(delivery["status"]) {
		case "queued", "scheduled":
			if p0 {
				if err = cancelP0Delivery(t, ctx, delivery, digest, "Publication recalled: "+reason); err != nil {
					return err
				}
			} else {
				delivery["status"] = "cancelled"
				delivery["updatedAt"] = now()
				if err = t.Put(ctx, "delivery", delivery); err != nil {
					return err
				}
			}
		case "sending":
			if p0 && str(delivery["handoffAuthorizedAt"]) == "" {
				if err = cancelP0Delivery(t, ctx, delivery, digest, "Publication recalled before handoff: "+reason); err != nil {
					return err
				}
				continue
			}
			if err = task("telegram", str(delivery["id"])); err != nil {
				return err
			}
		case "sent", "unknown", "uncertain", "accepted":
			if err = task("telegram", str(delivery["id"])); err != nil {
				return err
			}
		}
	}

	return t.Audit(ctx, actor, "publication.recall", aid, Doc{"revision": rev, "kind": kind, "reason": reason, "affected": affected})
}

func missingPublication(err error) bool { e, ok := err.(*apiError); return ok && e.status == 404 }

// An ordinary withdrawal can later become mandatory after a rights or safety report.
// Use immutable version history rather than the mutable draft's current revision.
func lastPublication(ctx context.Context, t *Tx, aid string) (Doc, error) {
	versions, err := t.List(ctx, "publication_version")
	if err != nil {
		return nil, err
	}
	var best Doc
	for _, version := range versions {
		if str(version["articleId"]) == aid && (best == nil || integer(version["revision"]) > integer(best["revision"])) {
			best = clone(version)
			best["id"] = aid
		}
	}
	return best, nil
}

func validateCorrection(ctx context.Context, t *Tx, a, input Doc) (Doc, error) {
	previous, err := t.Get(ctx, "publication", str(a["id"]))
	if missingPublication(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if integer(previous["revision"]) == integer(a["revision"]) {
		return nil, nil
	}
	if !has([]string{"ordinary", "substantial"}, str(input["correctionKind"])) || strings.TrimSpace(str(input["note"])) == "" {
		return nil, errStatus(400, "Choose a correction kind and explain the correction")
	}
	return previous, nil
}

func (s *Server) publicationRecalls(w http.ResponseWriter, r *http.Request) error {
	u, err := s.require(r, true)
	if err != nil {
		return err
	}
	if !has(u["roles"], "admin") && !has(u["roles"], "chief_editor") {
		return errStatus(403, "Recall access denied")
	}
	if r.Method == "GET" {
		return s.listResponse(w, r, "publication_recall_task")
	}
	input, err := decode(r)
	if err != nil {
		return err
	}
	proof, outcome := strings.TrimSpace(str(input["proof"])), str(input["outcome"])
	if proof == "" || len(proof) > 4000 || !has([]string{"removed", "corrected", "not_sent"}, outcome) {
		return errStatus(400, "Choose an outcome and provide evidence")
	}
	var out Doc
	err = s.Store.Write(r.Context(), func(t *Tx) error {
		out, err = t.Get(r.Context(), "publication_recall_task", r.PathValue("id"))
		if err != nil {
			return err
		}
		if out["status"] == "resolved" {
			if out["proof"] == proof && out["outcome"] == outcome {
				return nil
			}
			return errStatus(409, "Recall already resolved with different evidence")
		}
		out["status"] = "resolved"
		out["proof"] = proof
		out["outcome"] = outcome
		out["resolvedBy"] = u["id"]
		out["resolvedAt"] = now()
		if err = t.Put(r.Context(), "publication_recall_task", out); err != nil {
			return err
		}
		return t.Audit(r.Context(), u, "publication.recall.resolve", str(out["id"]), Doc{"outcome": outcome})
	})
	if err != nil {
		return err
	}
	respond(w, 200, out)
	return nil
}

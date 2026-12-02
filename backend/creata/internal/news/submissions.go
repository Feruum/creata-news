package news

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"

	"github.com/jackc/pgx/v5"
)

const manualSubmissionFilter = `kind='job' AND data->>'kind'='collect'
 AND data->>'createdBy'=$1 AND data->'payload'->>'actorId'=$1
 AND data->'payload'->'source'->>'createdBy'=$1
 AND data->'payload'->'source'->'oneoff'='true'::jsonb
 AND data->'payload'->'source'->'singlePage'='true'::jsonb
 AND COALESCE(data->'payload'->'source'->>'id','')<>''`

func editorialIntake(u Doc) bool {
	return has(u["roles"], "author") || has(u["roles"], "editor") || has(u["roles"], "chief_editor")
}

func submissionSource(job Doc) Doc {
	return object(object(job["payload"])["source"])
}

func stoppedCollection(job Doc) bool {
	return has([]string{"failed", "not_configured", "cancelled"}, str(job["status"]))
}

func submissionBase(job Doc) Doc {
	return Doc{"id": str(job["id"]), "url": str(submissionSource(job)["url"]),
		"createdAt": str(job["createdAt"]), "updatedAt": str(job["updatedAt"]),
		"state": str(job["status"]), "canRetry": stoppedCollection(job)}
}

func updateSubmissionTime(receipt, origin Doc) {
	if parseTime(origin["updatedAt"]).After(parseTime(receipt["updatedAt"])) {
		receipt["updatedAt"] = origin["updatedAt"]
	}
}

// Project only the fields that the editorial intake needs. Article links use
// the same access rule as the article endpoint, while a new draft must match
// bankDraft's edit permission for an article owned by this user.
func projectSubmission(user, job, story, article Doc, classification, draftStatus string) Doc {
	receipt := submissionBase(job)
	if str(job["status"]) != "succeeded" {
		return receipt
	}
	if story == nil {
		receipt["state"] = "no_result"
		return receipt
	}
	links := linkedArticles(story)
	if len(links) > 1 {
		receipt["state"] = "multiple"
		return receipt
	}
	if len(links) == 1 {
		if article == nil || (!canEdit(user, article) && !has(user["roles"], "admin")) {
			receipt["state"] = "restricted"
			return receipt
		}
		receipt["state"] = "article"
		if has([]string{"writing", "rework"}, str(article["status"])) {
			// A manual edit can leave an article in writing without an AI job.
			// Only a current active job warrants progress polling.
			switch draftStatus {
			case "queued", "running":
				receipt["state"] = "drafting"
			case "failed", "not_configured", "cancelled":
				receipt["state"] = "draft_failed"
			}
		}
		receipt["articleId"] = article["id"]
		receipt["format"] = materialFormat(article)
		receipt["storyId"] = story["id"]
		receipt["title"] = localize(article["title"], locale(str(user["locale"])))
		updateSubmissionTime(receipt, story)
		updateSubmissionTime(receipt, article)
		return receipt
	}
	if str(story["status"]) != "classified" || str(story["categoryId"]) == "" {
		receipt["state"] = "selection_failed"
		if classification == "queued" || classification == "running" {
			receipt["state"] = "classifying"
		}
		return receipt
	}
	if !canEdit(user, Doc{"authorId": user["id"], "categoryId": story["categoryId"]}) {
		receipt["state"] = "restricted"
		return receipt
	}
	receipt["state"] = "ready"
	receipt["storyId"] = story["id"]
	receipt["title"] = story["title"]
	updateSubmissionTime(receipt, story)
	return receipt
}

func submissionJobs(ctx context.Context, tx *Tx, userID string, limit int, extra string, args ...any) ([]Doc, error) {
	// extra is a fixed predicate supplied only by the callers below.
	rows, e := tx.Query(ctx, "SELECT data FROM creata_records WHERE "+manualSubmissionFilter+extra+" ORDER BY created_at DESC,id DESC LIMIT "+fmt.Sprint(limit), append([]any{userID}, args...)...)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	result := []Doc{}
	for rows.Next() {
		var raw []byte
		if e = rows.Scan(&raw); e != nil {
			return nil, e
		}
		var job Doc
		if e = json.Unmarshal(raw, &job); e != nil {
			return nil, e
		}
		result = append(result, job)
	}
	return result, rows.Err()
}

func activeManualSubmission(ctx context.Context, tx *Tx, userID, link, lang string, topics []any) (Doc, error) {
	encoded, e := json.Marshal(topics)
	if e != nil {
		return nil, e
	}
	jobs, e := submissionJobs(ctx, tx, userID, 1, ` AND data->>'status' IN ('queued','running')
 AND data->'payload'->'source'->>'url'=$2 AND data->'payload'->'source'->>'locale'=$3
 AND COALESCE(data->'payload'->'source'->'topics','[]'::jsonb)=$4::jsonb`, link, lang, string(encoded))
	if e != nil || len(jobs) == 0 {
		return nil, e
	}
	return jobs[0], nil
}

func optionalSubmissionRecord(ctx context.Context, tx *Tx, kind, id string) (Doc, error) {
	doc, e := tx.Get(ctx, kind, id)
	var missing *apiError
	if errors.As(e, &missing) && missing.status == 404 {
		return nil, nil
	}
	return doc, e
}

// The source ID is allocated for exactly one manual collection. Unlike URL
// matching, raw_item provenance still identifies duplicates after redirects,
// deduplication and editorial merges/splits.
func buildSubmission(ctx context.Context, tx *Tx, user, job Doc) (Doc, error) {
	if str(job["status"]) != "succeeded" {
		return submissionBase(job), nil
	}
	rows, e := tx.Query(ctx, `SELECT DISTINCT data->>'storyId' FROM creata_records
 WHERE kind='raw_item' AND data->>'sourceId'=$1 AND COALESCE(data->>'storyId','')<>''`, str(submissionSource(job)["id"]))
	if e != nil {
		return nil, e
	}
	ids := []string{}
	for rows.Next() {
		var sid string
		if e = rows.Scan(&sid); e != nil {
			rows.Close()
			return nil, e
		}
		ids = append(ids, sid)
	}
	e = rows.Err()
	rows.Close()
	if e != nil {
		return nil, e
	}

	canonical := map[string]Doc{}
	unresolved := 0
	for _, sid := range ids {
		visited := map[string]bool{}
		for sid != "" && !visited[sid] {
			visited[sid] = true
			story, err := optionalSubmissionRecord(ctx, tx, "story", sid)
			if err != nil {
				return nil, err
			}
			if story == nil {
				break
			}
			if merged := str(story["mergedInto"]); merged != "" {
				sid = merged
				continue
			}
			if str(story["status"]) == "merged" {
				break
			}
			canonical[sid] = story
			sid = ""
		}
		if sid != "" {
			unresolved++
		}
	}
	if len(canonical)+unresolved > 1 {
		receipt := submissionBase(job)
		receipt["state"] = "multiple"
		return receipt, nil
	}
	var story, article Doc
	for _, value := range canonical {
		story = value
	}
	classification, draftStatus := "", ""
	if story != nil {
		links := linkedArticles(story)
		if len(links) == 1 {
			article, e = optionalSubmissionRecord(ctx, tx, "article", str(links[0]))
			if e != nil {
				return nil, e
			}
			if article != nil && (canEdit(user, article) || has(user["roles"], "admin")) && has([]string{"writing", "rework"}, str(article["status"])) {
				e = tx.QueryRow(ctx, `SELECT data->>'status' FROM creata_records WHERE kind='job' AND data->>'kind' IN ('draft','rework')
 AND data->'payload'->'article'->>'id'=$1 AND data->'payload'->>'expectedRevision'=$2
 AND ($3='' OR id=$3) ORDER BY created_at DESC,id DESC LIMIT 1`, str(article["id"]), fmt.Sprint(integer(article["revision"])), str(article["activeAIJobId"])).Scan(&draftStatus)
				if e != nil && !errors.Is(e, pgx.ErrNoRows) {
					return nil, e
				}
			}
		} else if len(links) == 0 && str(story["status"]) != "classified" {
			e = tx.QueryRow(ctx, `SELECT data->>'status' FROM creata_records WHERE kind='job' AND data->>'kind'='classify'
 AND data->'payload'->'story'->>'id'=$1 ORDER BY created_at DESC,id DESC LIMIT 1`, str(story["id"])).Scan(&classification)
			if e != nil && !errors.Is(e, pgx.ErrNoRows) {
				return nil, e
			}
		}
	}
	return projectSubmission(user, job, story, article, classification, draftStatus), nil
}

func (s *Server) bankSubmissions(w http.ResponseWriter, r *http.Request) error {
	u, e := s.require(r, true)
	if e != nil {
		return e
	}
	if !editorialIntake(u) {
		return errStatus(403, "Editorial submission denied")
	}
	ctx := r.Context()
	read, e := s.Store.Pool.BeginTx(ctx, pgx.TxOptions{AccessMode: pgx.ReadOnly, IsoLevel: pgx.RepeatableRead})
	if e != nil {
		return e
	}
	defer read.Rollback(ctx)
	tx := &Tx{read}
	jobs, e := submissionJobs(ctx, tx, str(u["id"]), 20, "")
	if e != nil {
		return e
	}
	items := []Doc{}
	for _, job := range jobs {
		receipt, err := buildSubmission(ctx, tx, u, job)
		if err != nil {
			return err
		}
		items = append(items, receipt)
	}
	if e = read.Commit(ctx); e != nil {
		return e
	}
	respond(w, 200, Doc{"items": items, "total": len(items)})
	return nil
}

func (s *Server) retryBankSubmission(w http.ResponseWriter, r *http.Request) error {
	u, e := s.require(r, true)
	if e != nil {
		return e
	}
	if !editorialIntake(u) {
		return errStatus(403, "Editorial submission denied")
	}
	if r.ContentLength != 0 {
		if _, e = decode(r); e != nil {
			return e
		}
	}
	ctx := r.Context()
	var receipt Doc
	e = s.Store.Write(ctx, func(tx *Tx) error {
		jobs, err := submissionJobs(ctx, tx, str(u["id"]), 1, " AND id=$2", r.PathValue("id"))
		if err != nil {
			return err
		}
		if len(jobs) == 0 {
			return errStatus(404, "Submission not found")
		}
		job := jobs[0]
		if !stoppedCollection(job) {
			return errStatus(409, "Only stopped collections can be retried")
		}
		source := submissionSource(job)
		existing, err := activeManualSubmission(ctx, tx, str(u["id"]), str(source["url"]), str(source["locale"]), array(source["topics"]))
		if err != nil {
			return err
		}
		if existing != nil {
			return errStatus(409, "This link is already being collected")
		}
		// Match existing retry behavior without resetting any saved checkpoints.
		resetStoppedJob(job)
		if err = tx.Put(ctx, "job", job); err != nil {
			return err
		}
		if err = tx.Audit(ctx, u, "bank.collect.retry", str(job["id"]), nil); err != nil {
			return err
		}
		receipt = submissionBase(job)
		return nil
	})
	if e != nil {
		return e
	}
	respond(w, 200, receipt)
	return nil
}

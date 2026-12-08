package news

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strings"
)

const articleTranslationJob = "translate"
const articleTranslationPhase = "translation"

func articleTranslationFields(article Doc, source string) Doc {
	fields := Doc{}
	for _, field := range []string{"title", "lead", "body", "summary", "actions"} {
		text := object(article[field])
		original := str(text[source])
		if strings.TrimSpace(original) == "" {
			continue
		}
		targets := []string{}
		for _, language := range []string{"ru", "kk", "en"} {
			if language != source && strings.TrimSpace(str(text[language])) == "" {
				targets = append(targets, language)
			}
		}
		if len(targets) > 0 {
			fields[field] = Doc{"text": original, "targets": targets}
		}
	}
	return fields
}

func validateArticleTranslation(payload, result Doc) error {
	fields := object(payload["fields"])
	if len(fields) == 0 || len(fields) != len(result) {
		return errStatus(400, "AI translation must contain exactly the requested fields")
	}
	for field, input := range fields {
		targets := array(object(input)["targets"])
		translated := object(result[field])
		if len(targets) == 0 || len(targets) != len(translated) {
			return errStatus(400, "AI translation must contain exactly the requested languages")
		}
		for _, target := range targets {
			text := str(translated[str(target)])
			if strings.TrimSpace(text) == "" || len(text) > 200000 {
				return errStatus(400, "AI translation is incomplete or exceeds the article text limit")
			}
			if field == "body" && !slices.Equal(inlineArticlePhotoLayout(str(object(input)["text"])), inlineArticlePhotoLayout(text)) {
				return errStatus(400, "AI translation changed inline photos")
			}
		}
	}
	return nil
}

func (s *Server) translateArticle(w http.ResponseWriter, r *http.Request) error {
	u, err := s.require(r, true)
	if err != nil {
		return err
	}
	request, err := decode(r)
	if err != nil {
		return err
	}
	source := str(request["sourceLocale"])
	if !has([]string{"ru", "kk", "en"}, source) {
		return errStatus(400, "Choose a supported source language")
	}
	ctx := r.Context()
	var article Doc
	err = s.Store.Write(ctx, func(t *Tx) error {
		article, err = t.Get(ctx, "article", r.PathValue("id"))
		if err != nil {
			return err
		}
		if !canEdit(u, article) {
			return errStatus(403, "Article edit denied")
		}
		if number(request["expectedRevision"]) != float64(integer(article["revision"])) {
			return errStatus(409, "Article changed; reload before translating")
		}
		if !articleAutosaveAllowed(article) {
			return errStatus(409, "Translation requires an editable draft")
		}
		fields := articleTranslationFields(article, source)
		if len(fields) == 0 {
			return errStatus(400, "No missing translations for the selected source language")
		}
		if activeID := str(article["activeAIJobId"]); activeID != "" {
			job, err := t.Get(ctx, "job", activeID)
			if err != nil {
				return err
			}
			if str(job["kind"]) == articleTranslationJob {
				payload := object(job["payload"])
				same := str(payload["sourceLocale"]) == source && integer(payload["expectedRevision"]) == integer(article["revision"]) && hashJSON(payload["fields"]) == hashJSON(fields)
				if has([]string{"queued", "running"}, str(job["status"])) {
					if same {
						return nil
					}
					return errStatus(409, "Article translation is already in progress")
				}
				if has([]string{"failed", "cancelled", "not_configured"}, str(job["status"])) {
					unresolved, err := aiUnresolved(t, ctx, activeID)
					if err != nil {
						return err
					}
					if unresolved != "" || boolean(job["requiresAIReconciliation"]) {
						return errStatus(409, "Paid AI handoff requires reconciliation before retry")
					}
					if same {
						resetStoppedJob(job)
						return t.Put(ctx, "job", job)
					}
				}
			}
		}
		if err := t.validateArticleAutosave(ctx, article); err != nil {
			return err
		}
		job := newJob(articleTranslationJob, Doc{
			"article": Doc{"id": article["id"]}, "expectedRevision": article["revision"],
			"sourceLocale": source, "fields": fields,
		})
		if err := enqueuePipelineJob(t, ctx, job); err != nil {
			return err
		}
		article["activeAIJobId"] = job["id"]
		return t.Audit(ctx, u, "article.translate", str(article["id"]), Doc{"revision": article["revision"], "sourceLocale": source, "jobId": job["id"]})
	})
	if err != nil {
		return err
	}
	respond(w, 200, s.visibleArticle(article))
	return nil
}

func currentTranslationArticle(t *Tx, ctx context.Context, job Doc) (Doc, error) {
	payload := object(job["payload"])
	article, err := t.Get(ctx, "article", str(object(payload["article"])["id"]))
	if err != nil {
		return nil, err
	}
	if integer(payload["expectedRevision"]) != integer(article["revision"]) || str(article["activeAIJobId"]) != str(job["id"]) || !articleAutosaveAllowed(article) {
		return nil, errStatus(409, "Article changed during AI translation; result was not applied")
	}
	return article, nil
}

func (s *Server) applyArticleTranslation(t *Tx, ctx context.Context, job, result Doc) error {
	article, err := currentTranslationArticle(t, ctx, job)
	if err != nil {
		return err
	}
	payload := object(job["payload"])
	if err := validateArticleTranslation(payload, result); err != nil {
		return err
	}
	phase := object(object(job["checkpoints"])[articleTranslationPhase])
	if str(phase["status"]) != "succeeded" || hashJSON(phase["output"]) != hashJSON(result) {
		return errStatus(409, "Translation must match its completed AI checkpoint")
	}
	if hashJSON(articleTranslationFields(article, str(payload["sourceLocale"]))) != hashJSON(payload["fields"]) {
		return errStatus(409, "Article text changed during AI translation")
	}
	generated := object(article["generatedTranslations"])
	source := str(payload["sourceLocale"])
	for field, value := range result {
		text := object(article[field])
		provenance := object(generated[field])
		for language, translated := range object(value) {
			text[language] = translated
			provenance[language] = Doc{"sourceLocale": source, "sourceHash": hash(str(text[source])), "translationHash": hash(str(translated))}
		}
		article[field] = text
		generated[field] = provenance
	}
	article["generatedTranslations"] = generated
	reviseArticleDraft(article, true)
	if err := validateArticle(s.visibleArticle(article)); err != nil {
		return err
	}
	if err := validateInlinePhotoAssets(t, ctx, article); err != nil {
		return err
	}
	return t.saveRevision(ctx, article, Doc{"id": "hermes"}, "Translated with Hermes")
}

// Keep editorially edited translations. A generated value is eligible for
// translation again only when its source changed and the editor left that
// generated value untouched.
func invalidateGeneratedTranslations(article Doc) {
	generated := object(article["generatedTranslations"])
	for field, value := range generated {
		text := object(article[field])
		provenance := object(value)
		for language, raw := range provenance {
			record := object(raw)
			if hash(str(text[language])) != str(record["translationHash"]) {
				delete(provenance, language)
				continue
			}
			if hash(str(text[str(record["sourceLocale"])])) != str(record["sourceHash"]) {
				text[language] = ""
				delete(provenance, language)
			}
		}
		if len(provenance) == 0 {
			delete(generated, field)
		}
	}
	if len(generated) == 0 {
		delete(article, "generatedTranslations")
	}
}

// A queued translation can become obsolete if an editor takes over or changes
// the workflow before the worker claims it. Don't send stale text for payment.
func cancelObsoleteTranslation(t *Tx, ctx context.Context, job Doc) (bool, error) {
	_, err := currentTranslationArticle(t, ctx, job)
	if err == nil {
		return false, nil
	}
	var failure *apiError
	if !errors.As(err, &failure) || (failure.status != 404 && failure.status != 409) {
		return false, err
	}
	job["status"] = "cancelled"
	job["error"] = "Article changed before translation"
	job["finishedAt"] = now()
	job["updatedAt"] = now()
	return true, t.Put(ctx, "job", job)
}

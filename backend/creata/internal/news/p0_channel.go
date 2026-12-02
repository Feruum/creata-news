package news

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"
)

const p0MaxMessageUnits = 3800
const p0MaxDeliveryAttempts = 5

func messageUnits(text string) int { return len(utf16.Encode([]rune(text))) }
func channelEditor(u Doc) bool     { return has(u["roles"], "chief_editor") || has(u["roles"], "admin") }
func validChannelID(id string) bool {
	return strings.HasPrefix(id, "-100") && validTelegramID(strings.TrimPrefix(id, "-100"))
}
func receiptID(v any) string {
	var raw string
	switch n := v.(type) {
	case string:
		raw = n
	case float64:
		if n != float64(int64(n)) {
			return ""
		}
		raw = strconv.FormatInt(int64(n), 10)
	case int:
		raw = strconv.Itoa(n)
	case int64:
		raw = strconv.FormatInt(n, 10)
	default:
		return ""
	}
	n, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || n <= 0 || strconv.FormatInt(n, 10) != raw {
		return ""
	}
	return raw
}
func channelConflict(err error) bool { e, ok := err.(*apiError); return ok && e.status == 409 }
func p0Stale(reason string) error    { return errStatus(409, reason) }

func (s *Server) validateChannelDigest(t *Tx, ctx context.Context, d Doc) error {
	if str(d["kind"]) != "channel" || str(d["locale"]) != "ru" || str(d["userId"]) != "channel" || integer(d["editionRevision"]) < 1 || str(d["id"]) != "morning-"+str(d["morningDate"]) {
		return p0Stale("A canonical RU morning edition is required")
	}
	start, end := parseTime(d["windowStart"]), parseTime(d["windowEndExclusive"])
	zone, err := time.LoadLocation(str(d["editorTimezone"]))
	if err != nil || str(d["editorTimezone"]) == "" || start.IsZero() || end.IsZero() || !start.Before(end) || !start.Equal(end.In(zone).AddDate(0, 0, -1)) || end.In(zone).Format(time.DateOnly) != str(d["morningDate"]) {
		return p0Stale("Edition window is invalid")
	}
	if boolean(d["recallRequired"]) || len(array(d["opportunities"])) != 0 || len(object(d["outsideInterest"])) != 0 {
		return p0Stale("Edition contains recalled or unsupported content")
	}
	articles := array(d["articles"])
	if len(articles) == 0 || len(articles) > 5 {
		return p0Stale("Edition must contain one to five articles")
	}
	seen := map[string]bool{}
	for _, raw := range articles {
		a := object(raw)
		aid := str(a["id"])
		rev := integer(a["revision"])
		if aid == "" || rev <= 0 || seen[aid] {
			return p0Stale("Edition article reference is invalid")
		}
		seen[aid] = true
		current, err := t.Get(ctx, "publication", aid)
		if missingPublication(err) {
			return p0Stale("Edition contains a withdrawn article")
		}
		if err != nil {
			return err
		}
		published := parseTime(current["publishedAt"])
		if integer(current["revision"]) != rev || !readablePublicationLocale(current, "ru") || !isCentralAsianRegion(current["region"]) || published.Before(start) || !published.Before(end) || str(current["slug"]) != str(a["slug"]) || str(object(current["title"])["ru"]) != str(object(a["title"])["ru"]) || str(current["format"]) != str(a["format"]) {
			return p0Stale("Edition article revision is no longer current")
		}
	}
	if str(d["text"]) != s.digestText(d) || messageUnits(str(d["text"])) > p0MaxMessageUnits {
		return p0Stale("Edition text changed or exceeds one message")
	}
	return nil
}
func validateChannelActor(t *Tx, ctx context.Context, id string) error {
	if id == "" {
		return p0Stale("Edition lacks editorial authority")
	}
	u, err := t.Get(ctx, "user", id)
	if missingPublication(err) {
		return p0Stale("Edition authority no longer exists")
	}
	if err != nil {
		return err
	}
	if !channelEditor(u) {
		return p0Stale("Edition authority no longer has release permission")
	}
	return nil
}
func sameJSON(a, b any) bool {
	x, e := json.Marshal(a)
	y, f := json.Marshal(b)
	return e == nil && f == nil && string(x) == string(y)
}
func (s *Server) deliveryLinks(d Doc) []any {
	links := []any{}
	lang := locale(str(d["locale"]))
	for _, raw := range array(d["articles"]) {
		a := object(raw)
		links = append(links, Doc{"label": localize(a["title"], lang), "url": s.articleLink(a, lang)})
	}
	return links
}
func (s *Server) validateP0Delivery(t *Tx, ctx context.Context, v Doc) (Doc, error) {
	d, err := t.Get(ctx, "digest", str(v["digestId"]))
	if missingPublication(err) {
		return nil, p0Stale("Edition was removed")
	}
	if err != nil {
		return nil, err
	}
	if !validChannelID(s.Config.ChannelID) || str(v["chatId"]) != s.Config.ChannelID || str(v["userId"]) != "channel" || !boolean(v["authorizeRequired"]) || integer(v["editionRevision"]) < 1 || integer(v["editionRevision"]) != integer(d["editionRevision"]) || str(d["status"]) != "queued" || str(v["text"]) != str(d["text"]) {
		return d, p0Stale("Delivery no longer matches the approved channel edition")
	}
	if !sameJSON(v["articleRefs"], deliveryArticleRefs(d)) || !sameJSON(v["links"], s.deliveryLinks(d)) {
		return d, p0Stale("Delivery snapshot differs from the approved edition")
	}
	if err = s.validateChannelDigest(t, ctx, d); err != nil {
		return d, err
	}
	if err = validateChannelActor(t, ctx, str(d["approvedBy"])); err != nil {
		return d, err
	}
	if err = validateChannelActor(t, ctx, str(d["sentBy"])); err != nil {
		return d, err
	}
	return d, nil
}
func cancelStaleQueuedEdition(t *Tx, ctx context.Context, d Doc, reason string) error {
	deliveries, err := t.List(ctx, "delivery")
	if err != nil {
		return err
	}
	for _, v := range deliveries {
		if str(v["digestId"]) != str(d["id"]) || integer(v["editionRevision"]) != integer(d["editionRevision"]) {
			continue
		}
		switch str(v["status"]) {
		case "sending":
			if str(v["handoffAuthorizedAt"]) != "" {
				return nil
			}
			return cancelP0Delivery(t, ctx, v, d, reason)
		case "queued":
			return cancelP0Delivery(t, ctx, v, d, reason)
		case "sent", "unknown":
			return nil
		}
	}
	return cancelP0Digest(t, ctx, d, reason)
}
func cancelP0Digest(t *Tx, ctx context.Context, d Doc, reason string) error {
	if d == nil {
		return nil
	}
	d["status"] = "cancelled"
	d["cancelledAt"] = now()
	d["cancelReason"] = reason
	delete(d, "approvedBy")
	delete(d, "sentBy")
	return t.Put(ctx, "digest", d)
}
func cancelP0Delivery(t *Tx, ctx context.Context, v, d Doc, reason string) error {
	v["status"] = "cancelled"
	v["cancelledAt"] = now()
	v["cancelReason"] = reason
	delete(v, "leaseToken")
	delete(v, "leaseUntil")
	if err := t.Put(ctx, "delivery", v); err != nil {
		return err
	}
	if d != nil && integer(d["editionRevision"]) == integer(v["editionRevision"]) && has([]string{"draft", "approved", "queued"}, str(d["status"])) {
		if err := cancelP0Digest(t, ctx, d, reason); err != nil {
			return err
		}
	}
	return t.Audit(ctx, Doc{"id": "system"}, "delivery.cancel", str(v["id"]), Doc{"reason": reason})
}
func setP0DeliveryState(t *Tx, ctx context.Context, v Doc, status string) error {
	v["status"] = status
	d, err := t.Get(ctx, "digest", str(v["digestId"]))
	if err != nil && !missingPublication(err) {
		return err
	}
	if d != nil && integer(d["editionRevision"]) == integer(v["editionRevision"]) {
		d["status"] = status
		if err = t.Put(ctx, "digest", d); err != nil {
			return err
		}
	}
	return t.Put(ctx, "delivery", v)
}
func p0DeliveryKey(d Doc, chat string) string {
	return recallKey("telegram-edition", str(d["id"]), fmt.Sprint(integer(d["editionRevision"])), chat)
}
func deliveryArticleRefs(d Doc) []any {
	refs := []any{}
	for _, raw := range array(d["articles"]) {
		a := object(raw)
		refs = append(refs, Doc{"id": a["id"], "revision": a["revision"]})
	}
	return refs
}

func (s *Server) recomposeP0Digest(t *Tx, ctx context.Context, d, input, actor Doc) (Doc, error) {
	rev := integer(d["editionRevision"])
	if rev < 1 || number(input["expectedEditionRevision"]) != float64(rev) {
		return nil, p0Stale("Edition changed; reload before recomposing")
	}
	if !has([]string{"draft", "approved", "cancelled"}, str(d["status"])) {
		return nil, p0Stale("Edition has a dispatched or unresolved delivery")
	}
	start, end := parseTime(d["windowStart"]), parseTime(d["windowEndExclusive"])
	zone, err := time.LoadLocation(str(d["editorTimezone"]))
	if err != nil || start.IsZero() || end.IsZero() || !start.Equal(end.In(zone).AddDate(0, 0, -1)) || str(d["id"]) != "morning-"+str(d["morningDate"]) {
		return nil, p0Stale("Edition has no valid frozen window")
	}
	list, err := t.List(ctx, "delivery")
	if err != nil {
		return nil, err
	}
	for _, v := range list {
		if str(v["digestId"]) != str(d["id"]) || integer(v["editionRevision"]) != rev {
			continue
		}
		if has([]string{"sent", "unknown", "sending", "uncertain", "accepted"}, str(v["status"])) {
			return nil, p0Stale("Resolve the existing delivery before recomposing")
		}
		if str(v["status"]) == "queued" {
			if err = cancelP0Delivery(t, ctx, v, nil, "Edition recomposed"); err != nil {
				return nil, err
			}
		}
	}
	out, err := s.compose(t, ctx, Doc{"id": "channel", "locale": "ru"}, "channel", digestSelection{now: time.Now(), morningCutoff: end.In(zone), windowStart: start})
	if err != nil {
		return nil, err
	}
	old := clone(d)
	old["digestId"] = d["id"]
	old["id"] = str(d["id"]) + ":" + fmt.Sprint(rev)
	old["archivedAt"] = now()
	if err = t.Put(ctx, "digest_version", old); err != nil {
		return nil, err
	}
	out["id"] = d["id"]
	out["editionRevision"] = rev + 1
	out["morningDate"] = d["morningDate"]
	out["windowStart"] = d["windowStart"]
	out["windowEndExclusive"] = d["windowEndExclusive"]
	out["editorTimezone"] = d["editorTimezone"]
	if err = t.Put(ctx, "digest", out); err != nil {
		return nil, err
	}
	return out, t.Audit(ctx, actor, "digest.recompose", str(out["id"]), Doc{"editionRevision": rev + 1})
}

func (s *Server) authorizeDelivery(w http.ResponseWriter, r *http.Request) error {
	if err := s.service(r, "bot"); err != nil {
		return err
	}
	if !s.Config.p0Release() || s.Config.p0DeliveryDisabled() {
		return errStatus(503, "P0 delivery authorization unavailable")
	}
	input, err := decode(r)
	if err != nil {
		return err
	}
	var rejected error
	err = s.Store.Write(r.Context(), func(t *Tx) error {
		v, err := t.Get(r.Context(), "delivery", r.PathValue("id"))
		if err != nil {
			return err
		}
		if str(input["leaseToken"]) == "" || str(input["leaseToken"]) != str(v["leaseToken"]) || str(v["status"]) != "sending" || !parseTime(v["leaseUntil"]).After(time.Now()) {
			return p0Stale("Delivery lease is not active")
		}
		if str(v["handoffAuthorizedAt"]) != "" {
			return p0Stale("Delivery handoff already authorized")
		}
		d, err := s.validateP0Delivery(t, r.Context(), v)
		if err != nil {
			if !channelConflict(err) {
				return err
			}
			rejected = err
			return cancelP0Delivery(t, r.Context(), v, d, err.Error())
		}
		v["handoffAuthorizedAt"] = now()
		return t.Put(r.Context(), "delivery", v)
	})
	if err != nil {
		return err
	}
	if rejected != nil {
		return rejected
	}
	respond(w, 200, Doc{"ok": true})
	return nil
}

// Retry only when the provider has definitely not accepted the message.
func retryP0Delivery(t *Tx, ctx context.Context, v Doc, seconds int) error {
	if integer(v["attempts"]) >= p0MaxDeliveryAttempts {
		return setP0DeliveryState(t, ctx, v, "failed")
	}
	if seconds < 30 {
		seconds = 30
	}
	if seconds > 86400 {
		return setP0DeliveryState(t, ctx, v, "failed")
	}
	v["retryAt"] = time.Now().Add(time.Duration(seconds) * time.Second).UTC().Format(time.RFC3339Nano)
	delete(v, "leaseToken")
	delete(v, "leaseUntil")
	delete(v, "handoffAuthorizedAt")
	return setP0DeliveryState(t, ctx, v, "queued")
}
func (s *Server) finishP0Delivery(t *Tx, ctx context.Context, v, input Doc, action string) error {
	authorized := str(v["handoffAuthorizedAt"]) != ""
	if action == "complete" {
		if !authorized {
			return p0Stale("Delivery handoff is not authorized")
		}
		if str(v["status"]) == "sent" {
			if receiptID(input["messageId"]) != "" && receiptID(input["messageId"]) == receiptID(v["messageId"]) {
				return nil
			}
			return p0Stale("Delivery receipt conflicts with the saved receipt")
		}
		if !has([]string{"sending", "unknown"}, str(v["status"])) {
			return p0Stale("Delivery is not awaiting receipt")
		}
		message := receiptID(input["messageId"])
		if message == "" {
			return errStatus(400, "Positive Telegram messageId required")
		}
		delete(v, "error")
		return s.markSent(t, ctx, v, message)
	}
	if action != "fail" {
		return errStatus(400, "Unknown delivery action")
	}
	if str(v["status"]) != "sending" {
		return p0Stale("Delivery is not sending")
	}
	v["error"] = str(input["error"])
	if !authorized {
		return retryP0Delivery(t, ctx, v, integer(input["retryAfterSeconds"]))
	}
	if boolean(input["unknown"]) {
		return setP0DeliveryState(t, ctx, v, "unknown")
	}
	switch str(input["failureKind"]) {
	case "rate_limited":
		if integer(input["retryAfterSeconds"]) <= 0 {
			return setP0DeliveryState(t, ctx, v, "unknown")
		}
		// A recalled/stale edition must not be requeued, even if a response proves
		// the provider did not send it.
		d, err := s.validateP0Delivery(t, ctx, v)
		if channelConflict(err) {
			return cancelP0Delivery(t, ctx, v, d, err.Error())
		}
		if err != nil {
			return err
		}
		return retryP0Delivery(t, ctx, v, integer(input["retryAfterSeconds"]))
	case "definitive_rejection":
		return setP0DeliveryState(t, ctx, v, "failed")
	default:
		return setP0DeliveryState(t, ctx, v, "unknown")
	}
}

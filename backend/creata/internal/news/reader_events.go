package news

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/jackc/pgx/v5"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type readerEvent struct {
	EventID, Kind, TargetID, TargetKind, TargetVersion, UserID, ActorScope, Locale, Context, Series string
}

// recordReaderEvent is called inside the same write transaction as the validated action.
// Its identifier is actor-scoped; replay with a different payload is a conflict.
func recordReaderEvent(ctx context.Context, t *Tx, event readerEvent) error {
	identity, _ := json.Marshal([]string{"reader-event-v2", event.ActorScope, event.UserID, event.Kind, event.EventID})
	payload, _ := json.Marshal([]string{event.TargetID, event.TargetKind, event.TargetVersion, event.Locale, event.Context})
	key, fingerprint := hash(string(identity)), hash(string(payload))
	result, err := t.Exec(ctx, `INSERT INTO creata_events(id,kind,target_id,user_id,created_at,schema_version,target_kind,target_version,actor_scope,locale,context,payload_hash,measurement_series)
 VALUES($1,$2,$3,NULLIF($4,''),clock_timestamp(),2,$5,$6,$7,$8,$9,$10,NULLIF($11,'')) ON CONFLICT (id) DO NOTHING`, key, event.Kind, event.TargetID, event.UserID, event.TargetKind, event.TargetVersion, event.ActorScope, event.Locale, event.Context, fingerprint, event.Series)
	if err != nil {
		return err
	}
	if result.RowsAffected() == 1 {
		return nil
	}
	var existing string
	if err = t.QueryRow(ctx, "SELECT COALESCE(payload_hash,'') FROM creata_events WHERE id=$1", key).Scan(&existing); err != nil {
		return err
	}
	if existing != fingerprint {
		return errStatus(409, "Analytics event identifier was used for another action")
	}
	return nil
}

func readablePublicationLocale(a Doc, lang string) bool {
	if str(a["status"]) != "published" || strings.TrimSpace(str(object(a["title"])[lang])) == "" {
		return false
	}
	if str(a["format"]) == "graphic" {
		return (strings.TrimSpace(str(object(a["body"])[lang])) != "" || strings.TrimSpace(str(object(a["lead"])[lang])) != "") && strings.TrimSpace(str(object(object(a["graphic"])["methodology"])[lang])) != ""
	}
	return strings.TrimSpace(str(object(a["body"])[lang])) != ""
}

func excludedReaderRequest(r *http.Request, u Doc) bool {
	if u != nil && (staff(u) || strings.HasPrefix(str(u["id"]), "dev-")) {
		return true
	}
	if r.Header.Get("Authorization") != "" {
		return true
	}
	purpose := strings.ToLower(r.Header.Get("Purpose") + " " + r.Header.Get("Sec-Purpose"))
	if strings.Contains(purpose, "prefetch") {
		return true
	}
	ua := strings.ToLower(r.UserAgent())
	for _, marker := range []string{"bot", "crawler", "spider", "headlesschrome"} {
		if strings.Contains(ua, marker) {
			return true
		}
	}
	return false
}

func (s *Server) readerViewEvent(w http.ResponseWriter, r *http.Request, d Doc) error {
	event := readerEvent{EventID: str(d["eventId"]), Kind: str(d["type"]), TargetID: str(d["targetId"]), TargetKind: str(d["targetKind"]), TargetVersion: str(d["targetVersion"]), Locale: str(d["locale"]), Context: str(d["context"])}
	if event.Kind != "view" || event.TargetID == "" || len(event.EventID) == 0 || len(event.EventID) > 80 || !has([]string{"article", "graphic"}, event.TargetKind) || event.TargetVersion == "" || !has([]string{"ru", "kk", "en"}, event.Locale) || event.Context != "public_detail" {
		return errStatus(400, "Invalid reader view event")
	}
	user, err := s.user(r)
	if err != nil {
		return err
	}
	if excludedReaderRequest(r, user) {
		respond(w, 200, Doc{"ok": true})
		return nil
	}
	event.ActorScope = "anonymous"
	if user != nil && has(user["roles"], "reader") {
		event.ActorScope = "reader"
		event.UserID = str(user["id"])
	}
	if user != nil && event.UserID == "" {
		respond(w, 200, Doc{"ok": true})
		return nil
	}
	err = s.Store.Write(r.Context(), func(t *Tx) error {
		publication, err := t.Get(r.Context(), "publication", event.TargetID)
		if err != nil {
			return err
		}
		if !readablePublicationLocale(publication, event.Locale) {
			return errStatus(404, "Public translation not found")
		}
		kind := "article"
		if str(publication["format"]) == "graphic" {
			kind = "graphic"
		}
		if kind != event.TargetKind || strconv.Itoa(integer(publication["revision"])) != event.TargetVersion {
			return errStatus(409, "Publication changed; reload")
		}
		if err := s.attachReaderSeries(r.Context(), t, &event); err != nil {
			return err
		}
		return recordReaderEvent(r.Context(), t, event)
	})
	if err != nil {
		return err
	}
	respond(w, 200, Doc{"ok": true})
	return nil
}

const readerMetricsTimezone = "Asia/Almaty"

func localWeekStart(at time.Time, loc *time.Location) time.Time {
	at = at.In(loc)
	midnight := time.Date(at.Year(), at.Month(), at.Day(), 0, 0, 0, 0, loc)
	return midnight.AddDate(0, 0, -((int(midnight.Weekday()) + 6) % 7))
}

// Only operator-recorded complete coverage can produce measured values.
// Old and guest identity series are never inferred from raw views.
func (s *Server) readerMetricsV2(ctx context.Context, at time.Time, seriesID string) (Doc, error) {
	loc, err := time.LoadLocation(readerMetricsTimezone)
	if err != nil {
		return nil, err
	}
	result := Doc{"schemaVersion": 2, "timezone": readerMetricsTimezone, "series": nil, "weeks": []Doc{}, "guest": Doc{"wrrBrowser": nil, "wrrStatus": "not_measured"}}
	if seriesID == "" {
		return result, nil
	}
	var scope, typ string
	var method int
	var since, actionSince, ended *time.Time
	err = s.Store.Pool.QueryRow(ctx, `SELECT series_type,reader_since,action_since,scope_label,method_version,ended_at FROM creata_metric_series WHERE id=$1`, seriesID).Scan(&typ, &since, &actionSince, &scope, &method, &ended)
	if errors.Is(err, pgx.ErrNoRows) {
		return result, nil
	}
	if err != nil {
		return nil, err
	}
	if method != 2 {
		return result, nil
	}
	result["series"] = seriesID
	result["seriesType"] = typ
	result["scopeLabel"] = scope
	if ended != nil && ended.Before(at) {
		at = *ended
	}
	end := localWeekStart(at, loc)
	weeks := []Doc{}
	for n := 4; n > 0; n-- {
		first := end.AddDate(0, 0, -7*n)
		last := first.AddDate(0, 0, 7)
		weekStart := first.Format(time.DateOnly)
		w := Doc{"weekStart": weekStart, "weekEndExclusive": last.Format(time.DateOnly), "readerStatus": "not_measured", "actionStatus": "not_measured", "anonymousViewsStatus": "not_measured", "anonymousOutboundsStatus": "not_measured", "uniqueReaders": nil, "wrrAuth": nil, "wrrRate": nil, "wauAction": nil, "pairs": nil, "actionsByKindAndLocale": nil, "anonymousViews": nil, "anonymousOutbounds": nil}
		var viewsObserved, actionsObserved bool
		err = s.Store.Pool.QueryRow(ctx, `SELECT reader_observed,action_observed FROM creata_metric_coverage WHERE series=$1 AND week_start=$2::date AND scope_label=$3 AND method_version=$4`, seriesID, weekStart, scope, method).Scan(&viewsObserved, &actionsObserved)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return nil, err
		}
		if since != nil && !first.Before(*since) && viewsObserved {
			var unique, returning, anon int
			err = s.Store.Pool.QueryRow(ctx, `SELECT count(*),count(*) FILTER (WHERE days>=2) FROM (SELECT user_id,count(DISTINCT (created_at AT TIME ZONE $4)::date) days FROM creata_events WHERE schema_version=2 AND measurement_series=$1 AND created_at>=$2 AND created_at<$3 AND kind='view' AND actor_scope='reader' AND user_id IS NOT NULL GROUP BY user_id) q`, seriesID, first, last, readerMetricsTimezone).Scan(&unique, &returning)
			if err != nil {
				return nil, err
			}
			if err = s.Store.Pool.QueryRow(ctx, `SELECT count(*) FROM creata_events WHERE schema_version=2 AND measurement_series=$1 AND created_at>=$2 AND created_at<$3 AND kind='view' AND actor_scope='anonymous'`, seriesID, first, last).Scan(&anon); err != nil {
				return nil, err
			}
			w["readerStatus"] = "measured"
			w["anonymousViewsStatus"] = "measured"
			w["uniqueReaders"] = unique
			w["wrrAuth"] = returning
			w["anonymousViews"] = anon
			if unique > 0 {
				w["wrrRate"] = float64(returning) / float64(unique)
			}
		}
		if actionSince != nil && !first.Before(*actionSince) && actionsObserved {
			var readers, pairs, anonymous int
			err = s.Store.Pool.QueryRow(ctx, `SELECT count(DISTINCT user_id),count(DISTINCT (user_id,target_id)) FROM creata_events WHERE schema_version=2 AND measurement_series=$1 AND created_at>=$2 AND created_at<$3 AND kind IN ('opportunity_save','opportunity_click') AND actor_scope='reader' AND user_id IS NOT NULL`, seriesID, first, last).Scan(&readers, &pairs)
			if err != nil {
				return nil, err
			}
			if err = s.Store.Pool.QueryRow(ctx, `SELECT count(*) FROM creata_events WHERE schema_version=2 AND measurement_series=$1 AND created_at>=$2 AND created_at<$3 AND kind='opportunity_click' AND actor_scope='anonymous'`, seriesID, first, last).Scan(&anonymous); err != nil {
				return nil, err
			}
			rows, err := s.Store.Pool.Query(ctx, `SELECT kind,locale,count(*) FROM creata_events WHERE schema_version=2 AND measurement_series=$1 AND created_at>=$2 AND created_at<$3 AND kind IN ('opportunity_save','opportunity_click') AND actor_scope='reader' AND user_id IS NOT NULL GROUP BY kind,locale ORDER BY kind,locale`, seriesID, first, last)
			if err != nil {
				return nil, err
			}
			counts := []Doc{}
			for rows.Next() {
				var kind, lang string
				var count int
				if err = rows.Scan(&kind, &lang, &count); err != nil {
					rows.Close()
					return nil, err
				}
				counts = append(counts, Doc{"kind": kind, "locale": lang, "count": count})
			}
			err = rows.Err()
			rows.Close()
			if err != nil {
				return nil, err
			}
			w["actionStatus"] = "measured"
			w["anonymousOutboundsStatus"] = "measured"
			w["wauAction"] = readers
			w["pairs"] = pairs
			w["anonymousOutbounds"] = anonymous
			w["actionsByKindAndLocale"] = counts
		}
		weeks = append(weeks, w)
	}
	result["weeks"] = weeks
	return result, nil
}

func (s *Server) attachReaderSeries(ctx context.Context, t *Tx, event *readerEvent) error {
	if requested := s.Config.ReaderMetricsSeries; requested != "" {
		var active bool
		if err := t.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM creata_metric_series WHERE id=$1 AND method_version=2 AND ended_at IS NULL)", requested).Scan(&active); err != nil {
			return err
		}
		if active {
			event.Series = requested
		}
	}
	return nil
}

func opportunityReaderEvent(d Doc, kind, targetID string) (readerEvent, error) {
	e := readerEvent{EventID: str(d["eventId"]), Kind: kind, TargetID: targetID, TargetKind: "opportunity", TargetVersion: str(d["verificationId"]), Locale: str(d["locale"]), Context: str(d["context"])}
	if len(e.EventID) == 0 || len(e.EventID) > 80 || e.TargetVersion == "" || len(e.TargetVersion) > 80 || !has([]string{"ru", "kk", "en"}, e.Locale) || !has([]string{"catalog", "related", "saved"}, e.Context) {
		return e, errStatus(400, "Invalid confirmed opportunity action")
	}
	return e, nil
}
func (s *Server) confirmedOpportunitySave(r *http.Request, user Doc, input Doc, saveKey string) error {
	event, err := opportunityReaderEvent(input, "opportunity_save", r.PathValue("id"))
	if err != nil {
		return err
	}
	event.UserID = str(user["id"])
	event.ActorScope = "reader"
	identity, _ := json.Marshal([]string{"save-command-v2", event.UserID, event.EventID})
	key := hash(string(identity))
	payload, _ := json.Marshal([]string{event.TargetID, event.TargetVersion, event.Locale, event.Context})
	fingerprint := hash(string(payload))
	return s.Store.Write(r.Context(), func(t *Tx) error {
		var existing string
		err := t.QueryRow(r.Context(), "SELECT payload_hash FROM creata_save_commands WHERE id=$1", key).Scan(&existing)
		if err == nil {
			if existing != fingerprint {
				return errStatus(409, "Save command identifier was reused")
			}
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		o, err := t.Get(r.Context(), "opportunity", event.TargetID)
		if err != nil {
			return err
		}
		if !activeOpportunity(o, time.Now()) || event.TargetVersion != str(object(o["verification"])["id"]) {
			return errStatus(409, "Opportunity verification changed; reload")
		}
		var exists bool
		if err = t.QueryRow(r.Context(), "SELECT EXISTS(SELECT 1 FROM creata_records WHERE kind='save' AND id=$1)", saveKey).Scan(&exists); err != nil {
			return err
		}
		if !exists {
			if err = t.Put(r.Context(), "save", Doc{"id": saveKey, "userId": event.UserID, "kind": "opportunity", "targetId": event.TargetID, "createdAt": now()}); err != nil {
				return err
			}
			if !excludedReaderRequest(r, user) && has(user["roles"], "reader") {
				if err = s.attachReaderSeries(r.Context(), t, &event); err != nil {
					return err
				}
				if err = recordReaderEvent(r.Context(), t, event); err != nil {
					return err
				}
			}
		}
		_, err = t.Exec(r.Context(), "INSERT INTO creata_save_commands(id,user_id,payload_hash) VALUES($1,$2,$3)", key, event.UserID, fingerprint)
		return err
	})
}
func (s *Server) opportunityOutbound(w http.ResponseWriter, r *http.Request) error {
	d, err := decode(r)
	if err != nil {
		return err
	}
	event, err := opportunityReaderEvent(d, "opportunity_click", r.PathValue("id"))
	if err != nil {
		return err
	}
	u, err := s.user(r)
	if err != nil {
		return err
	}
	event.ActorScope = "anonymous"
	if u != nil {
		u, err = s.require(r, false)
		if err != nil {
			return err
		}
		event.ActorScope = "reader"
		event.UserID = str(u["id"])
	}
	var outbound string
	err = s.Store.Write(r.Context(), func(t *Tx) error {
		o, err := t.Get(r.Context(), "opportunity", event.TargetID)
		if err != nil {
			return err
		}
		if !activeOpportunity(o, time.Now()) || event.TargetVersion != str(object(o["verification"])["id"]) {
			return errStatus(409, "Opportunity verification changed; reload")
		}
		outbound = str(o["url"])
		if !excludedReaderRequest(r, u) && (u == nil || has(u["roles"], "reader")) {
			if err = s.attachReaderSeries(r.Context(), t, &event); err != nil {
				return err
			}
			return recordReaderEvent(r.Context(), t, event)
		}
		return nil
	})
	if err != nil {
		return err
	}
	w.Header().Set("Cache-Control", "no-store")
	respond(w, 200, Doc{"url": outbound})
	return nil
}

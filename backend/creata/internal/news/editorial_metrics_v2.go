package news

import (
	"context"
	"net/url"
	"sort"
	"time"
)

type editorialPeriod struct {
	start, end time.Time
	zone       string
}

func (p editorialPeriod) contains(at time.Time) bool {
	return !at.IsZero() && !at.Before(p.start) && at.Before(p.end)
}
func (s *Server) reportingPeriod(ctx context.Context, q url.Values, at time.Time) (editorialPeriod, error) {
	settings, err := s.Store.Get(ctx, "settings", "settings")
	if err != nil {
		return editorialPeriod{}, err
	}
	zone := str(settings["timezone"])
	location, err := time.LoadLocation(zone)
	if err != nil {
		return editorialPeriod{}, err
	}
	local := at.In(location)
	end := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, location)
	start := end.AddDate(0, 0, -30)
	from, to := q.Get("from"), q.Get("to")
	if q.Has("from") || q.Has("to") {
		start, err = time.ParseInLocation(time.DateOnly, from, location)
		if err != nil {
			return editorialPeriod{}, errStatus(400, "Invalid reporting period: use YYYY-MM-DD")
		}
		end, err = time.ParseInLocation(time.DateOnly, to, location)
		if err != nil || !start.Before(end) || end.After(start.AddDate(0, 0, 366)) {
			return editorialPeriod{}, errStatus(400, "Invalid reporting period: expected 1–366 local calendar days")
		}
	}
	return editorialPeriod{start, end, zone}, nil
}
func (s *Server) editorialMetricsV2(ctx context.Context, p editorialPeriod, at time.Time, audits []Doc) (Doc, error) {
	var attributed, legacy, unknown, reserved float64
	var totalGroups int
	if err := s.Store.Pool.QueryRow(ctx, `SELECT coalesce(sum(cost) FILTER(WHERE committed AND job_id IS NOT NULL AND committed_at>=$1 AND committed_at<$2),0),
 coalesce(sum(cost) FILTER(WHERE committed AND job_id IS NULL),0),
 coalesce(sum(reserved) FILTER(WHERE NOT committed AND outcome IN ('handoff_started','unknown')),0),
 coalesce(sum(reserved) FILTER(WHERE NOT committed AND outcome='reserved'),0)
 FROM creata_ai_reservations`, p.start, p.end).Scan(&attributed, &legacy, &unknown, &reserved); err != nil {
		return nil, err
	}
	if err := s.Store.Pool.QueryRow(ctx, `SELECT count(*) FROM (SELECT job_id,phase,model FROM creata_ai_reservations WHERE committed AND job_id IS NOT NULL AND committed_at>=$1 AND committed_at<$2 GROUP BY 1,2,3) g`, p.start, p.end).Scan(&totalGroups); err != nil {
		return nil, err
	}
	rows, err := s.Store.Pool.Query(ctx, `SELECT job_id,phase,model,sum(cost),sum(input_tokens),sum(output_tokens),count(*) FROM creata_ai_reservations WHERE committed AND job_id IS NOT NULL AND committed_at>=$1 AND committed_at<$2 GROUP BY 1,2,3 ORDER BY sum(cost) DESC,job_id,phase,model LIMIT 1000`, p.start, p.end)
	if err != nil {
		return nil, err
	}
	groups := []Doc{}
	for rows.Next() {
		var job, phase, model string
		var cost float64
		var input, output, n int64
		if err = rows.Scan(&job, &phase, &model, &cost, &input, &output, &n); err != nil {
			rows.Close()
			return nil, err
		}
		groups = append(groups, Doc{"jobId": job, "phase": phase, "model": model, "costUsd": cost, "inputTokens": input, "outputTokens": output, "reservations": n})
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	jobs, err := s.Store.List(ctx, "job")
	if err != nil {
		return nil, err
	}
	succeeded, failed, legacyTerminal, queued := 0, 0, 0, 0
	classes := Doc{}
	var oldest *time.Time
	selected := map[string]bool{}
	for _, job := range jobs {
		if str(job["status"]) == "queued" {
			queued++
			created := parseTime(job["createdAt"])
			if !created.IsZero() && (oldest == nil || created.Before(*oldest)) {
				oldest = &created
			}
		}
		kind, status := str(job["kind"]), str(job["status"])
		if kind == "draft" && p.contains(parseTime(job["createdAt"])) {
			if sid := str(object(object(job["payload"])["story"])["id"]); sid != "" {
				selected[sid] = true
			}
		}
		if !has([]string{"classify", "draft", "rework"}, kind) || !has([]string{"succeeded", "failed", "not_configured"}, status) {
			continue
		}
		finished := parseTime(job["finishedAt"])
		if finished.IsZero() {
			legacyTerminal++
			continue
		}
		if !p.contains(finished) {
			continue
		}
		if status == "succeeded" {
			succeeded++
			continue
		}
		failed++
		class := str(job["errorClass"])
		if !has([]string{"not_configured", "budget", "provider", "validation", "transport", "unknown", "unknown_after_handoff"}, class) {
			class = "unknown"
		}
		classes[class] = integer(classes[class]) + 1
	}
	var failureShare any
	if succeeded+failed > 0 {
		failureShare = float64(failed) / float64(succeeded+failed)
	}
	var queueAge any
	if oldest != nil && !oldest.After(at) {
		queueAge = at.Sub(*oldest).Seconds()
	}
	rawItems, err := s.Store.List(ctx, "raw_item")
	if err != nil {
		return nil, err
	}
	discovered := 0
	for _, item := range rawItems {
		if p.contains(parseTime(item["collectedAt"])) {
			discovered++
		}
	}
	stageCounts, stageDuration := periodTransitions(audits, p)
	// Persisted latest record updates, not historical transitions inferred
	// from current status. The distinction is explicit in the report.
	telegram, postiz := Doc{}, Doc{}
	rows, err = s.Store.Pool.Query(ctx, `SELECT coalesce(data->>'status','unknown'),count(*) FROM creata_records WHERE kind='delivery' AND updated_at>=$1 AND updated_at<$2 GROUP BY 1`, p.start, p.end)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var status string
		var n int
		if err = rows.Scan(&status, &n); err != nil {
			rows.Close()
			return nil, err
		}
		telegram[status] = n
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	rows, err = s.Store.Pool.Query(ctx, `SELECT status,count(*) FROM creata_postiz_delivery WHERE updated_at>=$1 AND updated_at<$2 GROUP BY 1`, p.start, p.end)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var status string
		var n int
		if err = rows.Scan(&status, &n); err != nil {
			rows.Close()
			return nil, err
		}
		postiz[status] = n
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return nil, err
	}
	var telegramUnknown, postizUnknown int
	if err = s.Store.Pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM creata_records WHERE kind='delivery' AND data->>'status'='unknown'),(SELECT count(*) FROM creata_postiz_delivery WHERE status='uncertain')`).Scan(&telegramUnknown, &postizUnknown); err != nil {
		return nil, err
	}
	return Doc{
		"period":         Doc{"from": p.start.Format(time.DateOnly), "to": p.end.Format(time.DateOnly), "timezone": p.zone, "start": p.start.UTC().Format(time.RFC3339), "endExclusive": p.end.UTC().Format(time.RFC3339)},
		"counts":         Doc{"discovered": discovered, "storiesSelected": len(selected), "approved": stageCounts["approved"], "published": stageCounts["published"], "rejected": stageCounts["rejected"]},
		"stageDurations": stageDuration,
		"queue":          Doc{"queuedJobs": queued, "oldestAgeSeconds": queueAge, "telegramUnknown": telegramUnknown, "postizUncertain": postizUnknown},
		"deliveries":     Doc{"basis": "latest_record_update", "telegram": telegram, "postiz": postiz},
		"ai":             Doc{"attributedCostUsd": attributed, "legacyUnattributedCostUsd": legacy, "unresolvedReservedUsd": unknown, "notStartedReservedUsd": reserved, "attribution": groups, "attributionTruncated": len(groups) < totalGroups, "succeeded": succeeded, "failed": failed, "operationalFailureShare": failureShare, "errorsByClass": classes, "legacyTerminalWithoutTime": legacyTerminal},
	}, nil
}
func periodTransitions(audits []Doc, p editorialPeriod) (map[string]int, []Doc) {
	type transition struct {
		at       time.Time
		from, to string
	}
	events := map[string][]transition{}
	for _, audit := range audits {
		if str(audit["action"]) != "article.transition" {
			continue
		}
		d := object(audit["detail"])
		at := parseTime(audit["createdAt"])
		if at.IsZero() {
			continue
		}
		id := str(audit["targetId"])
		events[id] = append(events[id], transition{at, str(d["fromStatus"]), str(d["toStatus"])})
	}
	counts := map[string]int{}
	values := map[string][]float64{}
	unknown := map[string]int{}
	for _, list := range events {
		sort.SliceStable(list, func(i, j int) bool { return list[i].at.Before(list[j].at) })
		var previous *transition
		seen := map[string]bool{}
		for _, event := range list {
			if p.contains(event.at) {
				if !seen[event.to] {
					counts[event.to]++
					seen[event.to] = true
				}
				if event.from != "" {
					if previous != nil && previous.to == event.from && !event.at.Before(previous.at) {
						values[event.from] = append(values[event.from], event.at.Sub(previous.at).Seconds())
					} else {
						unknown[event.from]++
					}
				}
			}
			copy := event
			previous = &copy
		}
	}
	out := []Doc{}
	for _, stage := range []string{"new", "writing", "review", "rework", "approved", "scheduled", "published", "unpublished", "rejected"} {
		v := values[stage]
		sort.Float64s(v)
		var median, mean any
		if len(v) > 0 {
			var sum float64
			for _, seconds := range v {
				sum += seconds
			}
			mean = sum / float64(len(v))
			median = v[(len(v)-1)/2]
		}
		out = append(out, Doc{"stage": stage, "completedVisits": len(v), "unknownVisits": unknown[stage], "medianSeconds": median, "averageSeconds": mean})
	}
	return counts, out
}

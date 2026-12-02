package news

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"
)

const sourceDiscoveryJob = "discover_sources"
const sourceDiscoveryInterval = 24 * time.Hour
const sourceDiscoveryLimit = 8

func discoveryNotFound(err error) bool {
	var missing *apiError
	return errors.As(err, &missing) && missing.status == http.StatusNotFound
}

func sourceDiscoveryPending(t *Tx, ctx context.Context, exclude string) (bool, error) {
	var pending bool
	err := t.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM creata_records
		WHERE kind = 'job' AND id <> $1 AND data->>'kind' = $2
		AND data->>'status' IN ('queued', 'running'))`, exclude, sourceDiscoveryJob).Scan(&pending)
	return pending, err
}

func sourceDiscoverySchedule(ctx context.Context, records interface {
	Get(context.Context, string, string) (Doc, error)
}) (Doc, error) {
	schedule, err := records.Get(ctx, "source_discovery_schedule", "daily")
	if discoveryNotFound(err) {
		return Doc{"id": "daily", "cycle": 0}, nil
	}
	return schedule, err
}

func (s *Server) tickSourceDiscovery(ctx context.Context) error {
	if !s.Config.SourceDiscoveryEnabled {
		return nil
	}
	return s.Store.Write(ctx, func(t *Tx) error {
		schedule, err := sourceDiscoverySchedule(ctx, t)
		if err != nil || parseTime(schedule["nextRunAt"]).After(time.Now()) {
			return err
		}
		pending, err := sourceDiscoveryPending(t, ctx, "")
		if err != nil || pending {
			return err
		}
		known, err := sourceDiscoveryKnownPublishers(ctx, t)
		if err != nil {
			return err
		}
		cycle := integer(schedule["cycle"])
		job := newJob(sourceDiscoveryJob, Doc{"cycle": cycle, "knownPublishers": known})
		if err = t.Put(ctx, "job", job); err != nil {
			return err
		}
		schedule["jobId"] = job["id"]
		schedule["cycle"] = cycle + 1
		schedule["nextRunAt"] = time.Now().UTC().Add(sourceDiscoveryInterval).Format(time.RFC3339)
		return t.Put(ctx, "source_discovery_schedule", schedule)
	})
}

func sourceDiscoveryKnownPublishers(ctx context.Context, t *Tx) ([]string, error) {
	rows, err := t.Query(ctx, `SELECT CASE WHEN kind = 'source_candidate'
		THEN data->>'publisherUrl' ELSE data->>'url' END
		FROM creata_records WHERE kind IN ('source', 'source_candidate') ORDER BY created_at DESC LIMIT 500`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	known := []string{}
	seen := map[string]bool{}
	for rows.Next() {
		var value *string
		if err = rows.Scan(&value); err != nil {
			return nil, err
		}
		if value == nil {
			continue
		}
		if host := discoveryPublisher(*value); host != "" && !seen[host] {
			known = append(known, host)
			seen[host] = true
		}
	}
	return known, rows.Err()
}

func discoveryPublisher(raw string) string {
	parsed, err := url.Parse(raw)
	if err != nil {
		return ""
	}
	return strings.TrimPrefix(strings.ToLower(strings.TrimSuffix(parsed.Hostname(), ".")), "www.")
}

func verifiedDiscoveryURL(raw string) string {
	if len(raw) > 2048 {
		return ""
	}
	canonical, err := canonicalURL(raw)
	if err != nil {
		return ""
	}
	parsed, _ := url.Parse(canonical)
	host := strings.TrimSuffix(parsed.Hostname(), ".")
	if !strings.Contains(host, ".") || net.ParseIP(host) != nil || strings.HasSuffix(host, ".local") || strings.HasSuffix(host, ".localhost") {
		return ""
	}
	if port := parsed.Port(); port != "" && !(parsed.Scheme == "https" && port == "443") && !(parsed.Scheme == "http" && port == "80") {
		return ""
	}
	parsed.Host = host
	if parsed.Path == "" {
		parsed.Path = "/"
	}
	return parsed.String()
}

func discoveredSourceCandidate(raw Doc) Doc {
	publisherURL := verifiedDiscoveryURL(str(raw["publisherUrl"]))
	feedURL := verifiedDiscoveryURL(str(raw["feedUrl"]))
	host := discoveryPublisher(publisherURL)
	name := strings.TrimSpace(str(raw["name"]))
	sample := strings.TrimSpace(str(raw["sampleTitle"]))
	language, format := str(raw["locale"]), str(raw["format"])
	if host == "" || feedURL == "" || host != discoveryPublisher(feedURL) || name == "" || sample == "" ||
		utf8.RuneCountInString(name) > 200 || utf8.RuneCountInString(sample) > 500 ||
		!has([]string{"ru", "kk", "en"}, language) || !has([]string{"rss", "atom"}, format) {
		return nil
	}
	hash := sha256.Sum256([]byte(host))
	return Doc{"id": hex.EncodeToString(hash[:]), "name": name, "publisherUrl": publisherURL, "feedUrl": feedURL,
		"locale": language, "format": format, "sampleTitle": sample, "status": "pending", "checkedAt": now()}
}

func saveSourceCandidates(t *Tx, ctx context.Context, result Doc) error {
	items := array(result["candidates"])
	if len(items) > sourceDiscoveryLimit {
		return errStatus(400, "Too many source discovery results")
	}
	sources, err := t.List(ctx, "source")
	if err != nil {
		return err
	}
	known := map[string]bool{}
	for _, source := range sources {
		known[discoveryPublisher(str(source["url"]))] = true
	}
	added, verified := 0, 0
	for _, item := range items {
		candidate := discoveredSourceCandidate(object(item))
		if candidate == nil {
			continue
		}
		verified++
		if known[discoveryPublisher(str(candidate["publisherUrl"]))] {
			continue
		}
		// The publisher hash covers www aliases and alternate feeds. Never reopen previous decisions.
		encoded, err := json.Marshal(candidate)
		if err != nil {
			return err
		}
		insert, err := t.Exec(ctx, `INSERT INTO creata_records(kind,id,data) VALUES('source_candidate',$1,$2)
			ON CONFLICT(kind,id) DO NOTHING`, candidate["id"], encoded)
		if err != nil {
			return err
		}
		added += int(insert.RowsAffected())
	}
	clear(result)
	result["verified"] = verified
	result["added"] = added
	return nil
}

func (s *Server) sourceDiscoveryList(w http.ResponseWriter, r *http.Request) error {
	u, err := s.require(r, true)
	if err != nil {
		return err
	}
	if err = requireRole(u, "admin"); err != nil {
		return err
	}
	ctx := r.Context()
	items, err := s.Store.List(ctx, "source_candidate")
	if err != nil {
		return err
	}
	pending := []Doc{}
	for _, candidate := range items {
		if str(candidate["status"]) == "pending" {
			pending = append(pending, candidate)
		}
	}
	schedule, err := sourceDiscoverySchedule(ctx, s.Store)
	if err != nil {
		return err
	}
	view := Doc{"items": pending, "enabled": s.Config.SourceDiscoveryEnabled}
	if next := str(schedule["nextRunAt"]); next != "" && s.Config.SourceDiscoveryEnabled {
		view["nextRunAt"] = next
	}
	if jobID := str(schedule["jobId"]); jobID != "" {
		job, err := s.Store.Get(ctx, "job", jobID)
		if err != nil && !discoveryNotFound(err) {
			return err
		}
		if err == nil {
			run := Doc{"status": job["status"], "updatedAt": job["updatedAt"]}
			if added, exists := object(job["result"])["added"]; exists {
				run["added"] = added
			}
			view["lastRun"] = run
		}
	}
	respond(w, 200, view)
	return nil
}

func (s *Server) sourceDiscoveryDecision(w http.ResponseWriter, r *http.Request) error {
	u, err := s.require(r, true)
	if err != nil {
		return err
	}
	if err = requireRole(u, "admin"); err != nil {
		return err
	}
	action := r.PathValue("decision")
	status := "accepted"
	if action == "dismiss" {
		status = "dismissed"
	} else if action != "accept" {
		return errStatus(400, "Unknown source discovery decision")
	}
	ctx := r.Context()
	var candidate Doc
	err = s.Store.Write(ctx, func(t *Tx) error {
		var err error
		candidate, err = t.Get(ctx, "source_candidate", r.PathValue("id"))
		if err != nil {
			return err
		}
		if str(candidate["status"]) == status {
			return nil
		}
		if str(candidate["status"]) != "pending" {
			return errStatus(409, "A decision was already made for this publisher")
		}
		if status == "accepted" {
			if err = acceptDiscoveredSource(t, ctx, candidate); err != nil {
				return err
			}
		}
		candidate["status"] = status
		candidate["decidedAt"] = now()
		if err = t.Put(ctx, "source_candidate", candidate); err != nil {
			return err
		}
		return t.Audit(ctx, u, "source_discovery."+action, str(candidate["id"]), Doc{"sourceId": candidate["sourceId"]})
	})
	if err != nil {
		return err
	}
	respond(w, 200, candidate)
	return nil
}

func acceptDiscoveredSource(t *Tx, ctx context.Context, candidate Doc) error {
	feed := str(candidate["feedUrl"])
	if candidate["checkedAt"] == nil || verifiedDiscoveryURL(feed) == "" {
		return errStatus(409, "The publisher feed has not been verified")
	}
	sources, err := t.List(ctx, "source")
	if err != nil {
		return err
	}
	for _, source := range sources {
		if verifiedDiscoveryURL(str(source["url"])) == feed {
			candidate["sourceId"] = source["id"]
			return nil
		}
	}
	for _, source := range sources {
		if discoveryPublisher(str(source["url"])) == discoveryPublisher(feed) {
			candidate["sourceId"] = source["id"]
			return nil
		}
	}
	stamp := now()
	source := Doc{"id": id(), "type": "rss", "name": candidate["name"], "url": feed, "locale": candidate["locale"],
		"topics": []any{}, "region": "", "trust": "unreviewed", "intervalMinutes": 60, "active": true,
		"createdAt": stamp, "updatedAt": stamp, "nextRunAt": stamp}
	if err = t.Put(ctx, "source", source); err != nil {
		return fmt.Errorf("save discovered RSS source: %w", err)
	}
	candidate["sourceId"] = source["id"]
	return nil
}

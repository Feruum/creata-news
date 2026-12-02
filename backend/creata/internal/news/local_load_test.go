package news

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"os"
	"sort"
	"sync"
	"testing"
	"time"
)

// Opt-in laboratory profile. setupAPI creates an independent PostgreSQL schema
// and a loopback HTTP server; this test never takes a remote origin as input.
func TestP0LocalLoadProfile(t *testing.T) {
	if os.Getenv("CREATA_RUN_LOCAL_LOAD") != "1" {
		t.Skip("Explicit disposable local 30-minute load profile only")
	}
	duration := 30 * time.Minute
	smoke := os.Getenv("CREATA_LOAD_SMOKE") == "1"
	if smoke {
		duration = 8 * time.Second
	}
	a := setupAPI(t)
	a.app.Config.P0ReleaseMode = true
	ctx := context.Background()
	if err := a.store.Write(ctx, func(tx *Tx) error {
		at := time.Now()
		for i := 0; i < 60; i++ {
			key := fmt.Sprintf("load-story-%03d", i)
			article := validArticle()
			article["id"] = key
			article["slug"] = key
			article["title"] = localized("Laboratory story " + key)
			article["status"] = "published"
			article["revision"] = 1
			article["publishedAt"] = at.Add(-time.Duration(i) * time.Hour).UTC().Format(time.RFC3339)
			article["region"] = "KZ"
			article["createdAt"] = article["publishedAt"]
			article["updatedAt"] = article["publishedAt"]
			if err := tx.Put(ctx, "article", article); err != nil {
				return err
			}
			if err := tx.Put(ctx, "publication", article); err != nil {
				return err
			}
		}
		for i := 0; i < 12; i++ {
			key := fmt.Sprintf("load-opportunity-%02d", i)
			opportunity := Doc{"id": key, "title": localized("Laboratory opportunity " + key), "description": localized("Synthetic local fixture"), "organization": "Fixture", "type": "grant", "country": "KZ", "categoryId": "ai", "url": "https://example.org/fixture", "deadline": at.Add(time.Duration(i+2) * 24 * time.Hour).UTC().Format(time.RFC3339), "status": "approved"}
			if err := verifyOpportunity(opportunity, Doc{"evidenceUrl": "https://example.org/fixture", "deadlineTimezone": "UTC"}, "fixture-admin", at); err != nil {
				return err
			}
			if err := tx.Put(ctx, "opportunity", opportunity); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	transport := &http.Transport{MaxIdleConns: 100, MaxIdleConnsPerHost: 70, MaxConnsPerHost: 70, IdleConnTimeout: 30 * time.Second}
	defer transport.CloseIdleConnections()
	type editorSession struct {
		client   *http.Client
		csrf, id string
		revision int
	}
	editors := []editorSession{}
	// Separate cookie jars and five actual sessions, each editing its own draft.
	for i := 0; i < 5; i++ {
		jar, _ := cookiejar.New(nil)
		session := &apiTest{t: t, app: a.app, store: a.store, server: a.server, client: &http.Client{Jar: jar, Transport: transport, Timeout: 5 * time.Second}}
		session.login("admin")
		article := validArticle()
		article["title"] = localized(fmt.Sprintf("Load editor draft %d", i))
		draft := session.request("POST", "/admin/articles", article, 201, "")
		editors = append(editors, editorSession{session.client, session.csrf, str(draft["id"]), integer(draft["revision"])})
	}
	type sample struct {
		ms     float64
		status int
	}
	var mu sync.Mutex
	public, editorial := []sample{}, []sample{}
	readerCounts, editorCounts := make([]int, 50), make([]int, 5)
	cancelled := 0
	measure := func(c *http.Client, method, path, csrf string, body Doc, ctx context.Context) (sample, Doc) {
		var raw []byte
		if body != nil {
			raw, _ = json.Marshal(body)
		}
		req, e := http.NewRequestWithContext(ctx, method, a.server.URL+base+path, bytes.NewReader(raw))
		if e != nil {
			return sample{status: 0}, nil
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("User-Agent", "Creata isolated laboratory fixture")
		if csrf != "" {
			req.Header.Set("X-CSRF-Token", csrf)
		}
		begin := time.Now()
		res, e := c.Do(req)
		if e != nil {
			return sample{ms: float64(time.Since(begin).Microseconds()) / 1000, status: 0}, nil
		}
		defer res.Body.Close()
		b, e := io.ReadAll(res.Body)
		status := res.StatusCode
		if e != nil {
			status = 0
		}
		var out Doc
		_ = json.Unmarshal(b, &out)
		return sample{ms: float64(time.Since(begin).Microseconds()) / 1000, status: status}, out
	}
	begin := time.Now()
	work, stop := context.WithTimeout(ctx, duration)
	defer stop()
	var wg sync.WaitGroup
	// Fifty persistent local reader sessions, one bounded request per second.
	// No credentials, no external endpoints, no burst or retry amplification.
	for i := 0; i < 50; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			client := &http.Client{Transport: transport, Timeout: 5 * time.Second}
			ticker := time.NewTicker(time.Second)
			defer ticker.Stop()
			n := i
			for {
				locale := []string{"ru", "kk", "en"}[n%3]
				var route string
				switch n % 5 {
				case 0:
					route = "/public/articles?locale=" + locale + "&limit=20&view=summary&translated=1"
				case 1:
					route = fmt.Sprintf("/public/articles/load-story-%03d?locale=%s", n%60, locale)
				case 2:
					route = "/public/opportunities?locale=" + locale
				case 3:
					route = "/public/popular?locale=" + locale
				default:
					route = "/public/categories"
				}
				result, _ := measure(client, "GET", route, "", nil, work)
				mu.Lock()
				if work.Err() != nil && result.status == 0 {
					cancelled++
				} else {
					public = append(public, result)
					readerCounts[i]++
				}
				mu.Unlock()
				n++
				select {
				case <-work.Done():
					return
				case <-ticker.C:
				}
			}
		}(i)
	}
	for i, editor := range editors {
		wg.Add(1)
		go func(i int, editor editorSession) {
			defer wg.Done()
			ticker := time.NewTicker(5 * time.Second)
			defer ticker.Stop()
			n := 0
			for {
				var result sample
				var out Doc
				if n%2 == 0 {
					result, out = measure(editor.client, "PATCH", "/admin/articles/"+editor.id, editor.csrf, Doc{"expectedRevision": editor.revision, "title": localized(fmt.Sprintf("Load editor %d revision %d", i, n))}, work)
					if result.status == 200 {
						editor.revision = integer(out["revision"])
					}
				} else {
					result, _ = measure(editor.client, "GET", "/admin/articles", "", nil, work)
				}
				mu.Lock()
				if work.Err() != nil && result.status == 0 {
					cancelled++
				} else {
					editorial = append(editorial, result)
					editorCounts[i]++
				}
				mu.Unlock()
				n++
				select {
				case <-work.Done():
					return
				case <-ticker.C:
				}
			}
		}(i, editor)
	}
	type sqlSample struct {
		At                 string  `json:"at"`
		LockWaits          int     `json:"lockWaits"`
		Active             int     `json:"activeConnections"`
		Queued             int     `json:"queuedJobs"`
		OldestQueueSeconds float64 `json:"oldestQueueSeconds"`
		QueryMs            float64 `json:"queryMs"`
	}
	sqlSamples := []sqlSample{}
	ticks, failedTicks, failedSQL := 0, 0, 0
	tickDurations := []float64{}
	wg.Add(1)
	go func() {
		defer wg.Done()
		ticker := time.NewTicker(15 * time.Second)
		defer ticker.Stop()
		for {
			at := time.Now()
			err := a.app.Tick(work)
			mu.Lock()
			if work.Err() == nil {
				ticks++
				tickDurations = append(tickDurations, float64(time.Since(at).Microseconds())/1000)
				if err != nil {
					failedTicks++
				}
			}
			mu.Unlock()
			select {
			case <-work.Done():
				return
			case <-ticker.C:
			}
		}
	}()
	wg.Add(1)
	go func() {
		defer wg.Done()
		ticker := time.NewTicker(5 * time.Second)
		defer ticker.Stop()
		for {
			at := time.Now()
			sample := sqlSample{At: at.UTC().Format(time.RFC3339Nano)}
			query := `SELECT count(*) FILTER(WHERE wait_event_type='Lock'),count(*) FILTER(WHERE state='active') FROM pg_stat_activity WHERE datname=current_database() AND application_name=current_setting('application_name') AND pid<>pg_backend_pid()`
			e := a.store.Pool.QueryRow(work, query).Scan(&sample.LockWaits, &sample.Active)
			if e == nil {
				e = a.store.Pool.QueryRow(work, `SELECT count(*),coalesce(max(extract(epoch from now()-created_at)),0) FROM creata_records WHERE kind IN ('job','delivery') AND data->>'status'='queued'`).Scan(&sample.Queued, &sample.OldestQueueSeconds)
			}
			sample.QueryMs = float64(time.Since(at).Microseconds()) / 1000
			mu.Lock()
			if e == nil {
				sqlSamples = append(sqlSamples, sample)
			} else if work.Err() == nil {
				failedSQL++
			}
			mu.Unlock()
			select {
			case <-work.Done():
				return
			case <-ticker.C:
			}
		}
	}()
	// Checkpoint counts (not a passing report) while the full run is active.
	// The final summary is written only after all workers complete.
	progressPath := os.Getenv("CREATA_LOAD_REPORT")
	if progressPath != "" && !smoke {
		wg.Add(1)
		go func() {
			defer wg.Done()
			ticker := time.NewTicker(time.Minute)
			defer ticker.Stop()
			for {
				select {
				case <-work.Done():
					return
				case <-ticker.C:
					mu.Lock()
					snapshot := Doc{"status": "running", "elapsedSeconds": time.Since(begin).Seconds(), "publicRequests": len(public), "editorialRequests": len(editorial), "schedulerTicks": ticks, "schedulerFailures": failedTicks, "sqlFailures": failedSQL}
					mu.Unlock()
					raw, _ := json.Marshal(snapshot)
					if err := os.WriteFile(progressPath+".progress", raw, 0600); err != nil {
						t.Errorf("load checkpoint: %v", err)
					}
				}
			}
		}()
	}
	wg.Wait()
	summarize := func(samples []sample) Doc {
		latencies := []float64{}
		bad, errors5xx429 := 0, 0
		statuses := Doc{}
		for _, s := range samples {
			latencies = append(latencies, s.ms)
			statuses[fmt.Sprint(s.status)] = integer(statuses[fmt.Sprint(s.status)]) + 1
			if s.status < 200 || s.status >= 300 {
				bad++
			}
			if s.status == 429 || s.status >= 500 {
				errors5xx429++
			}
		}
		sort.Float64s(latencies)
		var p95 float64
		if len(latencies) > 0 {
			p95 = latencies[(len(latencies)*95+99)/100-1]
		}
		rate := 0.0
		if len(samples) > 0 {
			rate = float64(errors5xx429) / float64(len(samples))
		}
		return Doc{"requests": len(samples), "p95Ms": p95, "unexpected": bad, "unexpected5xx429": errors5xx429, "unexpected5xx429Rate": rate, "statuses": statuses}
	}
	p, e := summarize(public), summarize(editorial)
	elapsed := time.Since(begin).Seconds()
	minCount := func(counts []int) int {
		lowest := counts[0]
		for _, count := range counts {
			if count < lowest {
				lowest = count
			}
		}
		return lowest
	}
	minimumReader := int(duration.Seconds() * 0.9)
	minimumEditor := int(duration.Seconds() / 5 * 0.9)
	minimumScheduler := max(1, int(duration.Seconds()/15*0.9))
	minimumSQL := max(1, int(duration.Seconds()/5*0.9))
	completedPacing := minCount(readerCounts) >= minimumReader && minCount(editorCounts) >= minimumEditor && ticks >= minimumScheduler && len(sqlSamples) >= minimumSQL
	passed := elapsed >= duration.Seconds() && completedPacing && len(public) > 0 && len(editorial) > 0 && number(p["p95Ms"]) <= 500 && number(p["unexpected5xx429Rate"]) < 0.01 && integer(p["unexpected"]) == 0 && integer(e["unexpected"]) == 0 && failedTicks == 0 && failedSQL == 0 && ticks > 0 && len(sqlSamples) > 0
	report := Doc{"profile": "local P0 laboratory (not production ingress/SLO)", "smoke": smoke, "requestedDurationSeconds": duration.Seconds(), "elapsedSeconds": elapsed, "readerRequestsPerSession": readerCounts, "editorRequestsPerSession": editorCounts, "minimumReaderRequestsPerSession": minimumReader, "minimumEditorRequestsPerSession": minimumEditor, "completedPacing": completedPacing, "minimumSchedulerTicks": minimumScheduler, "minimumSQLSamples": minimumSQL, "publicRequestsPerSecond": float64(len(public)) / elapsed, "editorialRequestsPerSecond": float64(len(editorial)) / elapsed, "readers": 50, "editorSessions": 5, "publishedArticles": 60, "verifiedOpportunities": 12, "readerPacingSeconds": 1, "editorPacingSeconds": 5, "public": p, "editorial": e, "schedulerTicks": ticks, "schedulerFailures": failedTicks, "schedulerTickMs": tickDurations, "sqlFailures": failedSQL, "sqlSamples": sqlSamples, "poolAcquireCount": a.store.Pool.Stat().AcquireCount(), "poolAcquireDurationMs": float64(a.store.Pool.Stat().AcquireDuration().Microseconds()) / 1000, "deadlineCancelled": cancelled, "passed": passed}
	raw, _ := json.MarshalIndent(report, "", "  ")
	if path := os.Getenv("CREATA_LOAD_REPORT"); path != "" {
		if err := os.WriteFile(path, raw, 0600); err != nil {
			t.Fatal(err)
		}
	}
	t.Logf("laboratory: public=%v editorial=%v scheduler=%d/%d smoke=%v", p, e, ticks, failedTicks, smoke)
	if !passed {
		t.Fatal("Local load thresholds or correctness checks failed")
	}
}

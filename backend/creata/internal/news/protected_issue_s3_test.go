package news

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// This is a private-storage protocol simulation, not evidence about the
// policies, credentials, caching, or recoverability of a real S3 deployment.
func TestP0ProtectedIssuePrivateStorageProtocol(t *testing.T) {
	const access = "fixture-access"
	const secret = "fixture-only-secret"
	type objectFixture struct {
		mime string
		body []byte
	}
	var mu sync.RWMutex
	objects := map[string]objectFixture{}
	var reads atomic.Int64
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.Header.Get("Authorization"), "AWS4-HMAC-SHA256 Credential="+access+"/") ||
			r.Header.Get("X-Amz-Date") == "" || r.Header.Get("X-Amz-Content-Sha256") == "" {
			http.Error(w, "Private object", http.StatusForbidden)
			return
		}
		if !strings.HasPrefix(r.URL.Path, "/fixture/protected-issues/01/") {
			t.Errorf("unexpected fixture object path: %s", r.URL.Path)
			http.NotFound(w, r)
			return
		}
		switch r.Method {
		case http.MethodPut:
			raw, err := io.ReadAll(r.Body)
			if err != nil {
				http.Error(w, "read failed", 500)
				return
			}
			mu.Lock()
			objects[r.URL.Path] = objectFixture{r.Header.Get("Content-Type"), raw}
			mu.Unlock()
			w.WriteHeader(200)
		case http.MethodGet, http.MethodHead:
			mu.RLock()
			object, ok := objects[r.URL.Path]
			mu.RUnlock()
			if !ok {
				http.NotFound(w, r)
				return
			}
			reads.Add(1)
			w.Header().Set("Content-Type", object.mime)
			http.ServeContent(w, r, filepath.Base(r.URL.Path), time.Time{}, bytes.NewReader(object.body))
		default:
			w.WriteHeader(405)
		}
	}))
	defer provider.Close()

	a := setupAPI(t)
	a.app.Config.P0ReleaseMode = true
	a.app.Config.APIURL = a.server.URL
	a.app.Config.S3Endpoint = provider.URL
	a.app.Config.S3Bucket = "fixture"
	a.app.Config.S3Region = "us-east-1"
	a.app.Config.S3AccessKey = access
	a.app.Config.S3SecretKey = secret
	a.app.Config.ProtectedIssueStorageVerified = true
	a.login("admin")
	root := t.TempDir()
	folder := filepath.Join(root, "newspaper", "issues", "01")
	if err := os.MkdirAll(folder, 0700); err != nil {
		t.Fatal(err)
	}
	pdf := []byte("%PDF-1.4\nprivate fixture\n%%EOF")
	if err := os.WriteFile(filepath.Join(folder, "fixture.pdf"), pdf, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(folder, "cover.png"), []byte("\x89PNG\r\n\x1a\nfixture"), 0600); err != nil {
		t.Fatal(err)
	}
	original := Doc{"slug": "01", "number": "01", "date": "2026-10", "locale": "ru", "title": "Private fixture", "pages": 1, "cover": Doc{"url": "/newspaper/issues/01/cover.png", "credit": "Fixture", "rights": "Fixture"}, "pdf": "/newspaper/issues/01/fixture.pdf", "html": "<article>Fixture</article>"}
	ctx := context.Background()
	if err := a.app.ImportContent(ctx, Doc{"pages": []any{Doc{"slug": "newspaper-01", "content": original}}}, root); err != nil {
		t.Fatal(err)
	}
	published := a.request("GET", "/public/newspapers/01", nil, 200, "")
	if published["pdf"] != original["pdf"] {
		t.Fatal("public document exposes physical storage URL")
	}
	media, err := a.store.List(ctx, "media")
	if err != nil {
		t.Fatal(err)
	}
	var key string
	for _, m := range media {
		if m["legacyPath"] == original["pdf"] {
			key = str(m["key"])
		}
	}
	if !strings.HasPrefix(key, "protected-issues/01/") {
		t.Fatal("private prefix missing")
	}
	mu.RLock()
	storedCount := len(objects)
	mu.RUnlock()
	if storedCount != 2 {
		t.Fatalf("expected 2 imported objects, got %d", storedCount)
	}
	request := func(client *http.Client, method, url, rangeHeader string, status int) ([]byte, http.Header) {
		t.Helper()
		req, err := http.NewRequest(method, url, nil)
		if err != nil {
			t.Fatal(err)
		}
		if rangeHeader != "" {
			req.Header.Set("Range", rangeHeader)
		}
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		body, err := io.ReadAll(res.Body)
		if err != nil || res.StatusCode != status {
			t.Fatalf("%s %s: got status %d, wanted %d, error=%v", method, url, res.StatusCode, status, err)
		}
		return body, res.Header
	}
	physical := provider.URL + "/fixture/" + key
	request(provider.Client(), "GET", physical, "", 403)
	alias := a.server.URL + "/legacy-media/newspaper/issues/01/fixture.pdf"
	anon := &http.Client{Timeout: 5 * time.Second}
	guest, guestHeader := request(anon, "GET", alias, "bytes=0-7", 206)
	if !bytes.Equal(guest, pdf[:8]) || guestHeader.Get("Cache-Control") != "private, no-store" {
		t.Fatal("anonymous public range not available")
	}
	full, header := request(a.client, "GET", alias, "", 200)
	if !bytes.Equal(full, pdf) || header.Get("Cache-Control") != "private, no-store" {
		t.Fatal("incorrect bytes or cache control")
	}
	part, header := request(a.client, "GET", alias, "bytes=0-7", 206)
	if !bytes.Equal(part, pdf[:8]) || header.Get("Content-Range") != fmt.Sprintf("bytes 0-7/%d", len(pdf)) {
		t.Fatal("incorrect range response")
	}
	body, header := request(a.client, "HEAD", alias, "", 200)
	if len(body) != 0 || header.Get("Content-Length") != fmt.Sprint(len(pdf)) {
		t.Fatal("incorrect HEAD response")
	}
	request(a.client, "GET", a.server.URL+"/media/"+key, "", 404)
	previousReads := reads.Load()
	a.app.Config.ProtectedIssueStorageVerified = false
	a.request("GET", "/public/newspapers/01", nil, 404, "")
	request(a.client, "GET", alias, "", 404)
	if reads.Load() != previousReads {
		t.Fatal("unadmitted storage was still queried")
	}
	a.app.Config.ProtectedIssueStorageVerified = true
	if err := a.store.Write(ctx, func(tx *Tx) error {
		return recallPublication(ctx, tx, Doc{"id": "dev-admin"}, Doc{"id": "unrelated-fixture", "revision": 1}, "mandatory", "Fixture withdrawal")
	}); err != nil {
		t.Fatal(err)
	}
	a.request("GET", "/public/newspapers/01", nil, 404, "")
	request(a.client, "GET", alias, "bytes=0-7", 404)
	request(a.client, "HEAD", alias, "", 404)
	request(anon, "GET", alias, "bytes=0-7", 404)
	request(anon, "HEAD", alias, "", 404)
	request(provider.Client(), "GET", physical, "", 403)
	if reads.Load() != previousReads {
		t.Fatal("recall read object storage again")
	}
}

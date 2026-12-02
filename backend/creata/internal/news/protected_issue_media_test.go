package news

import (
	"context"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"testing"
)

func TestP0OriginalIssueDirectMediaRecall(t *testing.T) {
	a := setupAPI(t)
	a.app.Config.P0ReleaseMode = true
	a.app.Config.APIURL = a.server.URL
	a.login("admin")
	root := t.TempDir()
	folder := filepath.Join(root, "newspaper", "issues", "01")
	if err := os.MkdirAll(folder, 0700); err != nil {
		t.Fatal(err)
	}
	pdf := []byte("%PDF-1.4\nlocal fixture\n%%EOF")
	if err := os.WriteFile(filepath.Join(folder, "fixture.pdf"), pdf, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(folder, "cover.png"), []byte("\x89PNG\r\n\x1a\nfixture"), 0600); err != nil {
		t.Fatal(err)
	}
	original := Doc{"slug": "01", "number": "01", "date": "2026-10", "locale": "ru", "title": "Original fixture", "pages": 1, "cover": Doc{"url": "/newspaper/issues/01/cover.png", "credit": "Fixture", "rights": "Fixture"}, "pdf": "/newspaper/issues/01/fixture.pdf", "html": "<article>Local original issue</article>"}
	ctx := context.Background()
	if err := a.app.ImportContent(ctx, Doc{"pages": []any{Doc{"slug": "newspaper-01", "content": original}}}, root); err != nil {
		t.Fatal(err)
	}
	published := a.request("GET", "/public/newspapers/01", nil, 200, "")
	if published["pdf"] != "/newspaper/issues/01/fixture.pdf" {
		t.Fatalf("public issue exposes an uncontrolled PDF URL: %v", published["pdf"])
	}
	get := func(path string, want int) []byte {
		t.Helper()
		resp, err := a.client.Get(a.server.URL + path)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		body, err := io.ReadAll(resp.Body)
		if err != nil || resp.StatusCode != want {
			t.Fatalf("%s returned %d instead of %d: %v", path, resp.StatusCode, want, err)
		}
		return body
	}
	alias := "/legacy-media/newspaper/issues/01/fixture.pdf"
	if string(get(alias, http.StatusOK)) != string(pdf) {
		t.Fatal("PDF bytes changed")
	}
	media, err := a.store.List(ctx, "media")
	if err != nil {
		t.Fatal(err)
	}
	var key string
	for _, m := range media {
		if str(m["legacyPath"]) == "/newspaper/issues/01/fixture.pdf" {
			key = str(m["key"])
		}
	}
	if key == "" {
		t.Fatal("controlled PDF storage key missing")
	}
	get("/media/"+key, 404)
	if err = a.store.Write(ctx, func(tx *Tx) error {
		return recallPublication(ctx, tx, Doc{"id": "dev-admin"}, Doc{"id": "unknown-original-link", "revision": 1}, "mandatory", "Fixture rights withdrawal")
	}); err != nil {
		t.Fatal(err)
	}
	a.request("GET", "/public/newspapers/01", nil, 404, "")
	a.request("GET", "/public/pages/newspaper-01", nil, 404, "")
	get(alias, 404)
	get("/legacy-media/newspaper/issues/01/cover.png", 404)
	get("/media/"+key, 404)
	a.request("POST", "/admin/pages/newspaper-01/publish", Doc{"expectedRevision": 1}, 409, "")
	page, err := a.store.Get(ctx, "site_page", "newspaper-01")
	if err != nil || page["status"] != "draft" {
		t.Fatalf("original history was not preserved: %v %v", page, err)
	}
}

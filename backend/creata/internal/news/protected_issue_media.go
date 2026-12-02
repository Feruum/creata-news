package news

import (
	"golang.org/x/net/html"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
)

func protectedIssuePath(value string) bool {
	return strings.HasPrefix(value, "/newspaper/issues/01/") && len(value) > len("/newspaper/issues/01/") && !strings.ContainsAny(value, "\\\r\n") && filepath.ToSlash(filepath.Clean(value)) == value
}
func controlledOriginalContent(d Doc) bool {
	if !protectedIssuePath(str(d["pdf"])) || !protectedIssuePath(str(object(d["cover"])["url"])) {
		return false
	}
	doc, err := html.Parse(strings.NewReader(str(d["html"])))
	if err != nil {
		return false
	}
	var valid func(*html.Node) bool
	valid = func(n *html.Node) bool {
		if n.Type == html.ElementNode {
			for _, attr := range n.Attr {
				if attr.Key == "srcset" && strings.TrimSpace(attr.Val) != "" {
					return false
				}
				if has([]string{"src", "poster", "data-loop"}, attr.Key) && attr.Val != "" && !protectedIssuePath(attr.Val) {
					return false
				}
			}
		}
		for child := n.FirstChild; child != nil; child = child.NextSibling {
			if !valid(child) {
				return false
			}
		}
		return true
	}
	return valid(doc)
}
func (s *Server) originalIssueReadable(d Doc) bool {
	if !s.Config.p0Release() {
		return true
	}
	if s.Config.S3Endpoint != "" && !s.Config.ProtectedIssueStorageVerified {
		return false
	}
	return controlledOriginalContent(d)
}
func originalUsesAsset(d Doc, legacy string) bool {
	if str(d["pdf"]) == legacy || str(object(d["cover"])["url"]) == legacy {
		return true
	}
	doc, err := html.Parse(strings.NewReader(str(d["html"])))
	if err != nil {
		return false
	}
	var found func(*html.Node) bool
	found = func(n *html.Node) bool {
		for _, a := range n.Attr {
			if has([]string{"src", "poster", "data-loop"}, a.Key) && a.Val == legacy {
				return true
			}
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			if found(c) {
				return true
			}
		}
		return false
	}
	return found(doc)
}
func (s *Server) serveProtectedIssueMedia(w http.ResponseWriter, r *http.Request, legacy string) error {
	if !protectedIssuePath(legacy) {
		return errStatus(404, "Issue media unavailable")
	}
	ctx := r.Context()
	// The two public records are checked in the same query so a recalled
	// issue cannot be served from a stale application cache.
	var media, publication Doc
	err := s.Store.Pool.QueryRow(ctx, `SELECT (SELECT n.data FROM creata_records n JOIN creata_records p ON p.kind='site_page_publication' AND p.id='newspaper-01' AND p.data->>'publishedRevision'=n.data->>'publishedRevision' WHERE n.kind='newspaper_publication' AND n.id='original-01' AND n.data->>'status'='published' AND p.data->>'status'='published'),(SELECT data FROM creata_records WHERE kind='media' AND data->>'legacyPath'=$1 LIMIT 1)`, legacy).Scan(&publication, &media)
	if err != nil {
		return err
	}
	if publication == nil || media == nil || !s.originalIssueReadable(publication) || !originalUsesAsset(publication, legacy) {
		return errStatus(404, "Issue media unavailable")
	}
	key, mime := str(media["key"]), str(media["mime"])
	if key == "" || filepath.IsAbs(key) || filepath.ToSlash(filepath.Clean(key)) != key || strings.ContainsAny(key, "\\\r\n") || strings.HasPrefix(key, "../") {
		return errStatus(404, "Issue media unavailable")
	}
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if s.Config.S3Endpoint == "" {
		file, err := os.Open(filepath.Join(s.Config.MediaDir, filepath.FromSlash(key)))
		if os.IsNotExist(err) {
			return errStatus(404, "Issue media unavailable")
		}
		if err != nil {
			return err
		}
		defer file.Close()
		info, err := file.Stat()
		if err != nil {
			return err
		}
		if !info.Mode().IsRegular() {
			return errStatus(404, "Issue media unavailable")
		}
		if mime != "" {
			w.Header().Set("Content-Type", mime)
		}
		http.ServeContent(w, r, filepath.Base(legacy), info.ModTime(), file)
		return nil
	}
	// No link to the physical object is emitted. Real S3 access is gated on
	// separately verified private storage policy; old public CDN copies are
	// not considered remotely revocable by an application flag alone.
	if !s.Config.ProtectedIssueStorageVerified {
		return errStatus(503, "Protected issue storage is not admitted")
	}
	method := http.MethodGet
	if r.Method == http.MethodHead {
		method = http.MethodHead
	}
	signed, err := s.signedS3Request(ctx, method, key, mime, nil)
	if err != nil {
		return err
	}
	if header := r.Header.Get("Range"); strings.HasPrefix(header, "bytes=") && len(header) < 200 {
		signed.Header.Set("Range", header)
	}
	client := *s.client
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	result, err := client.Do(signed)
	if err != nil {
		return err
	}
	defer result.Body.Close()
	if result.StatusCode == 404 {
		return errStatus(404, "Issue media unavailable")
	}
	if result.StatusCode != 200 && result.StatusCode != 206 && result.StatusCode != 416 {
		return errStatus(503, "Protected issue media unavailable")
	}
	for _, h := range []string{"Content-Type", "Content-Length", "Content-Range", "Accept-Ranges"} {
		if v := result.Header.Get(h); v != "" {
			w.Header().Set(h, v)
		}
	}
	w.WriteHeader(result.StatusCode)
	if method == http.MethodGet {
		_, _ = io.Copy(w, result.Body)
	}
	return nil
}

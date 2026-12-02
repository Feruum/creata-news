package news

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestVerificationInstanceHeaderIsTestOnly(t *testing.T) {
	a := setupAPI(t)
	const marker = "verify_1234567890abcdef"
	a.app.Config.VerificationInstance = marker
	for _, environment := range []string{"test", "development", "production"} {
		a.app.Config.Environment = environment
		for _, path := range []string{"/health", base + "/auth/me", base + "/public/categories"} {
			w := httptest.NewRecorder()
			req := httptest.NewRequest(http.MethodGet, path, nil)
			a.app.ServeHTTP(w, req)
			expected := ""
			if environment == "test" && (path == "/health" || path == base+"/auth/me") {
				expected = marker
			}
			if got := w.Header().Get("X-Creata-Verify-Instance"); got != expected {
				t.Fatalf("%s %s: expected %q, received %q", environment, path, expected, got)
			}
		}
	}
}

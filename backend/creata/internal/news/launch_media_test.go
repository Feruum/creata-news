package news

import (
	"bytes"
	"context"
	"encoding/base64"
	"image"
	"io"
	"net/http"
	"strconv"
	"strings"
	"testing"
)

const launchPhotoAccountPath = "/account/launch-submissions"

func launchPhotoDataURI(format string, data []byte) string {
	return "data:image/" + format + ";base64," + base64.StdEncoding.EncodeToString(data)
}

func getLaunchPhoto(t *testing.T, a *apiTest, client *http.Client, method, photo string, status int) ([]byte, http.Header) {
	t.Helper()
	req, err := http.NewRequest(method, a.server.URL+photo, nil)
	if err != nil {
		t.Fatal(err)
	}
	res, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	data, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != status {
		t.Fatalf("%s %s: status %d wanted %d: %s", method, photo, res.StatusCode, status, data)
	}
	if !strings.Contains(res.Header.Get("Cache-Control"), "no-store") || !strings.Contains(res.Header.Get("Vary"), "Cookie") {
		t.Fatal("launch photo response must not be cached across visitors", res.Header)
	}
	return data, res.Header
}

func requireLaunchPhoto(t *testing.T, a *apiTest, client *http.Client, photo, format string, width, height int) []byte {
	t.Helper()
	data, header := getLaunchPhoto(t, a, client, http.MethodGet, photo, 200)
	if header.Get("Content-Type") != "image/"+format || header.Get("X-Content-Type-Options") != "nosniff" ||
		header.Get("Content-Length") != strconv.Itoa(len(data)) {
		t.Fatal("invalid launch photo response headers", header)
	}
	decoded, gotFormat, err := image.Decode(bytes.NewReader(data))
	if err != nil || gotFormat != format || decoded.Bounds().Dx() != width || decoded.Bounds().Dy() != height {
		t.Fatalf("expected a readable %s %dx%d launch photo; format %s, error %v", format, width, height, gotFormat, err)
	}
	return data
}

func TestLaunchMediaDraftReviewAndPublicVisibility(t *testing.T) {
	a := setupAPI(t)
	anonymous := &http.Client{}
	a.login("reader")
	input := validLaunch()
	input["photoUpload"] = launchPhotoDataURI("png", profileImageFixture(t, "png", 96, 48))
	draft := a.request("POST", launchPhotoAccountPath, input, 201, "")
	submissionID := str(draft["id"])
	photo := str(draft["photo"])
	if !strings.HasPrefix(photo, base+"/launch-media/"+submissionID+"?v=") || draft["photoUpload"] != nil {
		t.Fatal("expected a managed URL and no input-only upload data", draft)
	}
	storedDraft, err := a.store.Get(context.Background(), launchSubmission, submissionID)
	if err != nil || storedDraft["photoUpload"] != nil || storedDraft["photo"] != photo {
		t.Fatal("submission JSON must contain the URL, not the upload", err)
	}
	requireLaunchPhoto(t, a, a.client, photo, "png", 96, 48)
	body, headers := getLaunchPhoto(t, a, a.client, http.MethodHead, photo, 200)
	if len(body) != 0 || headers.Get("Content-Type") != "image/png" {
		t.Fatal("HEAD must return the image headers without a body", headers)
	}
	getLaunchPhoto(t, a, a.client, http.MethodGet, strings.SplitN(photo, "?", 2)[0], 404)
	getLaunchPhoto(t, a, anonymous, http.MethodGet, photo, 404)
	a.login("author")
	getLaunchPhoto(t, a, a.client, http.MethodGet, photo, 404)
	a.login("editor")
	getLaunchPhoto(t, a, a.client, http.MethodGet, photo, 404)

	path := launchPhotoAccountPath + "/" + submissionID
	review := "/admin/launch-submissions/" + submissionID + "/review"
	a.login("reader")
	a.request("POST", path+"/submit", Doc{"expectedRevision": 1}, 200, "")
	a.login("editor")
	requireLaunchPhoto(t, a, a.client, photo, "png", 96, 48)
	getLaunchPhoto(t, a, anonymous, http.MethodGet, photo, 404)
	a.request("POST", review, Doc{"action": "request_changes", "expectedRevision": 2, "note": "Update the team description."}, 200, "")
	getLaunchPhoto(t, a, a.client, http.MethodGet, photo, 404)
	a.login("reader")
	requireLaunchPhoto(t, a, a.client, photo, "png", 96, 48)
	a.request("POST", path+"/submit", Doc{"expectedRevision": 3}, 200, "")
	a.login("editor")
	published := a.request("POST", review, Doc{"action": "publish", "expectedRevision": 4}, 200, "")
	launch := a.request("GET", "/public/launches/"+str(published["launchSlug"]), nil, 200, "")
	if launch["photo"] != photo || launch["photoUpload"] != nil {
		t.Fatal("public launch must reference only the approved image", launch)
	}
	requireLaunchPhoto(t, a, anonymous, photo, "png", 96, 48)

	// P0 release deliberately suppresses launch media; the file endpoint
	// must respect the same release constraint as the public projection.
	a.app.Config.P0ReleaseMode = true
	getLaunchPhoto(t, a, anonymous, http.MethodGet, photo, 404)
	a.app.Config.P0ReleaseMode = false

	adminLaunchPath := "/admin/launches/" + submissionID
	a.request("PATCH", adminLaunchPath, Doc{"expectedRevision": 1, "photo": "/replacement.jpg"}, 200, "")
	getLaunchPhoto(t, a, anonymous, http.MethodGet, photo, 404)
	a.request("PATCH", adminLaunchPath, Doc{"expectedRevision": 2, "photo": photo}, 200, "")
	requireLaunchPhoto(t, a, anonymous, photo, "png", 96, 48)
	a.request("PATCH", adminLaunchPath, Doc{"expectedRevision": 3, "status": "archived"}, 200, "")
	getLaunchPhoto(t, a, anonymous, http.MethodGet, photo, 404)
}

func TestLaunchMediaReplacementRetentionAndRemoval(t *testing.T) {
	a := setupAPI(t)
	a.login("reader")
	input := validLaunch()
	input["photoUpload"] = launchPhotoDataURI("jpeg", profileImageFixture(t, "jpeg", 32, 64))
	draft := a.request("POST", launchPhotoAccountPath, input, 201, "")
	first := str(draft["photo"])
	path := launchPhotoAccountPath + "/" + str(draft["id"])
	original := requireLaunchPhoto(t, a, a.client, first, "jpeg", 32, 64)
	updated := a.request("PATCH", path, Doc{"expectedRevision": 1, "name": "Updated name", "photo": first}, 200, "")
	if updated["photo"] != first || !bytes.Equal(original, requireLaunchPhoto(t, a, a.client, first, "jpeg", 32, 64)) {
		t.Fatal("saving other fields modified the retained image")
	}
	replacement := launchPhotoDataURI("png", profileImageFixture(t, "png", 50, 40))
	a.request("PATCH", path, Doc{"expectedRevision": 1, "photoUpload": replacement}, 409, "")
	if !bytes.Equal(original, requireLaunchPhoto(t, a, a.client, first, "jpeg", 32, 64)) {
		t.Fatal("revision conflict modified the existing image")
	}
	updated = a.request("PATCH", path, Doc{"expectedRevision": 2, "photo": first, "photoUpload": replacement}, 200, "")
	second := str(updated["photo"])
	if second == first || updated["photoUpload"] != nil {
		t.Fatal("replacement should return a new URL, with no input bytes", updated)
	}
	getLaunchPhoto(t, a, a.client, http.MethodGet, first, 404)
	requireLaunchPhoto(t, a, a.client, second, "png", 50, 40)
	updated = a.request("PATCH", path, Doc{"expectedRevision": 3, "photo": "https://example.org/product.png"}, 200, "")
	if updated["photo"] != "https://example.org/product.png" {
		t.Fatal("existing external URL support changed", updated)
	}
	getLaunchPhoto(t, a, a.client, http.MethodGet, second, 404)
	updated = a.request("PATCH", path, Doc{"expectedRevision": 4, "photoUpload": replacement}, 200, "")
	third := str(updated["photo"])
	requireLaunchPhoto(t, a, a.client, third, "png", 50, 40)
	updated = a.request("PATCH", path, Doc{"expectedRevision": 5, "photo": ""}, 200, "")
	if updated["photo"] != "" {
		t.Fatal("explicit removal must clear the photo field", updated)
	}
	getLaunchPhoto(t, a, a.client, http.MethodGet, third, 404)
	var remaining int
	if err := a.store.Pool.QueryRow(context.Background(), "SELECT count(*) FROM creata_launch_media WHERE submission_id=$1", draft["id"]).Scan(&remaining); err != nil || remaining != 0 {
		t.Fatal("image removal must remove the stored bytes", remaining, err)
	}
}

func TestLaunchMediaInvalidInputPreservesDraft(t *testing.T) {
	a := setupAPI(t)
	pngData := profileImageFixture(t, "png", 16, 16)
	input := validLaunch()
	input["photoUpload"] = launchPhotoDataURI("png", pngData)
	a.request("POST", launchPhotoAccountPath, input, 401, "")
	a.login("reader")
	draft := a.request("POST", launchPhotoAccountPath, input, 201, "")
	photo := str(draft["photo"])
	path := launchPhotoAccountPath + "/" + str(draft["id"])
	original := requireLaunchPhoto(t, a, a.client, photo, "png", 16, 16)
	for _, test := range []struct {
		name   string
		upload any
		status int
	}{
		{"non-string", 12, 400},
		{"empty", "", 400},
		{"malformed", "data:image/png;base64,invalid", 400},
		{"incorrect MIME", launchPhotoDataURI("jpeg", pngData), 400},
		{"dimensions", launchPhotoDataURI("png", profileImageFixture(t, "png", 1601, 1)), 400},
		{"input size", launchPhotoDataURI("png", make([]byte, 768*1024+1)), 413},
	} {
		t.Run(test.name, func(t *testing.T) {
			a.request("PATCH", path, Doc{"expectedRevision": 1, "photoUpload": test.upload}, test.status, "")
		})
	}
	a.request("POST", launchPhotoAccountPath, Doc{"photo": photo}, 400, "")
	list := a.request("GET", launchPhotoAccountPath, nil, 200, "")
	items := array(list["items"])
	if len(items) != 1 || integer(object(items[0])["revision"]) != 1 || object(items[0])["photo"] != photo {
		t.Fatal("invalid inputs modified or added submissions", list)
	}
	if !bytes.Equal(original, requireLaunchPhoto(t, a, a.client, photo, "png", 16, 16)) {
		t.Fatal("invalid upload changed the stored image")
	}
}

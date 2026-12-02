package news

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
	"mime/multipart"
	"net/http"
	"strings"
	"testing"
)

const profileMediaPath = "/account/profile-media/"

func profileImageFixture(t *testing.T, format string, width, height int) []byte {
	t.Helper()
	img := image.NewGray(image.Rect(0, 0, width, height))
	img.SetGray(0, 0, color.Gray{Y: 255})
	var out bytes.Buffer
	var err error
	if format == "jpeg" {
		err = jpeg.Encode(&out, img, nil)
	} else {
		err = png.Encode(&out, img)
	}
	if err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

func uploadProfileFixture(t *testing.T, a *apiTest, slot string, data []byte, status int) Doc {
	t.Helper()
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	file, err := form.CreateFormFile("file", "profile.png")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = file.Write(data); err != nil {
		t.Fatal(err)
	}
	if err = form.Close(); err != nil {
		t.Fatal(err)
	}
	req, err := http.NewRequest(http.MethodPost, a.server.URL+base+profileMediaPath+slot, &body)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", form.FormDataContentType())
	if a.csrf != "" {
		req.Header.Set("X-CSRF-Token", a.csrf)
	}
	res, err := a.client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != status {
		t.Fatalf("upload %s: status %d wanted %d: %s", slot, res.StatusCode, status, raw)
	}
	var result Doc
	if err = json.Unmarshal(raw, &result); err != nil {
		t.Fatal(err)
	}
	return result
}

func readProfileFixture(t *testing.T, a *apiTest, path string, status int) ([]byte, http.Header) {
	t.Helper()
	response, err := a.client.Get(a.server.URL + path)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	data, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	if response.StatusCode != status {
		t.Fatalf("get %s: status %d wanted %d: %s", path, response.StatusCode, status, data)
	}
	return data, response.Header
}

func TestProfileMediaUploadReadReplaceAndRemove(t *testing.T) {
	a := setupAPI(t)
	a.login("reader")
	pngImage := profileImageFixture(t, "png", 64, 64)
	marker := []byte("private original metadata")
	owner := uploadProfileFixture(t, a, "avatar", append(pngImage, marker...), 200)
	avatarURL := str(owner["avatarUrl"])
	if !strings.HasPrefix(avatarURL, base+profileMediaPath+"avatar?v=") || owner["id"] != "dev-reader" {
		t.Fatal("upload did not return the owner with a versioned avatar URL", owner)
	}
	if owner["bannerUrl"] != nil {
		t.Fatal("avatar upload modified banner", owner)
	}
	raw, header := readProfileFixture(t, a, avatarURL, 200)
	if header.Get("Content-Type") != "image/png" || header.Get("X-Content-Type-Options") != "nosniff" || header.Get("Cache-Control") != "private, no-store" {
		t.Fatal("unsafe image response headers", header)
	}
	if _, format, err := image.Decode(bytes.NewReader(raw)); err != nil || format != "png" || bytes.Contains(raw, marker) {
		t.Fatal("expected a decoded and re-encoded PNG without trailing data", format, err)
	}
	owner = uploadProfileFixture(t, a, "banner", profileImageFixture(t, "jpeg", 320, 80), 200)
	bannerURL := str(owner["bannerUrl"])
	if owner["avatarUrl"] != avatarURL || !strings.HasPrefix(bannerURL, base+profileMediaPath+"banner?v=") {
		t.Fatal("banner upload modified avatar or returned invalid URL", owner)
	}
	_, header = readProfileFixture(t, a, bannerURL, 200)
	if header.Get("Content-Type") != "image/jpeg" {
		t.Fatal("JPEG MIME was not derived from the decoded image", header)
	}
	owner = uploadProfileFixture(t, a, "avatar", profileImageFixture(t, "jpeg", 80, 80), 200)
	replacement := str(owner["avatarUrl"])
	if replacement == avatarURL || owner["bannerUrl"] != bannerURL {
		t.Fatal("replacement did not version just the replaced slot", owner)
	}
	readProfileFixture(t, a, avatarURL, 404)
	readProfileFixture(t, a, replacement, 200)
	me := object(a.request("GET", "/auth/me", nil, 200, "")["user"])
	if me["avatarUrl"] != replacement || me["bannerUrl"] != bannerURL {
		t.Fatal("media URLs not persisted on the account", me)
	}
	owner = a.request("DELETE", profileMediaPath+"avatar", nil, 200, "")
	if owner["avatarUrl"] != nil || owner["bannerUrl"] != bannerURL {
		t.Fatal("removed avatar left a URL or modified banner", owner)
	}
	readProfileFixture(t, a, replacement, 404)
	readProfileFixture(t, a, base+profileMediaPath+"avatar", 404)
	readProfileFixture(t, a, bannerURL, 200)
	me = object(a.request("GET", "/auth/me", nil, 200, "")["user"])
	if me["avatarUrl"] != nil || me["bannerUrl"] != bannerURL {
		t.Fatal("avatar removal not persisted", me)
	}
}

func TestProfileMediaRequiresSessionCSRFAndOwner(t *testing.T) {
	a := setupAPI(t)
	pngImage := profileImageFixture(t, "png", 8, 8)
	readProfileFixture(t, a, base+profileMediaPath+"avatar", 401)
	uploadProfileFixture(t, a, "avatar", pngImage, 401)
	a.request("DELETE", profileMediaPath+"avatar", nil, 401, "")
	a.login("reader")
	csrf := a.csrf
	a.csrf = ""
	uploadProfileFixture(t, a, "avatar", pngImage, 403)
	a.request("DELETE", profileMediaPath+"avatar", nil, 403, "")
	a.csrf = csrf
	owner := uploadProfileFixture(t, a, "avatar", pngImage, 200)
	avatarURL := str(owner["avatarUrl"])
	a.login("admin")
	readProfileFixture(t, a, avatarURL, 404)
	other := uploadProfileFixture(t, a, "avatar", profileImageFixture(t, "jpeg", 16, 16), 200)
	if other["avatarUrl"] == avatarURL {
		t.Fatal("different accounts received the same media version")
	}
	readProfileFixture(t, a, avatarURL, 404)
	a.request("DELETE", profileMediaPath+"avatar", nil, 200, "")
	a.login("reader")
	readProfileFixture(t, a, avatarURL, 200)
	updated := a.request("PATCH", "/account", Doc{"avatarUrl": "https://example.com/external.png", "bannerUrl": "https://example.com/external-banner.png"}, 200, "")
	if updated["avatarUrl"] != avatarURL || updated["bannerUrl"] != nil {
		t.Fatal("account PATCH accepted arbitrary profile image URLs", updated)
	}
}

func TestProfileMediaInvalidUploadPreservesPreviousImage(t *testing.T) {
	a := setupAPI(t)
	a.login("reader")
	imageData := profileImageFixture(t, "png", 32, 32)
	owner := uploadProfileFixture(t, a, "avatar", imageData, 200)
	avatarURL := str(owner["avatarUrl"])
	for _, tc := range []struct {
		name   string
		data   []byte
		status int
	}{
		{"non-image", []byte("<svg xmlns='http://www.w3.org/2000/svg'/>"), 400},
		{"truncated PNG", imageData[:33], 400},
		{"oversized dimensions", profileImageFixture(t, "png", 2049, 1), 400},
		{"oversized input", append(imageData, make([]byte, 2<<20)...), 413},
	} {
		t.Run(tc.name, func(t *testing.T) {
			uploadProfileFixture(t, a, "avatar", tc.data, tc.status)
			me := object(a.request("GET", "/auth/me", nil, 200, "")["user"])
			if me["avatarUrl"] != avatarURL {
				t.Fatal("invalid upload changed the account media URL", me)
			}
			readProfileFixture(t, a, avatarURL, 200)
		})
	}
	uploadProfileFixture(t, a, "banner", profileImageFixture(t, "jpeg", 4096, 2049), 400)
	uploadProfileFixture(t, a, "banner", append(imageData, make([]byte, 5<<20)...), 413)
	uploadProfileFixture(t, a, "unknown", imageData, 404)
	a.request("POST", profileMediaPath+"avatar", Doc{"url": "https://example.com/image.jpg"}, 400, "")
}

func TestProfileMediaDeletedAccountCleansBytes(t *testing.T) {
	a := setupAPI(t)
	a.login("reader")
	uploadProfileFixture(t, a, "avatar", profileImageFixture(t, "png", 32, 32), 200)
	ctx := context.Background()
	if err := a.store.Write(ctx, func(tx *Tx) error { return tx.Delete(ctx, "user", "dev-reader") }); err != nil {
		t.Fatal(err)
	}
	var remaining int
	if err := a.store.Pool.QueryRow(ctx, "SELECT count(*) FROM creata_profile_media WHERE user_id=$1", "dev-reader").Scan(&remaining); err != nil {
		t.Fatal(err)
	}
	if remaining != 0 {
		t.Fatal("removed account left private image bytes behind", remaining)
	}
}

func TestProfileMediaRollbackOnFailedAccountWrite(t *testing.T) {
	a := setupAPI(t)
	a.login("reader")
	owner := uploadProfileFixture(t, a, "avatar", profileImageFixture(t, "png", 32, 32), 200)
	avatarURL := str(owner["avatarUrl"])
	original, _ := readProfileFixture(t, a, avatarURL, 200)
	_, err := a.store.Pool.Exec(context.Background(), `CREATE FUNCTION reject_profile_write() RETURNS trigger LANGUAGE plpgsql AS $$
	BEGIN IF NEW.kind='user' AND OLD.data->>'avatarUrl' IS DISTINCT FROM NEW.data->>'avatarUrl' THEN
		RAISE EXCEPTION 'profile persistence fixture';
	END IF; RETURN NEW; END $$;
	CREATE TRIGGER reject_profile BEFORE UPDATE ON creata_records FOR EACH ROW EXECUTE FUNCTION reject_profile_write()`)
	if err != nil {
		t.Fatal(err)
	}
	uploadProfileFixture(t, a, "avatar", profileImageFixture(t, "jpeg", 16, 16), 500)
	a.request("DELETE", profileMediaPath+"avatar", nil, 500, "")
	me := object(a.request("GET", "/auth/me", nil, 200, "")["user"])
	stored, _ := readProfileFixture(t, a, avatarURL, 200)
	if me["avatarUrl"] != avatarURL || !bytes.Equal(original, stored) {
		t.Fatal("failed account write modified the private profile image", me)
	}
}

func TestProfileMediaNormalizeOutputSize(t *testing.T) {
	limits := profileMediaLimits{field: "avatarUrl", maxBytes: 64, maxDimension: 64, maxPixels: 4096}
	_, _, err := normalizeProfileMedia(profileImageFixture(t, "jpeg", 32, 32), limits)
	apiErr, ok := err.(*apiError)
	if !ok || apiErr.status != 413 {
		t.Fatal("re-encoding exceeded storage limit without rejecting output", err)
	}
}

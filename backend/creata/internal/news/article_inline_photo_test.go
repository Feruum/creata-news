package news

import (
	"context"
	"encoding/json"
	"net/url"
	"strings"
	"testing"
)

func TestInlinePhotoRequiresReviewedLibraryAssetAndRoundTrips(t *testing.T) {
	a := setupAPI(t)
	ctx := context.Background()
	photo := Doc{"assetId": "library-photo", "url": "https://media.example.org/park.jpg", "caption": "City park", "credit": "Test photographer", "rights": "Permission for editorial use"}
	asset := clone(photo)
	delete(asset, "assetId")
	asset["id"], asset["mime"], asset["revision"], asset["needsRightsReview"] = "library-photo", "image/jpeg", 1, true
	if err := a.store.Write(ctx, func(tx *Tx) error { return tx.Put(ctx, "media", asset) }); err != nil {
		t.Fatal(err)
	}
	line := func(p Doc) string {
		raw, _ := json.Marshal(p)
		return "<!--creata-inline-photo:v1 " + string(raw) + "-->"
	}
	body := strings.Repeat("word ", 219) + "first\n\n" + line(photo)
	a.login("author")
	article := a.request("POST", "/admin/articles", validArticle(), 201, "")
	path := "/admin/articles/" + str(article["id"])
	patch := func(body string, status int) Doc {
		return a.request("PATCH", path, Doc{"expectedRevision": 1, "autosave": true, "body": localized(body)}, status, "")
	}
	patch(body, 400)
	a.login("admin")
	a.request("PATCH", "/admin/media/library-photo", Doc{"expectedRevision": 1, "confirmRights": true}, 200, "")
	a.login("author")
	missing := clone(photo)
	missing["assetId"] = "missing-photo"
	patch("Copy\n"+line(missing), 400)
	wrongCredit := clone(photo)
	wrongCredit["credit"] = "Different credit"
	patch("Copy\n"+line(wrongCredit), 400)
	saved := a.request("PATCH", path, Doc{"expectedRevision": 1, "autosave": true, "body": Doc{"ru": body, "kk": "Kazakh copy", "en": "English copy"}}, 200, "")
	if localize(saved["body"], "ru") != body || integer(saved["revision"]) != 2 {
		t.Fatalf("inline photo failed to survive autosave: %v", saved)
	}
	a.login("admin")
	a.request("PATCH", "/admin/media/library-photo", Doc{"expectedRevision": 2, "caption": "City park corrected", "credit": "Corrected photographer"}, 200, "")
	a.login("author")
	// Earlier article snapshots retain the validated attribution. It cannot
	// be reused as new metadata on another article or edited into a mismatch.
	newDraft := validArticle()
	newDraft["body"] = localized(body)
	a.request("POST", "/admin/articles", newDraft, 400, "")
	a.request("PATCH", path, Doc{"expectedRevision": 2, "autosave": true, "body": localized("Copy\n" + line(wrongCredit))}, 400, "")
	body = strings.Replace(body, "first", "edited", 1)
	saved = a.request("PATCH", path, Doc{"expectedRevision": 2, "autosave": true, "body": localized(body)}, 200, "")
	if localize(saved["body"], "ru") != body || localize(saved["body"], "en") != body || integer(saved["revision"]) != 3 {
		t.Fatalf("existing photo and its cross-language snapshot were not retained after library edit: %v", saved)
	}
	a.login("admin")
	for _, action := range []string{"approve", "publish"} {
		a.request("POST", path+"/actions", Doc{"expectedRevision": 3, "action": action}, 200, "")
	}
	public := a.request("GET", "/public/articles/"+str(article["slug"]), nil, 200, "")
	if localize(public["body"], "ru") != body {
		t.Fatal("published body lost photo placement")
	}
	archive := a.request("GET", "/public/articles?view=summary", nil, 200, "")
	read := object(object(array(archive["items"])[0])["readingMinutes"])
	if integer(read["ru"]) != 1 {
		t.Fatalf("photo metadata inflated reading time: %v", read)
	}
	search := a.request("GET", "/public/articles?q="+url.QueryEscape("Permission for editorial use"), nil, 200, "")
	if len(array(search["items"])) != 0 {
		t.Fatal("photo metadata leaked into article body search")
	}
	library := a.request("GET", "/admin/media?q=City%20park", nil, 200, "")
	if !boolean(object(array(library["items"])[0])["referenced"]) {
		t.Fatal("inline image is not protected as a referenced library asset")
	}
}

func TestTranslationKeepsInlinePhotoMetadataAndPlacement(t *testing.T) {
	line := "<!--creata-inline-photo:v1 {\"assetId\":\"image\",\"url\":\"/media/park.jpg\",\"caption\":\"Park\",\"credit\":\"Photographer\",\"rights\":\"Permission\"}-->"
	payload := Doc{"fields": Doc{"body": Doc{"text": "First\n" + line + "\nSecond", "targets": []any{"ru"}}}}
	valid := Doc{"body": Doc{"ru": "Первый\n" + line + "\nВторой"}}
	if err := validateArticleTranslation(payload, valid); err != nil {
		t.Fatal(err)
	}
	for _, body := range []string{"Первый\nВторой", line + "\nПервый\nВторой", "Первый\n" + strings.Replace(line, "Permission", "Translation", 1) + "\nВторой"} {
		if err := validateArticleTranslation(payload, Doc{"body": Doc{"ru": body}}); err == nil {
			t.Fatalf("translation removed, moved, or revised photo metadata: %s", body)
		}
	}
}

func TestTranslationHasSameProsePositionForInlinePhoto(t *testing.T) {
	line := "<!--creata-inline-photo:v1 {\"assetId\":\"image\",\"url\":\"/media/park.jpg\",\"caption\":\"Park\",\"credit\":\"Photographer\",\"rights\":\"Permission\"}-->"
	payload := Doc{"fields": Doc{"body": Doc{"text": "First\nSecond\n" + line + "\nThird", "targets": []any{"ru"}}}}
	valid := Doc{"body": Doc{"ru": "Первый\nВторой\n" + line + "\nТретий"}}
	if err := validateArticleTranslation(payload, valid); err != nil {
		t.Fatal(err)
	}
	moved := Doc{"body": Doc{"ru": "Первый\n" + line + "\nВторой\nТретий"}}
	if err := validateArticleTranslation(payload, moved); err == nil {
		t.Fatal("photo moved between paragraphs during translation")
	}
}

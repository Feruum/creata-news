package news

import (
	"context"
	"testing"
)

func TestHiddenStoryDevelopmentPreservesStoredArticle(t *testing.T) {
	a := setupAPI(t)
	a.login("admin")
	draft := validArticle()
	draft["actionGuide"] = Doc{"audience": localized("Students"), "steps": localized("Read the rules"), "sourceUrl": "https://example.org/rules"}
	draft["storyUpdates"] = []any{storyUpdate("notice", "2026-03-01T14:00:00Z")}
	article := a.request("POST", "/admin/articles", draft, 201, "")
	id := str(article["id"])
	path := "/admin/articles/" + id
	for _, action := range []string{"approve", "publish"} {
		a.request("POST", path+"/actions", Doc{"action": action, "expectedRevision": 1}, 200, "")
	}
	a.app.Config.StoryDevelopmentEnabled = false
	for _, response := range []Doc{
		a.request("GET", path, nil, 200, ""),
		a.request("GET", "/public/articles/"+str(article["slug"]), nil, 200, ""),
		a.request("PATCH", path, Doc{"expectedRevision": 1, "body": localized("Updated ordinary article"), "actionGuide": nil, "storyUpdates": []any{}}, 200, ""),
	} {
		if response["storyUpdates"] != nil || response["actionGuide"] != nil {
			t.Fatal("hidden story fields exposed", response)
		}
	}
	a.request("GET", "/admin/story-follow-ups", nil, 404, "")
	a.request("GET", path+"/follow-up", nil, 404, "")
	a.request("GET", "/account/followed-stories", nil, 404, "")
	stored, err := a.store.Get(context.Background(), "article", id)
	if err != nil || len(array(stored["storyUpdates"])) != 1 || stored["actionGuide"] == nil {
		t.Fatalf("a normal edit deleted paused story data: %v %v", stored, err)
	}
	a.app.Config.StoryDevelopmentEnabled = true
	visible := a.request("GET", path, nil, 200, "")
	if len(array(visible["storyUpdates"])) != 1 || visible["actionGuide"] == nil {
		t.Fatal("story data is not recoverable when enabled", visible)
	}
}

func TestStoryVisibilityProjectionDoesNotMutateOriginal(t *testing.T) {
	doc := Doc{"storyUpdates": []any{Doc{"id": "one"}}, "actionGuide": Doc{"audience": localized("Students")}, "title": localized("Headline")}
	server := &Server{}
	visible := server.visibleArticle(doc)
	if visible["storyUpdates"] != nil || visible["actionGuide"] != nil || visible["title"] == nil || doc["storyUpdates"] == nil || doc["actionGuide"] == nil {
		t.Fatal("story visibility is not a non-destructive response projection")
	}
	nested := server.visibleStoryResponse(Doc{"entries": []any{Doc{"article": doc}}})
	article := object(object(array(nested["entries"])[0])["article"])
	if article["storyUpdates"] != nil || article["actionGuide"] != nil || article["title"] == nil {
		t.Fatal("a frozen issue exposed hidden story content", nested)
	}
}

func TestIncompletePausedStoryExtrasDoNotBlockPublication(t *testing.T) {
	a := setupAPI(t)
	a.login("admin")
	draft := validArticle()
	draft["actionGuide"] = Doc{"audience": localized("Students"), "steps": localized(""), "sourceUrl": ""}
	article := a.request("POST", "/admin/articles", draft, 201, "")
	id := str(article["id"])
	path := "/admin/articles/" + id
	a.request("POST", path+"/actions", Doc{"action": "approve", "expectedRevision": 1}, 400, "")
	a.app.Config.StoryDevelopmentEnabled = false
	for _, action := range []string{"approve", "publish"} {
		a.request("POST", path+"/actions", Doc{"action": action, "expectedRevision": 1}, 200, "")
	}
	public := a.request("GET", "/public/articles/"+str(article["slug"]), nil, 200, "")
	if public["actionGuide"] != nil {
		t.Fatal("paused guide is visible in published response", public)
	}
	stored, err := a.store.Get(context.Background(), "publication", id)
	if err != nil || stored["actionGuide"] == nil {
		t.Fatalf("publication erased the paused guide: %v %v", stored, err)
	}
}

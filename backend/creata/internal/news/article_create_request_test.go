package news

import "testing"

func TestArticleCreateRequestIsIdempotentAndScoped(t *testing.T) {
	a := setupAPI(t)
	a.login("author")
	input := validArticle()
	input["clientRequestId"] = "batch-draft-1"
	first := a.request("POST", "/admin/articles", input, 201, "")
	second := a.request("POST", "/admin/articles", input, 201, "")
	if first["id"] != second["id"] {
		t.Fatal("retry created another article", first["id"], second["id"])
	}
	changed := clone(input)
	changed["body"] = localized("different content")
	a.request("POST", "/admin/articles", changed, 409, "")
	a.login("admin")
	other := a.request("POST", "/admin/articles", input, 201, "")
	if other["id"] == first["id"] {
		t.Fatal("request key leaked across actors")
	}
	input["clientRequestId"] = 123
	a.request("POST", "/admin/articles", input, 400, "")
}

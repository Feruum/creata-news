package news

import "testing"

func TestSourceTrustAndRegion(t *testing.T) {
	a := setupAPI(t)
	a.app.Config.P0ReleaseMode = true
	a.login("admin")
	path := "/admin/sources"
	input := Doc{"name": "Fixture", "url": "https://example.org/feed", "type": "rss", "locale": "ru", "intervalMinutes": 60, "region": " Алматы ", "trust": "trusted", "active": false}
	source := a.request("POST", path, input, 200, "")
	if source["region"] != "Алматы" || source["trust"] != "trusted" {
		t.Fatalf("metadata missing: %v", source)
	}
	path += "/" + str(source["id"])
	a.request("PATCH", path, Doc{"trust": "restricted", "active": true}, 400, "")
	a.request("PATCH", path, Doc{"trust": "invalid"}, 400, "")
	a.request("PATCH", path, Doc{"trust": "restricted", "active": false}, 200, "")
	a.request("POST", path+"/run", Doc{}, 403, "")
	a.request("POST", path+"/check", Doc{}, 403, "")
	a.login("editor")
	a.request("PATCH", path, Doc{"trust": "trusted"}, 403, "")
}

package news

import "testing"

func TestInterestsOnboardingPreference(t *testing.T) {
	u := Doc{"id": "reader", "topics": []any{"ai"}, "stage": "trying"}
	if err := updatePreferences(u, Doc{"interestsOnboarded": true}); err != nil || u["interestsOnboarded"] != true {
		t.Fatalf("onboarding completion not saved: %v, %v", u, err)
	}
	if u["stage"] != "trying" || !has(u["topics"], "ai") {
		t.Fatal("skipping onboarding must retain preferences", u)
	}
	for _, invalid := range []any{"true", nil, 1} {
		if err := updatePreferences(u, Doc{"interestsOnboarded": invalid}); err == nil {
			t.Fatalf("invalid completion flag accepted: %v", invalid)
		}
	}
	if err := updatePreferences(u, Doc{"name": "Edited"}); err != nil || u["interestsOnboarded"] != true {
		t.Fatal("unrelated settings must preserve onboarding completion", u)
	}
}

func TestInterestsOnboardingPersistsAcrossSignIn(t *testing.T) {
	a := setupAPI(t)
	a.login("reader")
	out := a.request("PATCH", "/account", Doc{"interestsOnboarded": true, "topics": []any{"ai", "startups"}, "stage": "building"}, 200, "")
	if out["interestsOnboarded"] != true || out["stage"] != "building" {
		t.Fatal("interests were not saved", out)
	}
	a.request("POST", "/auth/logout", nil, 200, "")
	a.login("reader")
	u := object(a.request("GET", "/auth/me", nil, 200, "")["user"])
	if u["interestsOnboarded"] != true || u["stage"] != "building" || len(array(u["topics"])) != 2 {
		t.Fatal("onboarding completion was lost", u)
	}
}

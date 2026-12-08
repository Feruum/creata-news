package news

import "testing"

func TestAPIArticleTranslationFillsMissingLanguages(t *testing.T) {
	a := setupAPI(t)
	a.login("admin")
	draft := validArticle()
	draft["title"] = Doc{"ru": "Новая лаборатория", "kk": "Редактор жазған тақырып", "en": ""}
	draft["body"] = Doc{"ru": "Оригинальный текст статьи.", "kk": "", "en": ""}
	draft["lead"] = localized("")
	article := a.request("POST", "/admin/articles", draft, 201, "")
	path := "/admin/articles/" + str(article["id"])
	request := Doc{"expectedRevision": 1, "sourceLocale": "ru"}
	a.request("POST", path+"/actions", Doc{"action": "approve", "expectedRevision": 1}, 400, "")
	a.request("POST", path+"/translate", Doc{"expectedRevision": 1, "sourceLocale": "fr"}, 400, "")
	a.request("POST", path+"/translate", Doc{"expectedRevision": 0, "sourceLocale": "ru"}, 409, "")
	queued := a.request("POST", path+"/translate", request, 200, "")
	jobID := str(queued["activeAIJobId"])
	if jobID == "" || integer(queued["revision"]) != 1 {
		t.Fatalf("translation must attach to the saved revision: %v", queued)
	}
	if again := a.request("POST", path+"/translate", request, 200, ""); str(again["activeAIJobId"]) != jobID {
		t.Fatal("duplicate translation created another job")
	}
	job := object(a.request("POST", "/internal/jobs/claim", Doc{"workerId": "translator", "kinds": []string{"translate"}}, 200, a.worker)["job"])
	if str(job["id"]) != jobID {
		t.Fatal("translation job was not claimable")
	}
	fields := object(object(job["payload"])["fields"])
	if len(fields) != 2 || hashJSON(fields["title"]) != hashJSON(Doc{"text": "Новая лаборатория", "targets": []string{"en"}}) || hashJSON(fields["body"]) != hashJSON(Doc{"text": "Оригинальный текст статьи.", "targets": []string{"kk", "en"}}) {
		t.Fatalf("unexpected missing translation fields: %v", fields)
	}
	jobPath := "/internal/jobs/" + jobID
	lease := job["leaseToken"]
	a.request("POST", jobPath+"/checkpoint", Doc{"leaseToken": lease, "phase": "translation", "status": "running"}, 200, a.worker)
	invalid := Doc{"title": Doc{"en": "New laboratory", "kk": "Unrequested replacement"}, "body": Doc{"kk": "Мақаланың түпнұсқасы.", "en": "Original article text."}}
	a.request("POST", jobPath+"/checkpoint", Doc{"leaseToken": lease, "phase": "translation", "status": "succeeded", "output": invalid}, 400, a.worker)
	result := Doc{"title": Doc{"en": "New laboratory"}, "body": Doc{"kk": "Мақаланың түпнұсқасы.", "en": "Original article text."}}
	a.request("POST", jobPath+"/checkpoint", Doc{"leaseToken": lease, "phase": "translation", "status": "succeeded", "output": result}, 200, a.worker)
	a.request("POST", jobPath+"/complete", Doc{"leaseToken": lease, "result": result}, 200, a.worker)
	a.request("POST", jobPath+"/complete", Doc{"leaseToken": lease, "result": result}, 200, a.worker)
	updated := a.request("GET", path, nil, 200, "")
	if integer(updated["revision"]) != 2 || str(updated["status"]) != "new" || str(updated["activeAIJobId"]) != "" || integer(updated["approvedRevision"]) != 0 {
		t.Fatalf("translation must save one unapproved draft revision: %v", updated)
	}
	if hashJSON(updated["title"]) != hashJSON(Doc{"ru": "Новая лаборатория", "kk": "Редактор жазған тақырып", "en": "New laboratory"}) || hashJSON(updated["body"]) != hashJSON(Doc{"ru": "Оригинальный текст статьи.", "kk": "Мақаланың түпнұсқасы.", "en": "Original article text."}) || hashJSON(updated["lead"]) != hashJSON(localized("")) {
		t.Fatalf("translation modified original or existing text: %v", updated)
	}
	a.request("POST", path+"/translate", Doc{"expectedRevision": 2, "sourceLocale": "ru"}, 400, "")
	a.request("POST", path+"/actions", Doc{"action": "approve", "expectedRevision": 2}, 200, "")
	changed := a.request("PATCH", path, Doc{"expectedRevision": 2,
		"title": Doc{"ru": "Обновили заголовок", "kk": "Редактор жазған тақырып", "en": "New laboratory"},
		"body":  Doc{"ru": "Новый оригинал.", "kk": "Ручная правка редактора.", "en": "Original article text."},
	}, 200, "")
	if hashJSON(changed["title"]) != hashJSON(Doc{"ru": "Обновили заголовок", "kk": "Редактор жазған тақырып", "en": ""}) || hashJSON(changed["body"]) != hashJSON(Doc{"ru": "Новый оригинал.", "kk": "Ручная правка редактора.", "en": ""}) {
		t.Fatalf("editing the source must invalidate only unchanged automatic translations: %v", changed)
	}
	a.request("POST", path+"/translate", Doc{"expectedRevision": 3, "sourceLocale": "ru"}, 200, "")
	job = object(a.request("POST", "/internal/jobs/claim", Doc{"workerId": "translator", "kinds": []string{"translate"}}, 200, a.worker)["job"])
	result = Doc{"title": Doc{"en": "Updated headline"}, "body": Doc{"en": "New original."}}
	jobPath = "/internal/jobs/" + str(job["id"])
	a.request("POST", jobPath+"/checkpoint", Doc{"leaseToken": job["leaseToken"], "phase": "translation", "status": "succeeded", "output": result}, 200, a.worker)
	a.request("POST", jobPath+"/complete", Doc{"leaseToken": job["leaseToken"], "result": result}, 200, a.worker)
	updated = a.request("GET", path, nil, 200, "")
	if str(object(updated["body"])["kk"]) != "Ручная правка редактора." || str(object(updated["body"])["en"]) != "New original." {
		t.Fatalf("refreshed automatic translation overwrote a human translation: %v", updated)
	}
}

func TestAPIArticleTranslationRetriesAndRespectsNewEdits(t *testing.T) {
	a := setupAPI(t)
	a.login("admin")
	draft := validArticle()
	draft["body"] = Doc{"ru": "", "kk": "", "en": "Source text"}
	article := a.request("POST", "/admin/articles", draft, 201, "")
	path := "/admin/articles/" + str(article["id"])
	request := Doc{"expectedRevision": 1, "sourceLocale": "en"}
	queued := a.request("POST", path+"/translate", request, 200, "")
	jobID := str(queued["activeAIJobId"])
	claim := func() Doc {
		return object(a.request("POST", "/internal/jobs/claim", Doc{"workerId": "translator", "kinds": []string{"translate"}}, 200, a.worker)["job"])
	}
	job := claim()
	a.request("POST", "/internal/jobs/"+jobID+"/fail", Doc{"leaseToken": job["leaseToken"], "notConfigured": true, "error": "AI not configured"}, 200, a.worker)
	retry := a.request("POST", path+"/translate", request, 200, "")
	if str(retry["activeAIJobId"]) != jobID {
		t.Fatal("retry discarded the original job")
	}
	job = claim()
	a.request("PATCH", path, Doc{"expectedRevision": 1, "autosave": true, "body": Doc{"ru": "Ручной перевод", "kk": "", "en": "Updated text"}}, 200, "")
	result := Doc{"body": Doc{"ru": "Старый текст", "kk": "Ескі мәтін"}}
	a.request("POST", "/internal/jobs/"+jobID+"/checkpoint", Doc{"leaseToken": job["leaseToken"], "phase": "translation", "status": "succeeded", "output": result}, 200, a.worker)
	a.request("POST", "/internal/jobs/"+jobID+"/complete", Doc{"leaseToken": job["leaseToken"], "result": result}, 409, a.worker)
	updated := a.request("GET", path, nil, 200, "")
	if integer(updated["revision"]) != 2 || str(object(updated["body"])["ru"]) != "Ручной перевод" || str(object(updated["body"])["en"]) != "Updated text" {
		t.Fatalf("stale translation changed editorial copy: %v", updated)
	}
}

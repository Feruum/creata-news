package news

import (
	"net/http"
	"strings"
	"unicode/utf8"
)

func (s *Server) bankClassification(w http.ResponseWriter, r *http.Request) error {
	u, err := s.require(r, true)
	if err != nil {
		return err
	}
	input, err := decode(r)
	if err != nil {
		return err
	}
	region, category := strings.TrimSpace(str(input["region"])), str(input["categoryId"])
	if region == "" || utf8.RuneCountInString(region) > 100 || category == "" || str(input["expectedUpdatedAt"]) == "" {
		return errStatus(400, "Choose a category, region and current story version")
	}
	var out Doc
	err = s.Store.Write(r.Context(), func(t *Tx) error {
		out, err = t.Get(r.Context(), "story", r.PathValue("id"))
		if err != nil {
			return err
		}
		if err = mergeAllowed(u, out, Doc{"categoryId": category}); err != nil {
			return err
		}
		version := str(out["updatedAt"])
		if version == "" {
			version = str(out["createdAt"])
		}
		if version != str(input["expectedUpdatedAt"]) {
			return errStatus(409, "Story changed; reload before editing")
		}
		if str(out["articleId"]) != "" || str(out["graphicId"]) != "" || str(out["mergedInto"]) != "" || len(array(out["linkedArticleIds"])) > 0 {
			return errStatus(409, "Story is already promoted or merged")
		}
		if _, err = t.Get(r.Context(), "category", category); err != nil {
			return errStatus(400, "Unknown classification category")
		}
		before := Doc{"categoryId": out["categoryId"], "region": out["region"]}
		out["categoryId"] = category
		out["region"] = region
		out["classificationSource"] = "manual"
		delete(out, "classificationInheritedFrom")
		out["updatedAt"] = now()
		if err = t.Put(r.Context(), "story", out); err != nil {
			return err
		}
		return t.Audit(r.Context(), u, "story.classification", str(out["id"]), Doc{"before": before, "after": Doc{"categoryId": category, "region": region}})
	})
	if err != nil {
		return err
	}
	respond(w, 200, out)
	return nil
}

package news

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"strconv"
	"strings"
)

const inlineArticlePhotoPrefix = "<!--creata-inline-photo:v1 "
const htmlArticleBodyMarker = "<!--creata-article-html:v1-->\n"

var inlinePhotoDataURL = regexp.MustCompile(`(?i)^data:image/(jpeg|png|webp|gif|avif);base64,[a-z0-9+/=]+$`)

func inlineArticlePhotoURL(raw string) bool {
	if strings.ContainsAny(raw, "\\\r\n\t\x00") {
		return false
	}
	if strings.HasPrefix(raw, "/") {
		return !strings.HasPrefix(raw, "//")
	}
	if inlinePhotoDataURL.MatchString(raw) {
		return true
	}
	_, err := parsePublicURL(raw)
	return err == nil
}

// Same standalone line format as the shared reader parser. HTML imports keep
// their independent format; ordinary Markdown image text is not a library ref.
func inlineArticlePhotoLayout(body string) []string {
	if strings.HasPrefix(body, htmlArticleBodyMarker) {
		return nil
	}
	var layout []string
	prose := 0
	for _, line := range strings.Split(body, "\n") {
		line = strings.TrimSuffix(line, "\r")
		if strings.HasPrefix(line, inlineArticlePhotoPrefix) {
			layout = append(layout, strconv.Itoa(prose), line)
			prose = 0
		} else if strings.TrimSpace(line) != "" {
			prose++
		}
	}
	if len(layout) > 0 {
		layout = append(layout, strconv.Itoa(prose))
	}
	return layout
}

func validateInlinePhotoAssets(t *Tx, ctx context.Context, article Doc) error {
	verified := map[string]Doc{}
	// Prior saved body lines are immutable attribution snapshots, just like
	// a saved cover. A library caption correction must not block an unrelated
	// article edit. New or changed lines must still match the current asset.
	var priorMarkers map[string]bool
	for _, lang := range []string{"ru", "kk", "en"} {
		layout := inlineArticlePhotoLayout(str(object(article["body"])[lang]))
		for index := 1; index < len(layout); index += 2 {
			line := layout[index]
			invalid := errStatus(400, "Choose a rights-reviewed photo from the media library")
			if !strings.HasSuffix(line, "-->") {
				return invalid
			}
			var photo map[string]*string
			err := json.Unmarshal([]byte(line[len(inlineArticlePhotoPrefix):len(line)-3]), &photo)
			if err != nil || len(photo) != 5 {
				return invalid
			}
			for _, field := range []string{"assetId", "url", "caption", "credit", "rights"} {
				if photo[field] == nil || (field != "caption" && strings.TrimSpace(*photo[field]) == "") {
					return invalid
				}
			}
			assetID := *photo["assetId"]
			asset, exists := verified[assetID]
			if !exists {
				asset, err = t.Get(ctx, "media", assetID)
				if err != nil {
					var apiErr *apiError
					if errors.As(err, &apiErr) && apiErr.status == 404 {
						return invalid
					}
					return err
				}
				verified[assetID] = asset
			}
			if !inlineArticlePhotoURL(*photo["url"]) || *photo["url"] != str(asset["url"]) || !strings.HasPrefix(str(asset["mime"]), "image/") || boolean(asset["needsRightsReview"]) {
				return invalid
			}
			if priorMarkers == nil {
				priorMarkers = map[string]bool{}
				prior, err := t.Get(ctx, "article", str(article["id"]))
				if err != nil {
					var apiErr *apiError
					if !errors.As(err, &apiErr) || apiErr.status != 404 {
						return err
					}
				} else {
					for _, priorLang := range []string{"ru", "kk", "en"} {
						priorLayout := inlineArticlePhotoLayout(str(object(prior["body"])[priorLang]))
						for j := 1; j < len(priorLayout); j += 2 {
							priorMarkers[priorLayout[j]] = true
						}
					}
				}
			}
			if !priorMarkers[line] {
				for _, field := range []string{"caption", "credit", "rights"} {
					if *photo[field] != str(asset[field]) {
						return invalid
					}
				}
			}
		}
	}
	return nil
}

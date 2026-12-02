package news

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"regexp"
)

var articleCreateRequestPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,100}$`)

// Request keys are scoped to the submitting user and kept separately from the
// article, so they never become part of public snapshots or revision content.
func articleCreateRequest(user, input Doc) (key, fingerprint string, err error) {
	raw, exists := input["clientRequestId"]
	if !exists {
		return "", "", nil
	}
	requestID, ok := raw.(string)
	if !ok || !articleCreateRequestPattern.MatchString(requestID) {
		return "", "", errStatus(400, "Invalid article client request ID")
	}
	keyHash := sha256.Sum256([]byte(str(user["id"]) + "\x00" + requestID))
	payload, err := json.Marshal(input)
	if err != nil {
		return "", "", err
	}
	contentHash := sha256.Sum256(payload)
	return hex.EncodeToString(keyHash[:]), hex.EncodeToString(contentHash[:]), nil
}

func (t *Tx) replayArticleCreation(ctx context.Context, user Doc, key, fingerprint string) (Doc, error) {
	if key == "" {
		return nil, nil
	}
	receipt, err := t.Get(ctx, "article_create_request", key)
	if err != nil {
		var missing *apiError
		if errors.As(err, &missing) && missing.status == 404 {
			return nil, nil
		}
		return nil, err
	}
	if str(receipt["fingerprint"]) != fingerprint {
		return nil, errStatus(409, "Article client request ID has already been used for different content")
	}
	article, err := t.Get(ctx, "article", str(receipt["articleId"]))
	if err != nil {
		return nil, err
	}
	if !canEdit(user, article) {
		return nil, errStatus(403, "Article access denied")
	}
	return article, nil
}

package news

import (
	"context"
	"encoding/base64"
	"errors"
	"net/http"
	"net/url"
	"path"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
)

const (
	launchMediaPath     = base + "/launch-media"
	launchPhotoMaxInput = 768 << 10
)

type launchPhotoUpload struct {
	bytes   []byte
	mime    string
	version string
}

func decodeLaunchPhotoUpload(input Doc) (*launchPhotoUpload, error) {
	value, present := input["photoUpload"]
	if !present {
		return nil, nil
	}
	raw, ok := value.(string)
	if !ok {
		return nil, errStatus(400, "Expected a JPEG or PNG image upload")
	}
	header, encoded, ok := strings.Cut(raw, ",")
	if !ok || (header != "data:image/jpeg;base64" && header != "data:image/png;base64") || encoded == "" {
		return nil, errStatus(400, "Expected a JPEG or PNG image upload")
	}
	// Cap the input before allocating the decoded buffer, as well as after
	// decoding. The shared image normalizer separately bounds pixel allocation
	// and the size of the re-encoded bytes.
	if len(encoded) > base64.StdEncoding.EncodedLen(launchPhotoMaxInput) {
		return nil, errStatus(413, "Launch photo too large")
	}
	data, err := base64.StdEncoding.Strict().DecodeString(encoded)
	if err != nil {
		return nil, errStatus(400, "Invalid image upload")
	}
	if len(data) > launchPhotoMaxInput {
		return nil, errStatus(413, "Launch photo too large")
	}
	limits := profileMediaLimits{field: "photo", maxBytes: 2 << 20, maxDimension: 1600, maxPixels: 2560000}
	data, mime, err := normalizeProfileMedia(data, limits)
	if err != nil {
		var invalid *apiError
		if errors.As(err, &invalid) {
			return nil, errStatus(invalid.status, strings.ReplaceAll(invalid.message, "Profile image", "Launch photo"))
		}
		return nil, err
	}
	if header != "data:"+mime+";base64" {
		return nil, errStatus(400, "Image file type does not match the upload")
	}
	return &launchPhotoUpload{bytes: data, mime: mime, version: id()}, nil
}

func launchMediaURL(submissionID, version string) string {
	return launchMediaPath + "/" + submissionID + "?v=" + version
}

func isLaunchMediaReference(photo string) bool {
	u, err := url.Parse(strings.TrimSpace(photo))
	if err != nil {
		return false
	}
	p := path.Clean(u.Path)
	return p == launchMediaPath || strings.HasPrefix(p, launchMediaPath+"/")
}

// Run in the same write transaction as the submission save. The submission
// record already exists at this point to satisfy the media foreign key.
func saveLaunchMedia(ctx context.Context, t *Tx, submission Doc, previousPhoto string, upload *launchPhotoUpload) error {
	submissionID := str(submission["id"])
	if upload != nil {
		_, err := t.Exec(ctx, `INSERT INTO creata_launch_media(submission_id,bytes,mime,version) VALUES($1,$2,$3,$4)
			ON CONFLICT(submission_id) DO UPDATE SET bytes=excluded.bytes,mime=excluded.mime,version=excluded.version`,
			submissionID, upload.bytes, upload.mime, upload.version)
		return err
	}
	photo := str(submission["photo"])
	if isLaunchMediaReference(photo) {
		// A founder may keep an existing upload, but may not attach a managed
		// image from another submission or resurrect a replaced version.
		if photo != previousPhoto {
			return errStatus(400, "Choose an image file for this launch")
		}
		var version string
		err := t.QueryRow(ctx, "SELECT version FROM creata_launch_media WHERE submission_id=$1", submissionID).Scan(&version)
		if errors.Is(err, pgx.ErrNoRows) {
			return errStatus(400, "Choose an image file for this launch")
		}
		if err != nil {
			return err
		}
		if photo != launchMediaURL(submissionID, version) {
			return errStatus(400, "Choose an image file for this launch")
		}
		return nil
	}
	_, err := t.Exec(ctx, "DELETE FROM creata_launch_media WHERE submission_id=$1", submissionID)
	return err
}

func (s *Server) getLaunchMedia(w http.ResponseWriter, r *http.Request) error {
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Add("Vary", "Cookie")
	submissionID := r.PathValue("id")
	versions := r.URL.Query()["v"]
	if len(versions) != 1 || versions[0] == "" {
		return errStatus(404, "Launch photo not found")
	}
	version := versions[0]
	photo := launchMediaURL(submissionID, version)
	sessionHash := ""
	if cookie, err := r.Cookie("creata_session"); err == nil {
		sessionHash = hash(cookie.Value)
	}
	var data []byte
	var mime string
	// Evaluate the current submission, version, publication and viewer in a
	// single snapshot. An archived launch or changed photo stops being public
	// without leaving an independently cached or published copy behind.
	err := s.Store.Pool.QueryRow(r.Context(), `
		SELECT media.bytes, media.mime
		FROM creata_launch_media media
		JOIN creata_records submission ON submission.kind='launch_submission' AND submission.id=media.submission_id
		LEFT JOIN creata_records launch ON launch.kind='launch' AND launch.id=submission.id
		LEFT JOIN creata_sessions signed_in ON signed_in.token_hash=$4 AND signed_in.expires_at>now()
		LEFT JOIN creata_records actor ON actor.kind='user' AND actor.id=signed_in.user_id
		WHERE media.submission_id=$1 AND media.version=$2 AND submission.data->>'photo'=$3
			AND (
				($5 AND submission.data->>'status'='published' AND launch.data->>'status'='published' AND launch.data->>'photo'=$3)
				OR actor.id=submission.data->>'ownerId'
				OR (submission.data->>'status'='in_review'
					AND jsonb_typeof(actor.data->'roles')='array'
					AND actor.data->'roles' ?| ARRAY['editor','chief_editor','admin'])
			)`, submissionID, version, photo, sessionHash, !s.Config.p0Release()).Scan(&data, &mime)
	if errors.Is(err, pgx.ErrNoRows) {
		return errStatus(404, "Launch photo not found")
	}
	if err != nil {
		return err
	}
	w.Header().Set("Content-Type", mime)
	w.Header().Set("Content-Length", strconv.Itoa(len(data)))
	w.WriteHeader(http.StatusOK)
	if r.Method != http.MethodHead {
		_, _ = w.Write(data)
	}
	return nil
}

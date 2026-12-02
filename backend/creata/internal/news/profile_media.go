package news

import (
	"bytes"
	"errors"
	"image"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"strconv"

	"github.com/jackc/pgx/v5"
)

type profileMediaLimits struct {
	field                  string
	maxBytes, maxDimension int
	maxPixels              int64
}

func profileMediaSlot(slot string) (profileMediaLimits, error) {
	switch slot {
	case "avatar":
		return profileMediaLimits{"avatarUrl", 2 << 20, 2048, 4194304}, nil
	case "banner":
		return profileMediaLimits{"bannerUrl", 5 << 20, 4096, 8388608}, nil
	default:
		return profileMediaLimits{}, errStatus(404, "Profile media slot not found")
	}
}

func (s *Server) profileMediaRoutes() {
	const path = base + "/account/profile-media/{slot}"
	s.handle("GET "+path, s.getProfileMedia)
	s.handle("POST "+path, s.mutateProfileMedia)
	s.handle("DELETE "+path, s.mutateProfileMedia)
}

func profileMediaHeaders(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Add("Vary", "Cookie")
}

func (s *Server) getProfileMedia(w http.ResponseWriter, r *http.Request) error {
	profileMediaHeaders(w)
	u, err := s.require(r, false)
	if err != nil {
		return err
	}
	slot := r.PathValue("slot")
	if _, err := profileMediaSlot(slot); err != nil {
		return err
	}
	var data []byte
	var mime string
	version := r.URL.Query().Get("v")
	if r.URL.Query().Has("v") && version == "" {
		return errStatus(404, "Profile image not found")
	}
	err = s.Store.Pool.QueryRow(r.Context(), `SELECT bytes,mime FROM creata_profile_media
		WHERE user_id=$1 AND slot=$2 AND ($3='' OR version=$3)`, u["id"], slot, version).Scan(&data, &mime)
	if errors.Is(err, pgx.ErrNoRows) {
		return errStatus(404, "Profile image not found")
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

func (s *Server) mutateProfileMedia(w http.ResponseWriter, r *http.Request) error {
	profileMediaHeaders(w)
	u, err := s.require(r, false)
	if err != nil {
		return err
	}
	slot := r.PathValue("slot")
	limits, err := profileMediaSlot(slot)
	if err != nil {
		return err
	}
	var data []byte
	var mime string
	if r.Method == http.MethodPost {
		data, mime, err = readProfileMedia(w, r, limits)
		if err != nil {
			return err
		}
	}
	var out Doc
	ctx := r.Context()
	err = s.Store.Write(ctx, func(t *Tx) error {
		var e error
		out, e = t.Get(ctx, "user", str(u["id"]))
		if e != nil {
			return e
		}
		if r.Method == http.MethodDelete {
			if _, e = t.Exec(ctx, "DELETE FROM creata_profile_media WHERE user_id=$1 AND slot=$2", u["id"], slot); e != nil {
				return e
			}
			delete(out, limits.field)
		} else {
			version := id()
			if _, e = t.Exec(ctx, `INSERT INTO creata_profile_media(user_id,slot,bytes,mime,version) VALUES($1,$2,$3,$4,$5)
				ON CONFLICT(user_id,slot) DO UPDATE SET bytes=excluded.bytes,mime=excluded.mime,version=excluded.version`, u["id"], slot, data, mime, version); e != nil {
				return e
			}
			out[limits.field] = base + "/account/profile-media/" + slot + "?v=" + version
		}
		return t.Put(ctx, "user", out)
	})
	if err != nil {
		return err
	}
	respond(w, http.StatusOK, safeUser(out))
	return nil
}

func readProfileMedia(w http.ResponseWriter, r *http.Request, limits profileMediaLimits) ([]byte, string, error) {
	// Bound multipart overhead as well as the file itself; do not spill an
	// unvalidated upload to disk or accept form fields containing URLs.
	r.Body = http.MaxBytesReader(w, r.Body, int64(limits.maxBytes)+(64<<10))
	form, err := r.MultipartReader()
	if err != nil {
		return nil, "", errStatus(400, "Expected multipart image file")
	}
	part, err := form.NextPart()
	if err != nil {
		return nil, "", profileMediaReadError(err)
	}
	if part.FormName() != "file" || part.FileName() == "" {
		return nil, "", errStatus(400, "Expected multipart image file")
	}
	data, err := io.ReadAll(io.LimitReader(part, int64(limits.maxBytes)+1))
	if err != nil {
		return nil, "", profileMediaReadError(err)
	}
	if len(data) > limits.maxBytes {
		return nil, "", errStatus(413, "Profile image too large")
	}
	// Require exactly one completed file part so partially parsed requests
	// cannot modify the account.
	if _, err = form.NextPart(); err != io.EOF {
		if err != nil {
			return nil, "", profileMediaReadError(err)
		}
		return nil, "", errStatus(400, "Expected exactly one image file")
	}
	return normalizeProfileMedia(data, limits)
}

func profileMediaReadError(err error) error {
	var tooLarge *http.MaxBytesError
	if errors.As(err, &tooLarge) {
		return errStatus(413, "Profile image too large")
	}
	return errStatus(400, "Invalid multipart image file")
}

var errProfileMediaTooLarge = errors.New("encoded profile image too large")

type profileMediaBuffer struct {
	buffer bytes.Buffer
	limit  int
}

func (b *profileMediaBuffer) Write(p []byte) (int, error) {
	if len(p) > b.limit-b.buffer.Len() {
		return 0, errProfileMediaTooLarge
	}
	return b.buffer.Write(p)
}

func normalizeProfileMedia(data []byte, limits profileMediaLimits) ([]byte, string, error) {
	config, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || (format != "jpeg" && format != "png") {
		return nil, "", errStatus(400, "Only valid JPEG or PNG images are accepted")
	}
	// Check decoded dimensions before allocating the pixel buffer.
	if config.Width <= 0 || config.Height <= 0 || config.Width > limits.maxDimension || config.Height > limits.maxDimension ||
		int64(config.Width)*int64(config.Height) > limits.maxPixels {
		return nil, "", errStatus(400, "Profile image dimensions too large")
	}
	img, decodedFormat, err := image.Decode(bytes.NewReader(data))
	if err != nil || decodedFormat != format || img.Bounds().Dx() != config.Width || img.Bounds().Dy() != config.Height {
		return nil, "", errStatus(400, "Invalid image file")
	}
	// Re-encoding discards metadata, trailing bytes, and user-controlled MIME
	// types. Bound the result too, since compressed inputs can expand on
	// re-encoding.
	out := profileMediaBuffer{limit: limits.maxBytes}
	if format == "jpeg" {
		err = jpeg.Encode(&out, img, &jpeg.Options{Quality: 90})
	} else {
		err = png.Encode(&out, img)
	}
	if errors.Is(err, errProfileMediaTooLarge) {
		return nil, "", errStatus(413, "Profile image too large")
	}
	if err != nil {
		return nil, "", errStatus(400, "Invalid image file")
	}
	return out.buffer.Bytes(), "image/" + format, nil
}

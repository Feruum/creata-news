package news

import (
	"context"
	"net/http"
	"reflect"
	"strings"
	"time"
)

func (s *Server) publicRoutes() {
	s.handle("GET "+base+"/public/popular", s.popularPublic)
	s.handle("GET "+base+"/public/articles", s.catalogResponse(s.articlesPublic))
	s.handle("GET "+base+"/public/articles/{slug}", s.catalogResponse(s.articlePublic))
	s.handle("GET "+base+"/public/regions", s.catalogResponse(s.regionsPublic))
	for path, kind := range map[string]string{"categories": "category", "authors": "author", "opportunities": "opportunity"} {
		p, k := path, kind
		s.handle("GET "+base+"/public/"+p, func(w http.ResponseWriter, r *http.Request) error {
			if k == "opportunity" {
				return s.opportunitiesPublic(w, r)
			}
			return s.listResponse(w, r, k)
		})
		if k != "category" {
			s.handle("GET "+base+"/public/"+p+"/{id}", func(w http.ResponseWriter, r *http.Request) error {
				d, e := s.Store.Get(r.Context(), k, r.PathValue("id"))
				if e != nil {
					return e
				}
				if k == "opportunity" {
					at := time.Now()
					if str(d["status"]) != "approved" || (s.Config.p0Release() && !activeOpportunity(d, at)) {
						return errStatus(404, "Opportunity not found")
					}
					w.Header().Set("Cache-Control", "no-store")
					d = publicOpportunity(d, at)
				}
				respond(w, 200, d)
				return nil
			})
		}
	}
	s.handle("POST "+base+"/public/events", s.event)
	s.handle("POST "+base+"/public/opportunities/{id}/outbound", s.opportunityOutbound)
}
func (s *Server) decorate(ctx context.Context, a Doc) Doc {
	c := s.visibleArticle(a)
	if au, e := s.Store.Get(ctx, "author", str(a["authorId"])); e == nil {
		c["author"] = au
	}
	return c
}
func (s *Server) opportunitiesPublic(w http.ResponseWriter, r *http.Request) error {
	q := r.URL.Query()
	var ids []string
	if raw := q.Get("ids"); raw != "" {
		ids = strings.Split(raw, ",")
		if len(ids) > 100 {
			return errStatus(400, "Choose at most 100 opportunity IDs")
		}
	}
	items, e := s.Store.publicOpportunityCandidates(r.Context(), ids)
	if e != nil {
		return e
	}
	out := []Doc{}
	now := time.Now()
	for _, o := range items {
		if str(o["status"]) != "approved" || !parseTime(o["deadline"]).After(now) || (s.Config.p0Release() && !activeOpportunity(o, now)) {
			continue
		}
		if q.Get("type") != "" && str(o["type"]) != q.Get("type") {
			continue
		}
		if q.Get("category") != "" && str(o["categoryId"]) != q.Get("category") {
			continue
		}
		if search := strings.ToLower(q.Get("q")); search != "" && !strings.Contains(strings.ToLower(localize(o["title"], locale(q.Get("locale")))+" "+str(o["organization"])), search) {
			continue
		}
		out = append(out, publicOpportunity(o, now))
	}
	w.Header().Set("Cache-Control", "no-store")
	respond(w, 200, Doc{"items": out, "total": len(out)})
	return nil
}
func (s *Server) event(w http.ResponseWriter, r *http.Request) error {
	d, e := decode(r)
	if e != nil {
		return e
	}
	if version, present := d["schemaVersion"]; present {
		if number(version) == 2 {
			return s.readerViewEvent(w, r, d)
		}
		if number(version) != 1 {
			return errStatus(400, "Unsupported analytics schema version")
		}
	}
	kind := str(d["type"])
	if !has([]string{"view", "save", "opportunity_click"}, kind) || str(d["targetId"]) == "" {
		return errStatus(400, "Invalid analytics event")
	}
	targetKind := "publication"
	if kind == "opportunity_click" {
		targetKind = "opportunity"
	}
	if _, e = s.Store.Get(r.Context(), targetKind, str(d["targetId"])); e != nil {
		return errStatus(404, "Public target not found")
	}
	eventID := str(d["eventId"])
	if eventID == "" {
		eventID = id()
	}
	u, e := s.user(r)
	if e != nil {
		return e
	}
	uid := ""
	if u != nil {
		uid = str(u["id"])
	}
	_, e = s.Store.Pool.Exec(r.Context(), "INSERT INTO creata_events(id,kind,target_id,user_id) VALUES($1,$2,$3,NULLIF($4,'')) ON CONFLICT DO NOTHING", hash(kind+":"+eventID), kind, d["targetId"], uid)
	if e != nil {
		return e
	}
	respond(w, 200, Doc{"ok": true})
	return nil
}
func (s *Server) account(w http.ResponseWriter, r *http.Request) error {
	u, e := s.require(r, false)
	if e != nil {
		return e
	}
	d, e := decode(r)
	if e != nil {
		return e
	}
	var out Doc
	e = s.Store.Write(r.Context(), func(t *Tx) error {
		out, e = t.Get(r.Context(), "user", str(u["id"]))
		if e != nil {
			return e
		}
		if s.Config.p0Release() {
			for _, key := range []string{"frequency", "paused"} {
				if value, exists := d[key]; exists && !reflect.DeepEqual(value, out[key]) {
					return errStatus(403, "Personal digest delivery is disabled")
				}
			}
		}
		if e = updatePreferences(out, d); e != nil {
			return e
		}
		return t.Put(r.Context(), "user", out)
	})
	if e != nil {
		return e
	}
	respond(w, 200, safeUser(out))
	return nil
}
func updatePreferences(u, d Doc) error {
	for _, k := range []string{"locale", "stage", "topics", "frequency", "paused", "name", "adminTheme", "interestsOnboarded"} {
		if v, ok := d[k]; ok {
			switch k {
			case "paused":
				if _, ok := v.(bool); !ok {
					return errStatus(400, "paused must be a boolean")
				}
			case "interestsOnboarded":
				if _, ok := v.(bool); !ok {
					return errStatus(400, "interestsOnboarded must be a boolean")
				}
			case "locale":
				if !has([]string{"ru", "kk", "en"}, str(v)) {
					return errStatus(400, "Unsupported locale")
				}
			case "adminTheme":
				if !has([]string{"light", "dark", "cats"}, str(v)) {
					return errStatus(400, "Unsupported admin theme")
				}
			case "stage":
				if !has([]string{"exploring", "trying", "building"}, str(v)) {
					return errStatus(400, "Invalid stage")
				}
			case "frequency":
				if !has([]string{"daily", "weekly"}, str(v)) {
					return errStatus(400, "Invalid frequency")
				}
			case "topics":
				if len(array(v)) > 12 {
					return errStatus(400, "Choose up to 12 topics")
				}
			case "name":
				if len(str(v)) > 200 {
					return errStatus(400, "Name is too long")
				}
			}
			u[k] = v
		}
	}
	u["updatedAt"] = now()
	return nil
}
func (s *Server) savedList(w http.ResponseWriter, r *http.Request) error {
	u, e := s.require(r, false)
	if e != nil {
		return e
	}
	items, e := s.Store.List(r.Context(), "save")
	if e != nil {
		return e
	}
	arts, opps, unavailable := []Doc{}, []Doc{}, []Doc{}
	for _, v := range items {
		if str(v["userId"]) != str(u["id"]) {
			continue
		}
		kind := "publication"
		if str(v["kind"]) == "opportunity" {
			kind = "opportunity"
		}
		d, e := s.Store.Get(r.Context(), kind, str(v["targetId"]))
		if e != nil {
			if kind == "opportunity" && s.Config.p0Release() {
				unavailable = append(unavailable, Doc{"id": v["targetId"], "status": "unavailable"})
			}
			continue
		}
		if kind == "publication" {
			arts = append(arts, s.decorate(r.Context(), publicArticle(d)))
		} else if str(d["status"]) == "approved" && (!s.Config.p0Release() || activeOpportunity(d, time.Now())) {
			opps = append(opps, publicOpportunity(d, time.Now()))
		} else if s.Config.p0Release() {
			unavailable = append(unavailable, Doc{"id": v["targetId"], "status": "unavailable"})
		}
	}
	respond(w, 200, Doc{"articles": arts, "opportunities": opps, "unavailableOpportunities": unavailable})
	return nil
}
func (s *Server) savedMutation(w http.ResponseWriter, r *http.Request) error {
	u, e := s.require(r, false)
	if e != nil {
		return e
	}
	kind := r.PathValue("kind")
	if kind != "article" && kind != "opportunity" {
		return errStatus(400, "Invalid saved type")
	}
	if kind == "opportunity" && r.Method == "POST" && r.ContentLength != 0 {
		input, err := decode(r)
		if err != nil {
			return err
		}
		if len(input) > 0 {
			key := str(u["id"]) + ":" + kind + ":" + r.PathValue("id")
			if err = s.confirmedOpportunitySave(r, u, input, key); err != nil {
				return err
			}
			respond(w, 200, Doc{"ok": true})
			return nil
		}
	}
	recordKind := "publication"
	if kind == "opportunity" {
		recordKind = kind
	}
	if r.Method != "DELETE" {
		if _, e = s.Store.Get(r.Context(), recordKind, r.PathValue("id")); e != nil {
			return e
		}
	}
	key := str(u["id"]) + ":" + kind + ":" + r.PathValue("id")
	e = s.Store.Write(r.Context(), func(t *Tx) error {
		if r.Method == "DELETE" {
			return t.Delete(r.Context(), "save", key)
		}
		if kind == "opportunity" && s.Config.p0Release() {
			o, err := t.Get(r.Context(), "opportunity", r.PathValue("id"))
			if err != nil {
				return err
			}
			if !activeOpportunity(o, time.Now()) {
				return errStatus(409, "Opportunity is not currently verified")
			}
		}
		return t.Put(r.Context(), "save", Doc{"id": key, "userId": u["id"], "kind": kind, "targetId": r.PathValue("id"), "createdAt": now()})
	})
	if e != nil {
		return e
	}
	respond(w, 200, Doc{"ok": true})
	return nil
}
func (s *Server) telegramLink(w http.ResponseWriter, r *http.Request) error {
	u, e := s.require(r, false)
	if e != nil {
		return e
	}
	if s.Config.p0Release() {
		return errStatus(403, "Personal Telegram delivery is disabled")
	}
	if s.Config.BotUsername == "" {
		return errStatus(503, "Telegram bot is not configured")
	}
	token := id() + id()
	expires := time.Now().Add(10 * time.Minute).UTC().Format(time.RFC3339)
	e = s.Store.Write(r.Context(), func(t *Tx) error {
		return t.Put(r.Context(), "telegram_link", Doc{"id": hash(token), "userId": u["id"], "expiresAt": expires})
	})
	if e != nil {
		return e
	}
	respond(w, 200, Doc{"url": "https://t.me/" + s.Config.BotUsername + "?start=link_" + token, "expiresAt": expires})
	return nil
}

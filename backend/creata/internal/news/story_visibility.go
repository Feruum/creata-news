package news

import "net/http"

// The timeline and action guide are paused without deleting their stored data.
func withoutStoryExtras(article Doc) Doc {
	visible := clone(article)
	delete(visible, "actionGuide")
	delete(visible, "storyUpdates")
	return visible
}

func (s *Server) visibleArticle(article Doc) Doc {
	if s.Config.StoryDevelopmentEnabled {
		return clone(article)
	}
	return withoutStoryExtras(article)
}

func (s *Server) hideStoryInput(input Doc) {
	if !s.Config.StoryDevelopmentEnabled {
		// Ignore fields from older editors, including explicit empty arrays and null.
		delete(input, "actionGuide")
		delete(input, "storyUpdates")
	}
}

// Newspapers and digests contain frozen article documents inside their own payloads.
// Keep those snapshots intact in storage, but hide the paused fields from the response.
func (s *Server) visibleStoryResponse(response Doc) Doc {
	if s.Config.StoryDevelopmentEnabled {
		return response
	}
	visible := clone(response)
	var visit func(any)
	visit = func(value any) {
		switch v := value.(type) {
		case map[string]any:
			delete(v, "storyUpdates")
			delete(v, "actionGuide")
			for _, child := range v {
				visit(child)
			}
		case []any:
			for _, child := range v {
				visit(child)
			}
		}
	}
	visit(map[string]any(visible))
	return visible
}

func (s *Server) storyDevelopmentRoute(handler endpoint) endpoint {
	return func(w http.ResponseWriter, r *http.Request) error {
		if !s.Config.StoryDevelopmentEnabled {
			return errStatus(http.StatusNotFound, "Story development is temporarily unavailable")
		}
		return handler(w, r)
	}
}

# Public discovery UI — implementation plan

**Goal:** enhance the existing localized public editorial site with original, data-backed discovery interactions, without changing PRD 0.1 publishing rules, routes or API contracts.

## 1. News globe
- [x] RED: test grouping exact and canonical region aliases, aggregate/unknown handling, and hemisphere projection in `features/news/news-geography.test.ts`.
- [x] GREEN: implement region grouping and a small orthographic projection in `news-geography.ts`; vendor sampled land-only points from public-domain Natural Earth 1:110m land. No third-party UI code, network request at render, WebGL, country boundaries or new dependencies. Considered Arc UI inspiration, globe libraries, and native SVG; native SVG plus platform buttons fits this small editorial-only visualization. Region buttons are the fully keyboard/touch-accessible alternative to drag.
- [x] Compose `news-globe.tsx` + CSS module using HomeStory, existing localized links, MediaImage, brand/tokens. Region and article selection update synchronously; pointer drag is frame-coalesced; no auto-rotation; subtle press feedback only. Hide without meaningful regions. Insert after home spotlight rail.
- [x] Verify real published data only, marker click, keyboard selection, drag, article preview and canonical link, absence on empty/single-region home, mobile and themes.

## 2. Deadline navigator
- [x] RED: test groups of approved future opportunities by their stated calendar date/timezone; reject bad dates/past/non-approved; preserve chronology.
- [x] GREEN: implement pure grouping in `features/opportunities/deadline-groups.ts`; extend existing catalog with a responsive date selector and preview links using existing deadline/localization functions. Reuse data and current filter semantics; do not modify publication or submission behavior.
- [x] Verify date selection, multiple items, no stale/unverified claims, locale/month rollover, filters and real detail links.

## 3. Quick search
- [x] RED/GREEN: test localized multi-word matching and empty/no-match states.
- [x] Compose a native dialog and existing public navigation; Ctrl/Meta+K, arrow/Tab navigation, Escape; retain existing menu search on narrow touch screens.
- [x] Verify keyboard, focus containment, route navigation, no-match and full-site search.

## 4. Verify
- [x] Focused Bun suites, web typecheck, existing web unit suite.
- [x] Local isolated preview: run Playwright with real fixture or demo data; desktop and narrow touch viewports, all locales, light/dark/reduced motion, console and navigation.
- [x] Provide screenshots and exact verification outcomes. No deployment, commit, database reseed, or unrelated changes.

## Verification receipt (2026-12-01)
- Production Next build and TypeScript compilation succeeded. Web unit suite: 72 passed, 0 failed.
- Production browser suite: 6 passed (desktop interactions; RU, KK, EN at 320px; dark mode; reduced motion).
- Isolated browser-local demo suite: 3 passed (multi-date selection; expired/pending excluded; empty/single-story globe omitted).
- Live local API supplies the news and opportunities; the multi-date demo test uses only isolated browser-local fixture data.
- Existing regression suite on the production build: 9 passed, 2 demo-only skipped, 1 pre-existing failure. The exact same failure is reproduced against the unchanged previous preview: the profile test expects "Утро Creata" while the P0 capability correctly renders "Профиль". Profile source is byte-identical to the previous snapshot.
- Existing preview database and services preserved; no deployment or schema change. Updated existing local public preview at port 3302 using the validated build.

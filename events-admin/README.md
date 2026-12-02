# Creata News Editorial

`src/main.tsx` starts the editorial application. `src/creata` contains modules shared with Hermes Control.

Run from the workspace root after `bun install`:

```sh
bun run --filter @creata/editorial dev
bun run --filter @creata/editorial build
```

The development server proxies `/api` to `CREATA_API_ORIGIN` (default `http://localhost:5555`). Cross-application links use `VITE_WEB_URL`, `VITE_EDITORIAL_URL`, `VITE_HERMES_ADMIN_URL`. Docker builds receive those values as build arguments. Static nginx listens on port 80, proxies `/api` to `backend:5555`, and uses SPA navigation fallback.

Sign-in providers come from `/auth/me`; staff roles and permissions are enforced by the API. The local development role selector only appears if the backend explicitly reports `devAuth: true`. The Hermes control panel requires the administrator role. No production authentication fallback is provided.

Run the shared domain tests with `bun run --filter @creata/editorial test`. From the workspace root, `bun run test:editorial-flow` starts a disposable PostgreSQL schema and separate instances of the API, reader, Editorial and Hermes Control, verifies the worker and delivery fixtures, then runs the real-browser editorial workflow (including bulk intake, visual editing, autosave, approval and publication). The full `bun run test:pipeline` also builds and tests the reader application. Set `CREATA_BROWSER_EXECUTABLE` to the installed Chromium executable if needed. Direct `bun run --filter @creata/editorial test:e2e` requires an explicitly disposable API and database; do not point the suite at the working editorial database.

## Current visual implementation

The current news workflows use the retained events-admin SidebarProvider, SidebarInset, AppSidebar, NavMain, NavDocuments, SiteHeader, Button, Input, Textarea and Table component owners. Their data and navigation are adapted to Creata News. Shared identity, local original fonts, light/dark colors and the logo come from @creata/brand; the former pink dashboard and marketing welcome hero are removed.

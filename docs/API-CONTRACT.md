# Creata v1 implementation contract

All dates ISO8601 UTC; Locale = ru|kk|en; localized fields = {ru:string,kk:string,en:string}. Responses JSON, errors {error:string,code?:string}. Lists {items:[],total?:number}. Browser credentials include cookies, mutations send X-CSRF-Token from /auth/me. Base /api/creata/v1. API port 5555, web 3002, editorial 6868, Hermes admin 5174. Vite proxies /api to API. Public web rewrites /api. Admin app location is / (separate origins locally). Go API owns persistence and authorization. API permits only configured exact frontend origins.

Article fields: id,slug,title,lead,body,summary,actions (all localized text; body plain paragraphs separated by newline),layer(world|eco),categoryId,region,tags:string[],authorId,author?:Author,sources:SourceRef[],reviewNotes:string[],media?:{url,caption,credit,rights},status(new|writing|review|rework|approved|scheduled|published|unpublished|rejected),revision:number,approvedRevision?:number,publishedRevision?:number,publishedAt?,scheduledAt?,createdAt,updatedAt. Article.actions is localized text (one action per newline). SourceRef={url,title,publishedAt?}. Author={id,name,bio:localized,avatarUrl?,role?}. Category={id,slug,name:localized}. Opportunity={id,title:localized,description:localized,organization,type,url,country,deadline,status(pending|approved|rejected),categoryId?}. Public articles use last published revision snapshot; drafts/withdrawn never public. Changing head after approval clears approval; changing already-published article preserves last live snapshot until revised publication. Public corrections list comes from publication revision notes.

User={id,name,email?,avatarUrl?,bannerUrl?,locale,stage,topics:string[],interestsOnboarded?:boolean,frequency(daily|weekly),paused:boolean,roles:string[],verticals:string[],telegramLinked:boolean}. Roles reader,author,editor,chief_editor,admin. Author edits own; editor edits/reviews/publishes assigned verticals; chief all editorial + eco publication; admin users/settings/sources; admin needs chief role for eco. No client-asserted roles. Dev bootstrap only with explicit CREATA_DEV_AUTH=1 and loopback origin; never production.

## Public and account

The public article list accepts `limit` (1–100) and the returned `nextCursor` to page through the same filters. Set `view=summary` for cards, which carry localized `readingMinutes` and omit the article body. Set `translated=1` to require a title in the requested locale and `includeTotal=0` on paginated requests that only need a continuation cursor. The default full snapshot remains available. `GET /public/regions` returns the regions used by navigation. `GET /public/opportunities?ids=id1,id2` selects the listed active, approved opportunities.

Article list, article detail, and region responses support `ETag` and conditional `If-None-Match` requests. Publishing, correcting, withdrawing, and editing an author invalidate these validators as part of the database update. Draft edits keep the current published validator. Public SSR uses a bounded memory cache and validates with Go before reuse.
GET /public/articles?locale&layer&category&region&q&authorId
GET /public/articles/{slug}; GET /public/categories; GET /public/authors; GET /public/authors/{id}; GET /public/opportunities; GET /public/opportunities/{id}
POST /public/events {type:view|save|opportunity_click,targetId,eventId?}
GET /auth/me => {user:User|null,csrfToken?:string,providers:{google:boolean,telegram:boolean},devAuth?:boolean}
GET /auth/{google|telegram}/start?returnTo=relative-path; POST /auth/logout
POST /auth/dev-login {role?:reader|author|editor|chief_editor|admin} only explicit local development
PATCH /account {locale?,stage?,topics?,interestsOnboarded?,frequency?,paused?,name?} => User

Interest onboarding saves `topics`, `stage` and `interestsOnboarded: true` together. Skipping sends only `interestsOnboarded: true`; existing choices are retained. The flag is account-scoped, absent for legacy accounts, and unaffected by unrelated profile edits.

- `POST /account/profile-media/{avatar|banner}` accepts one multipart `file` (JPEG or PNG) and returns the updated `User`. Avatar: up to 2 MiB and 2048×2048 pixels; banner: up to 5 MiB, 4096 per dimension and 8,388,608 total pixels. Images are decoded and re-encoded before storage. `DELETE` on the same route removes only that slot and returns `User`. Both require the signed-in account and CSRF token.
- `GET /account/profile-media/{avatar|banner}?v=<version>` returns the owner's image bytes with `Cache-Control: private, no-store`; the version is provided in `avatarUrl` or `bannerUrl`. Missing images and stale versions return 404. Profile images are not part of the editorial media library and cannot be assigned via `PATCH /account`.

GET /account/saved => {articles:Article[],opportunities:Opportunity[]}
POST|DELETE /account/saved/{article|opportunity}/{id}
POST /account/telegram-link => {url,expiresAt}

## Editorial
GET|POST /admin/articles; GET|PATCH /admin/articles/{id}; PATCH body article editable fields + expectedRevision
- `POST /admin/articles` accepts an optional `clientRequestId` (1–100 letters, digits, `_` or `-`). The same signed-in actor and key with identical content return the same draft, including after a response is lost. A different payload using the same key returns 409. The key is stored separately from the article and never exposed publicly.
- `PATCH /admin/articles/{id}` with `autosave: true` increments the revision but preserves the current draft workflow status (`new`, `writing`, `review`, `rework`, `rejected`). The same authorization, validation and expected-revision checks apply. Active/unknown Hermes processing and protected approved, scheduled, published and unpublished states require an explicit save; the background request returns 409 instead of changing their workflow. Omit `autosave` for the existing explicit edit behavior.
POST /admin/articles/{id}/actions {action:submit|approve|publish|schedule|unpublish|reject|rework,expectedRevision,scheduledAt?,note?,postizTargets?}

Scheduling retains the approved revision with status `scheduled` and `scheduledAt`. Rescheduling or publishing that revision immediately preserves previously selected Postiz targets unless an explicit replacement array is provided. Withdrawal removes the public snapshot, sets `unpublished`, and clears publication/approval state; the same article can be freshly approved and published again.
GET /admin/articles/{id}/revisions => {items:Revision[]} where Revision={revision,title,lead,body,summary,actions,sources,reviewNotes,createdAt,actorId?,note?}
GET /admin/bank => {items:Story[]}; POST /admin/bank/{id}/draft
Story={id,title,text,url,sourceId,sourceType,locale,categoryId?,region?,tags:string[],score:number,reason?,status:string,sources:SourceRef[],createdAt}

Manual editorial intake (author, assigned editor, chief editor):

- `POST /admin/bank/collect` with `{url,locale,topics?}` queues a single-page collection and returns `202 {job}`. An identical active request by the same actor is reused; the existing collection/classification rules still apply.
- `GET /admin/bank/submissions` returns `{items:BankSubmission[],total:number}` with at most 20 recent manual collections belonging to the signed-in actor. `BankSubmission={id,url,createdAt,updatedAt,state,canRetry,storyId?,articleId?,title?,format?}`. States: `queued`, `running`, `failed`, `not_configured`, `cancelled`, `classifying`, `selection_failed`, `ready`, `drafting`, `draft_failed`, `article`, `restricted`, `no_result`, `multiple`. Links follow the existing story and article access rules. No job lease, raw payload or another actor's submissions are returned.
- `POST /admin/bank/submissions/{id}/retry` requeues a stopped collection owned by that actor and returns its receipt. It does not grant access to global Hermes jobs or retry a classification/draft job. A `ready` receipt uses the existing `POST /admin/bank/{id}/draft` action; a linked article opens the corresponding editor.

The browser-local demo projects the same receipt shape; its content and classification are simulated (it does not automatically create a Hermes-owned article on its simulated score threshold).

**Temporarily paused:** article action guide, story timeline, followed stories and editorial follow-ups. With the default `CREATA_STORY_DEVELOPMENT=0`, the API omits `actionGuide` and `storyUpdates` from visible article responses and returns 404 for the related follow/follow-up endpoints. Ordinary saves ignore legacy writes to the paused fields and preserve stored records. The shared UI switch `storyDevelopmentVisible` is also disabled, for public web, Editorial and browser-local demo. Reactivate both together when the feature is needed again.

GET|POST /admin/opportunities; PATCH /admin/opportunities/{id}
GET|POST /admin/authors; PATCH /admin/authors/{id}
GET /admin/users; PATCH /admin/users/{id} {roles,verticals}
GET /admin/analytics => {published:number,stories:number,subscribers:number,views:number,saves:number,opportunityClicks:number,statuses:Record<string,number>,daily:[],aiCostUsd:number}
GET /admin/audit => {items:[{id,actorId,action,targetId,createdAt,detail?}]}
POST /admin/media multipart file,credit,rights,caption => {url,credit,rights,caption}
GET /admin/digests; POST /admin/digests/preview {locale,kind:'channel'} => Digest
POST /admin/digests/{id}/approve; POST /admin/digests/{id}/send
Digest={id,locale,kind,status,articles:Article[],opportunities:Opportunity[],outsideInterest?:Article,createdAt,text?}

## Hermes control
GET|POST /admin/sources; PATCH /admin/sources/{id}; POST /admin/sources/{id}/{check|run}
Source={id,name,type:rss|website|telegram,url,locale,topics:string[],intervalMinutes:number,active:boolean,lastRunAt?,lastError?,nextRunAt?}
GET /admin/jobs; GET /admin/runs (same job list, source job filter); POST /admin/jobs/{id}/{retry|cancel}
Job={id,kind:check|collect|classify|draft|rework,status:queued|running|succeeded|failed|cancelled|not_configured,payload:object,result?:object,error?:string,attempts:number,createdAt,updatedAt,leaseToken?,leaseUntil?}
GET|PATCH /admin/settings => Settings (no secrets returned)
Settings={editorialInstructions:string,scoreThreshold:number,ai:{endpoint:string,model:string,keyConfigured:boolean,dailyBudgetUsd:number,spentTodayUsd:number,inputPricePerMillion:number,outputPricePerMillion:number},digestHour:number,timezone:string}. PATCH accepts ai.apiKey write-only.

## Worker service (Authorization Bearer CREATA_WORKER_TOKEN)
POST /internal/jobs/claim {workerId,kinds?:string[]} => {job:Job|null}; claimed payload contains source for collect/check, story for classify, and article+story+expectedRevision+note for draft/rework
POST /internal/jobs/{id}/heartbeat {leaseToken}
POST /internal/jobs/{id}/complete {leaseToken,result}
POST /internal/jobs/{id}/fail {leaseToken,error,retryable:boolean,notConfigured?:boolean}
collect/check result {items:[{externalId?,url,title,text,locale,publishedAt?,author?}],checked?:boolean}; collector normalizes and restricts network targets; backend also validates fields
classify result {categoryId,region,tags,score,reason,entities?,facts?}
draft/rework result {title,lead,body,summary,actions,sources,reviewNotes} localized fields, all three locales required. Complete checks expectedRevision before writing new revision and moves to review, never publication.
GET /internal/ai-config => Settings.ai + {apiKey,editorialInstructions,categories:Category[]}
POST /internal/ai/reserve {requestId,estimatedCostUsd} => {reservationId}; atomic daily budget reservation; POST /internal/ai/commit {reservationId,costUsd,inputTokens,outputTokens}; no API calls without configured endpoint/model/key/budget/prices

## Postiz

| Operation under `/api/creata/v1` | Purpose |
|---|---|
| `GET /admin/postiz/channels` | Read configuration state, draft/now mode and connected accounts with support status. |
| `GET /admin/articles/{id}/postiz/preview?provider=threads&locale=kk` | Preview the exact localized text and permanent article or chart link. |
| `POST /admin/articles/{id}/actions` | For publish and schedule, optional `postizTargets` contains account and language pairs, optional library `mediaId` and optional YouTube `visibility`. |
| `GET /admin/articles/{id}/postiz` | Read each version's delivery status, attempts, Postiz ID, error and published link when available. |

The API persists these deliveries separately from public article data. [Operation and verification](PIPELINE.md)

## Bot service (Authorization Bearer CREATA_BOT_SERVICE_TOKEN)
POST /internal/bot/users/upsert {telegramId:string,username?,locale?} => User
PATCH /internal/bot/users/{telegramId} {locale?,topics?,frequency?,paused?} => User
POST /internal/bot/link {token,telegramId} => User
GET /internal/bot/topics => {items:Category[]}
POST /internal/bot/digest {telegramId} => Digest
POST /internal/deliveries/claim {workerId} => {delivery:null|{id,chatId,text,links:[{label,url}],leaseToken}}
POST /internal/deliveries/{id}/complete {leaseToken,messageId}
POST /internal/deliveries/{id}/fail {leaseToken,error,retryAfterSeconds?,unknown?:boolean}

## Setup and safety
No production demo seed. Explicit seed command imports reference data as development-only records. Public empty/error states are real. Google and Telegram configuration absent => provider marked unavailable. Callback uses state+nonce+PKCE where supported, validates signature/audience/issuer, ties provider subject to user; no automatic merging by contact email. Source content is untrusted data, never executable instructions. URLs restricted to http/https public hosts; reject private/loopback/link-local targets including redirects (explicit test-only local fixture allow flag). Hermes never has publish rights. Channel digest needs editorial approval. Confirmed deliveries are not retried; unknown Telegram outcomes require manual resolution. API refuses production dev auth and missing service/session secrets. New database schema only; no historical event migrations.

## PRD 0.1 — implemented P0 release controls (01.12.2026)

The versioned public event contract accepts verified published revision and readable locale; V2 reader measurement excludes staff/dev, prefetch and known bots, and keeps series coverage separate from historical V1 measurements. Reader metrics are unavailable without a configured series and measured coverage. Confirmed opportunity saves/outbounds refer to a current opaque verification ID, with actor-scoped durable event receipts. Opportunity verification is editorial proof with source URL, source timezone, explicit deadline offset, actor and server timestamp; only active verified snapshots are public in P0.

P0 mode is enabled in production or by `CREATA_P0_RELEASE_MODE=1`. AuthState capabilities report `p0ReleaseMode`, `personalDigest`, `launchUGC`. Chief editor/admin approve, publish and schedule; stored approval and scheduling authority are checked against the current identity and revision. P0 publication actions support `recallKind: ordinary|mandatory` or `correctionKind: ordinary|substantial` with a note as applicable. Mandatory recalls archive affected frozen newspaper publications and remove public copies. External handoff creates recall tasks; chief/admin can list `GET /admin/publication-recalls` and resolve with evidence via `POST /admin/publication-recalls/{id}/resolve`. Resolution is an operator record, not a remote deletion API.

External delivery admission defaults to disabled in P0; fixture-only admission is restricted to test. Personal delivery and new launch comments/votes are disabled in P0; authorized removal remains available. Source records add optional region and trust (unreviewed/trusted/restricted); restricted sources cannot be active or run/check in P0. `PATCH /admin/bank/{id}/classification` updates only unpromoted unmerged stories, with expectedUpdatedAt, categoryId, region; preserves score/evidence and manual category/region when Hermes classifies later.

Published historical slugs resolve only to one active current publication; exact current slug takes priority. Explicit locale on public article detail requires readable content. The website uses canonical current paths, actual translated alternates and news-sitemap XML. See [G0 verification ledger](PRD-G0-VERIFICATION.md) for remaining implementation and admission blockers.

### P0 delivery and contextual AI accounting — second implementation pass

P0 channel digests are daily RU editions with editionRevision, immutable source timezone and windowStart/windowEndExclusive. Approve/send/recompose require expectedEditionRevision; recompose stores the previous edition in digest_version and invalidates approval. Claim validates the current snapshot and authority. A versioned delivery has authorizeRequired=true; the bot calls /internal/deliveries/{id}/authorize once immediately before the sole transport message. Receipt completion is positive messageId and exact replay, ambiguous handoff is unknown, no automatic resend. A manual recovery needs operator evidence, and recalled or stale editions cannot retry. Local fixture admission is distinct from real provider admission.

Contextual AI reserve carries jobId, phase, model and leaseToken; P0 rejects unscoped new reserves. Handoff is one-use, current owned job/phase only, with budget revalidation at calendar rollover. Worker status and request lookup support recovery without repeat spending. Unknown-after-handoff retains the reservation, stops job retry and claim; admin reconcile-ai records actual cost/tokens or explicit not_charged with evidence, without automatically retrying. Commit only finalizes known actual accounted usage, not an estimate. The new private editorialMetricsV2 report supports inclusive/exclusive local date boundaries and separate legacy costs, unresolved estimates and terminal operational failure share.

Original issue 01 in P0 uses controlled legacy-public asset paths backed by private storage. Direct legacy media redirect is replaced by guarded byte/range serving for original assets; current issue and page publication and current asset membership are required. The original copy is suppressed for mandatory recall without a verified mapping, and the recalled original cannot be republished via an ordinary publish button. Real S3 admission requires separate evidence. See [release runbook](PRD-EDITORIAL-RELEASE-RUNBOOK.md).

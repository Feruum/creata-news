# Creata News 0.1 — EGM Goldfish review report

**Date:** 01.12.2026. **Targets:** [roadmap](PRD-IMPLEMENTATION-ROADMAP-0.1.md), [A0.1](superpowers/plans/2026-12-01-prd-a0.1-release-matrix.md), [A0.2](superpowers/plans/2026-12-01-prd-a0.2-valid-events.md), [A0.3](superpowers/plans/2026-12-01-prd-a0.3-publication-safety.md), [A0.4 added after initial review](superpowers/plans/2026-12-01-prd-a0.4-functional-closure.md).  
**Inputs:** PRD 0.1, previous conformance audit, current read-only code inspection. No product implementation or new test run was requested or performed.  
**Review configuration:** Elephant = persistent author/resolver; Goldfish = isolated native agents with `fork_turns:"none"`; personas implementation_readiness, codebase_details, design_critic; bundled implementation-readiness-standard / feature-spec-standard. Every round re-reads all current target files. User's earlier no-question instruction applied: routine plan decisions resolved autonomously, proposals labelled, no fabricated user approval. Later P1–P3 remain conditional roadmap, not full technical contracts.

## Round 1 — 3/3 reviewers completed; not clean

Reviewed draft A0.1 (83 lines), A0.2 (88 lines), A0.3 (87 lines), roadmap (114 lines) in separate fresh conversations. Reports explicitly confirmed persona/standards/target/baseline reads. Consolidation below merges overlapping findings while preserving source and severity. PROPOSE FIX items are edits to plans only.

| Finding IDs / scope (round-1 line bounds) | Severity / source | Resolution |
|---|---|---|
| IR1-01, CB1-07/11, DC1-09: A0.1:28–40,69–74; A0.3:65–72; WIP | Blocker/Major | PROPOSE FIX applied. Two explicit fixture modes, separate paths/env, standalone demo/live-home, explicit candidate WIP choice and fallback; baseline run not a PASS prerequisite; required E2E and skip evidence named. |
| IR1-02: A0.1:59,72–73 | Blocker | PROPOSE FIX applied. Added selected homepage public/live mode, model and E2E Creati all surfaces, server story/submission test references, exact demo suite lists. |
| IR1-03, CB1-01/02: A0.2:35–57 | Blocker | PROPOSE FIX applied. Session lookup distinguishes no-row from DB failure; fixture synthetic reader isolated and browser dev/staff excluded; new owner file scope. |
| IR1-04, CB1-03, DC1-01: A0.2:65–70 | Blocker | PROPOSE FIX applied. Durable command receipt separate from analytics for no-op/staff/new save; transaction, replay after delete, conflict, retention/account deletion. |
| IR1-05, CB1-04/10: A0.2:63–71/A0.3:36 | Blocker/Major | PROPOSE FIX applied. Saved-only unavailable projection, always allow own DELETE, context owners and old beacon test scope. |
| IR1-06, CB1-12, DC1-05: A0.3:32–40 | Blocker/Major | PROPOSE FIX applied. RFC3339 offset + IANA source timezone, roundtrip/DST tests, source version, no-store/recheck/time freshness. |
| DC1-02, CB1-05, IR1-08: A0.3:55–61 | Blocker/Major | PROPOSE FIX applied. Ordinary vs mandatory vs substantial correction, actual publication and entries[].articleId, private history, original issue/PDF inventory, explicit recall resolution endpoint and proof. |
| IR1-07, CB1-06/08/12, DC1-06/07: A0.3:65–72 | Blocker/Major | PROPOSE FIX applied. P0 single message size bound, durable cancellation before HTTP409, explicit P0 fixture/disabled admission, external G2d contract separate, bot startup/fail semantics and test scope. |
| CB1-09, DC1-08: A0.3:44–49 | Major | PROPOSE FIX applied. Include demo action owners, strip actor metadata, independent chief substitute or no release, source and disclosure checklist. |
| IR1-09/11, DC1-04: A0.2:53,77–86 | Major | PROPOSE FIX applied. Per-series coverage + nullable report status, scope separate invites/public, UTC acceptance time, legacy totals isolated, distinct daily legacy interval, explicit unavailable attribution and follow-up. |
| IR1-10, DC1-03: roadmap:44–83 | Major | PROPOSE FIX applied. Added A0.4 to cover source region/trust, manual classification, no-media launch, technical NFR and functional closure register. |
| IR1-12: A0.2:66/A0.3:32,65–77 | Major/Nit | PROPOSE FIX applied. Fixed optional branch ambiguity and privacy/disabled rules. |
| CB1-12 path: A0.3:65 | Major | PROPOSE FIX applied. Delivery test marked Create; existing digest/channel-only tests and main.ts explicitly included. |

Round 1 resolved by rewriting the planning contracts, not by pretending the proposed controls already exist in the code. Added A0.4 within the original PRD scope. The next clean result, if any, must come from a new reviewer context, not retrospective reinterpretation.

## Round 2

3/3 reviewers completed; not clean. Target bounds: roadmap 116, A0.1 84, A0.2 88, A0.3 87, A0.4 42 lines. The three independent reviewers confirmed the required reads (same personas/standards). New material issues were resolved as follows:

| Finding IDs / scope | Severity / source | Resolution |
|---|---|---|
| IR2-01, CB2-01: A0.1:39/73, A0.3:40 | Blocker | PROPOSE FIX applied. Interim legacy and targeted P0 tests; full P0 runner only after dependencies, final both explicit modes. |
| IR2-02, CB2-02, DC2-04: A0.2:65–67, A0.3:32/36 | Blocker/Major | PROPOSE FIX applied. Explicit non-P0 compatibility for unstamped legacy card, unchanged v1 behavior; no qualified event; P0 strict verification/capabilities; both profiles tested. |
| IR2-03, CB2-03: A0.3:65 | Major | PROPOSE FIX applied. Existing files Modify, new delivery.test.ts Create, public.go account mutations added. |
| IR2-04: A0.2:77/A0.4:39–40 | Major | PROPOSE FIX applied. Added A0.4.5 SEO published snapshot/metadata/news sitemap and A0.4.6 job/model/phase attribution, typed error outcomes, explicit tests and migration. |
| IR2-05, CB2-05: A0.4:18–20 | Major | PROPOSE FIX applied. Classification owner jobs/merge/split/provenance scope, graphic promotion, manual precedence and recorded conflicts. |
| IR2-06, DC2-03: A0.2:26/53/66 | Major | PROPOSE FIX applied. Separate anonymous accepted views/outbounds; identity-based guest WRR remains null without consent, counts never merged. |
| DC2-01/02: A0.2:50/53/78/86 | Major | PROPOSE FIX applied. Immutable series metadata with per-week coverage, switch preserves pilot history; no timer-only midnight view; navigation/foreground activation required. |
| DC2-05: A0.3:47 | Major | PROPOSE FIX applied. Explicit independent chief substitute or no release; disclose funding/conflict in material/announcement or eco. |
| DC2-06: A0.1:45–53 | Major | PROPOSE FIX applied. Desktop default preview/mobile manual preview/conflict recovery asserted apart from optional WIP. |
| CB2-04: A0.3:76–77 | Major | PROPOSE FIX applied. Existing POST voted:false cleanup, owner/moderator comment cleanup projection without public discussion. |
| CB2-06: A0.4:27–30 | Major | PROPOSE FIX applied. Demo and public card projection owners included in scope. |
| DC2 supplementary: roadmap:85/92 | Major | PROPOSE FIX applied. Two editorial weeks each with ≥1 approved publication and ≥1 valid invited-reader event + active-editor time and error evidence. |

The third round reads the updated A0.4 (58 lines) and other current targets; it is not assumed clean.


## Round 3 — 3/3 reviewers completed; not clean

Target bounds: roadmap 116; A0.1 84; A0.2 88; A0.3 87; A0.4 58. Required reads confirmed. 

| Finding IDs / scope | Severity / source | Resolution |
|---|---|---|
| IR3-01: A0.3.3:54–55 | Blocker | PROPOSE FIX applied. Explicit UI owners for ordinary/mandatory withdrawal and correction choices in article AND graphic editors, localized labels, request bodies, scheduled proof, demo and E2E scope. |
| IR3-02: A0.1.2:45–49 | Blocker | PROPOSE FIX applied. Known embedded default preview gap gets bounded article-editor.tsx/CSS fix and desktop/mobile/conflict assertions, not a new discovery gate. |
| IR3-03: A0.4.4:34–40 | Major | PROPOSE FIX applied. Runner preserves agreed test dump/media before schema teardown, only on explicit capture flag; .4 final follows .5/.6. |
| IR3-04, CB3-02, DC3-01: A0.2:77/A0.4:53 | Major | PROPOSE FIX applied. Single operational failure share incl terminal not_configured, explicit success/terminal timestamp and retry behavior; human fact-error ratio separate. |
| CB3-01: A0.4.2:18–21 | Major | PROPOSE FIX applied. Actual demo Hermes owner and tests; manual below-threshold selection preserved. |
| CB3-03: A0.4.5:44–46 | Major | PROPOSE FIX applied. Dedicated raw cursor pagination helper; launch sitemap owner file included. |
| CB3-04: A0.3:31/54 | Major | PROPOSE FIX applied. Actual demo editorial/route allowlist owners and simulated recall covered. |
| DC3-02: A0.1:12/49/52/73 | Major | PROPOSE FIX applied. Candidate bulk/visual/Creati conditional; mandatory link/text/preview/conflict checks remain. |
| DC3-03: A0.3.3:56–60 | Major | PROPOSE FIX applied. Controlled issue/PDF/media direct URL withdrawal evidence at G0, whole-copy suppression if selective unavailable, G1 separately. |
| DC3-04: roadmap:100–103 | Major | PROPOSE FIX applied. Pre-change timestamp-only or separately rebaselined date-only comparison defined. |

## Round 4 — 3/3 reviewers completed; not clean

Target bounds unchanged (roadmap 116; A0.1 84; A0.2 88; A0.3 87; A0.4 58). All required reads confirmed.

| Finding IDs / scope | Severity / source | Resolution |
|---|---|---|
| DC4-01: A0.2:53/78 | Major | PROPOSE FIX applied. Independent anonymous view/outbound status and coverage, nullable values, asymmetric coverage tests. |
| DC4-02: A0.1:60/73 | Major | PROPOSE FIX applied. Live disposable 0/1/multi home fixtures with dedicated command/scope, separate from demo. |
| DC4-03: roadmap:73/90, A0.4:36–37 | Major | PROPOSE FIX applied. Post-backup journal missing-evidence quarantine, readiness closed, evidence to narrow quarantine, no auto-restart deliveries; staging proof separate. |
| CB4-01: A0.3.3:57, A0.2.4:77 | Major | PROPOSE FIX applied. Postiz draft is a provider-created object needing recall/accounting; tests include draft separate from private editorial draft. |
| CB4-02: A0.4.1:12–13 | Major | PROPOSE FIX applied. Active via sourceEdit/PATCH, check/run distinct; restricted automation denied. |
| CB4-03: A0.3.4:67 | Major | PROPOSE FIX applied. Correct existing /account/telegram-link endpoint. |
| IR4-01: A0.3.4:66–70 | Major | PROPOSE FIX applied. Channel editor/admin authority exactly as PRD (chief_editor/admin, not ordinary editor); approval and sending actors checked at handoff, tests roles. |
| IR4-02: A0.3.4:66, A0.2.4:77 | Major | PROPOSE FIX applied. Stable daily edition, recompose explicit revision, immutable snapshots and revision-keyed delivery, no resend after unknown/sent; typed cancellation separate from provider failure. |

Round 5 is the configured review cap. Do not assert formal EGM convergence unless two consecutive rounds are clean based on findings before repairs.

## Round 5 — 3/3 reviewers completed; review cap reached

Target bounds unchanged (roadmap 116; A0.1 84; A0.2 88; A0.3 87; A0.4 58). All reviewers confirmed required reads. Fifth-round findings: **0 Blocker, 5 Major** before resolution.

| Finding IDs / scope | Severity / source | Resolution |
|---|---|---|
| IR5-01: A0.3.4:66 | Major | PROPOSE FIX applied. No pre-cutoff edition creation, stable morning cutoff and frozen window stored; recompose unaffected by settings change. |
| IR5-02: A0.4.4/6:38/53–55 | Major | PROPOSE FIX applied. Known vs uncertain paid AI handoff, durable reservation marker, no automatic retry, explicit evidence-based admin reconciliation, cost handling and fake tests. |
| DC5-01: A0.2:40–43 | Major | PROPOSE FIX applied. Actual readable translation predicate for WRR shared with SSR/SEO, missing-body case tested. |
| CB5-01: A0.4.5:44–46 | Major | PROPOSE FIX applied. Backend historical published-slug resolution to unique active current snapshot, exact-match priority, frontend canonical redirect, withdrawal/ambiguity tests. |
| CB5-02: A0.4.3:24–30 | Major | PROPOSE FIX applied. No-media public launch strips all photo/logo (including relative paths), both new and legacy publications; retain private data. |

**Status after autonomous resolution:** completed 5 rounds, 15 independent reviewer runs; final-round Majors addressed in text. Formal two-consecutive-clean-round convergence **not established**, since fifth round had Major findings before fixes and no sixth round was run. There is no evidence of a product build or gate acceptance here. The documents are revised planning artifacts: start with A0.1.1 and validate the active checkout, then implement scoped tasks sequentially. Re-check the affected A0.3.4/A0.4.5/A0.4.6 contracts before executing them, in their own task reviews; do not treat last text repairs as independently verified. No question or external approval asserted; user previously instructed autonomous planning.

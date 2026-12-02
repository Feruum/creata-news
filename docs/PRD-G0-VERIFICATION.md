# Creata News — PRD 0.1: разработка и проверка G0

**Дата:** 01.12.2026 · **Статус: реализация в процессе, G0 НЕ ПРИНЯТ.**

[PRD 0.1](PRD.md) · [Дорожная карта](PRD-IMPLEMENTATION-ROADMAP-0.1.md) · [EGM review плана](PRD-IMPLEMENTATION-REVIEW-0.1.md). Реализация в существующем рабочем checkout с сохранением незакоммиченных изменений пользователя. Версия PRD осталась 0.1.

## 1. Реализованные изменения и границы приёмки

| Пакет плана | Изменения в коде | Статус |
|---|---|---|
| A0.1.1–2 | Изолированный runner с явным loopback test DSN, фильтрацией env, отдельными схемами/файлами/logs/report, скриншотами и независимыми результатами стадий; встроенный предпросмотр Today | Реализовано, legacy editorial E2E прошёл |
| A0.1.3–4 | Исправлены несколько public browser assertions (live vs demo, контраст, поиск, реальные карточки), рейтинг для live fixture | Частично: матрица 0/1/many, полный P0 fixture и G0 не приняты |
| A0.2.1–2 | V2 события чтения: текущий опубликованный revision и доступный язык, session actor, idempotency одного дня, пропуск staff/dev/prefetch/bot; WRR по distinct days, наблюдаемым неделям и отдельной серии | Unit и API регрессии прошли; реальный baseline не существует |
| A0.2.3 | Подтверждённое сохранение возможности и outbound, durable receipt для повторов, активность проверенной версии, tombstone, проверка deadline в UI | Go regression прошёл; ещё нужен P0 browser fixture |
| A0.2.4 | Панель reader metrics V2, доступ главреда/admin, unavailable без серии | Частично: отчётность затрат/ошибок AI и реальная наблюдаемость ещё не приняты |
| A0.3.1 | Ручное подтверждение возможности (URL доказательства, точный RFC3339 deadline и IANA timezone, проверка соответствия offset, hash полей, отметка времени и actor), публичное ограничение проверенных актуальных записей | API regression прошёл; реальный корпус и UI P0 fixture не приняты |
| A0.3.2 | P0 approve/schedule/publish только главный редактор или admin; привязка к revision и актуальным полномочиям, запрет плановой публикации при утрате полномочий | API regression прошёл |
| A0.3.3 | Обычный/обязательный отзыв, замена снимка, архив затронутых газет, отмена queued/scheduled Postiz, pending задачи для handed-off Postiz/Telegram; audit и ручное подтверждение результата | Основной внутренний механизм реализован; статические PDF/медиа и полный provider-race fixture не приняты |
| A0.3.4 | P0 внешняя доставка по умолчанию выключена, запрет personal digest и новых TG-связей, отложенная сборка personal отключена, блокировка одобрения отозванного дайджеста | Безопасное ограничение реализовано; дневные редакции, recompose, lease authorization, message receipt и неизвестные исходы ещё требуют реализации |
| A0.3.5 / A0.4.3 | P0 UGC выключен на сервере и UI, доступ собственника/модератора к удалению старых комментариев, нейтральные карточки без непроверенных media | API regression прошёл; P0 browser и права медиа не приняты |
| A0.4.1 | Source, регион и trust; restricted нельзя активировать/запустить в P0, guard queued/result. Форма Hermes, контракты | API regression прошёл; фактическая проверка источников остаётся редакционной задачей |
| A0.4.2 | Редактирование категории/региона банка с optimistic version и ролью старой/новой вертикали; ручная классификация сохраняется после classify, наследование с provenance при merge и split | Базовый API regression прошёл; сложный merge/split сценарий и P0 browser ещё проверить |
| A0.4.5 | Исторический опубликованный slug возвращает лишь активный snapshot; canonical redirect, реальные языковые alternates, JSON-LD, OG, cursor sitemap, news-sitemap за 48h, escaped XML | Новые Go/Bun проверки прошли; реальный SEO SSR сценарий и G2a не приняты |
| A0.4.4, A0.4.6 | NFR: восстановление DB+media, очередь/нагрузка, доступность, AI-attribution по job/phase/model, outcome unknown | Не завершено |

**P0 режим:** `CREATA_P0_RELEASE_MODE=1` либо production. Telegram channel и Postiz выключены для production до отдельной приёмки; `CREATA_P0_DELIVERY_ADMISSION=fixture` разрешён исключительно при `CREATA_ENV=test`. Не использовать fixture-допуск в реальном окружении. Персональная доставка и социальные записи UGC не входят в P0. Реальные ключи/каналы и рабочая база не использовались.

## 2. Независимое ревью кода

Read-only ревью выявило пять существенных замечаний. Исправлены:

1. Mandatory recall после ordinary withdrawal использует последнюю immutable publication_version (регрессия: два последовательных отзыва).
2. Отозванный digest не может пройти approve/send (регрессия approve).
3. UI P0 дайджеста допускает chief/admin, обычному editor не даёт управления.
4. При merge ручная классификация отмечается provenance; split восстанавливает старую, если не было последующей явной ручной правки.
5. Card и detail используют общий форматтер source timezone.

Полная независимая повторная EGM-приёмка всех P0 пакетов не проведена.

## 3. Фактические проверки

| Проверка | Результат | Доказательства |
|---|---|---|
| Go API + race detector и go vet | PASS, API 30.379s; тестовая БД не подменена рабочей | `.runtime/prd-dev-1201-go-last.log` |
| Bun unit (44 файла) | PASS: 190/190 | `.runtime/prd-dev-1201-bun-final.log` |
| Runner helper tests | PASS: 4/4 | `scripts/pipeline-fixture-config.test.ts` |
| TypeScript всех 8 пакетов | PASS | `.runtime/prd-dev-1201-types-final.log` |
| Generated OpenAPI | PASS: 71 schema, generator --check exit 0 | `packages/contracts/src/generated.ts` |
| Initial legacy editorial baseline | PASS: 19/19 (24 mode-specific skip), Hermes 3/3, Telegram fixture и Postiz 2 draft receipts, cleanup PASS | `.runtime/prd-verify/verify_26b325d6623b07d4/report.json` |
| Today desktop preview | RED→GREEN, 1 browser test, затем живой сценарий bulk→preview→publish из Today пройден | `.runtime/prd-dev-1201-preview-green.log`, `.runtime/prd-dev-1201-editorial-retry.log` |
| Full legacy public+editorial | Прервано средой после части public suite; не PASS | `.runtime/prd-dev-1201-full.log` |
| Editorial retry без Chrome executable | FAIL: Playwright cache не установлен; browser tests не могли стартовать | `.runtime/prd-dev-1201-editorial-final.log` |
| Editorial retry с локальным Chrome | 18 pass / 1 fail / 24 skip; failure = dynamic Vite module failed during source edits; Hermes/Telegram/Postiz и cleanup PASS | `.runtime/prd-dev-1201-editorial-retry.log` |
| Final editorial (без правок исходников) | PASS: 19/19; 24 mode-specific skip; Hermes 3/3, Telegram fixture, Postiz 2 localized drafts, cleanup PASS | `.runtime/prd-verify/verify_b7d9a0649daed837/report.json` |
| Builds | PASS: все 8 workspace-пакетов отдельно. Web Turbopack compile, TypeScript, static pages PASS. Первый sandbox-запуск терял stdout даже у простого Node child process, повтор в изолированной копии с очищенной средой прошёл; editorial/Hermes Vite PASS | `.runtime/prd-dev-1201-build-final.log`, `.runtime/prd-dev-1201-build-web-unsandboxed.log`, `.runtime/prd-dev-1201-build-editorial.log`, `.runtime/prd-dev-1201-build-hermes.log` |
| Full P0 integration profile | NOT RUN; runner явно не выдаёт PASS для незавершённого профиля | `scripts/verify-pipeline.ts` |
| NFR / восстановление / staging / G0 | NOT ACCEPTED | Недостаточно evidence |

Дополнительно: `git diff --check` exit 0. Временный Docker PostgreSQL остановлен и auto-removed; порты 32768, 5555, 3002, 6868, 5174 и 3031 свободны. Финальная отчётность соответствует срезу `3232ea98557115d35835353ad992ff43eb67f301f1224b1f67407976ac735349` (sourceHash runner до обновления этого ledger).

## 4. Исторический остаток до второго прохода (см. §5)

1. A0.3.4: завершить delivery state machine — RU edition, cutoff, immutable edition revision, recompose, совместная проверка актуальности, authorize перед handoff, bounded retry/unknown, receipt, локальный simulator.
2. A0.3.3: полный recall по direct URL газетного статического PDF/медиа и связи с внешней delivery state machine; prove no stale public snapshots.
3. A0.2.4/A0.4.6: persisted AI job/phase/model attribution, явный unknown, cost and error reports; закрыть техническую наблюдаемость.
4. A0.4.4: проверить восстановление из backup DB+media, NFR; A0.1.3–4 — завершить live 0/1/many, языки, isolated legacy + P0 matrix без обязательных пропусков.
5. Только затем — G0 решение, реальная staging/SEO/каналы G2, редакционный корпус и 14-дневный пилот.

**Важно:** локальные симуляторы не доказывают готовность Telegram или Postiz в production. Не разворачивать и не отправлять реальные публикации как результат этой проверки. Исходная PRD не переписывалась, изменений в рабочих интеграциях/БД нет.

## 5. Продолжение разработки: delivery, AI, отзыв медиа и восстановление

01.12.2026, второй проход реализации. Исходный PRD 0.1 не менялся.

| Пакет | Что добавлено | Граница приёмки |
|---|---|---|
| A0.3.4 | Дневная RU-редакция, immutable frozen window, edition revision, optimistic approve/send/recompose; текущая публикация и полномочия перепроверяются; доставка отменяется транзакционно, handoff одноразовый, неопределённая квитанция не повторяется автоматически; ручное подтверждение с доказательством | Go regression и локальные Telegram/Postiz HTTP-фикстуры PASS. Реальные аккаунты/доставка по-прежнему отключены |
| A0.3.3 | Protected original issue paths, сервер отдаёт PDF/медиа только при текущей публикации и ссылке из неё; локальный raw storage URL и demo-media live закрыты; mandatory recall целиком снимает оригинал без проверенного page mapping, архив сохраняется, без нового отдельно проверенного выпуска republish заблокирован | Go direct URL test PASS. S3 private admission, старые CDN URLs и реальная топология остаются G1/G2 |
| A0.4.6 | Контекстуальные AI резервации с job/phase/model, handoff before paid request, атомарный локальный маркер, неизвестный исход вместо выдуманного actual cost, блок retry/claim до evidence, ручная reconciliation и неизменяемая committed_at | Go и Python regression PASS; реальные провайдеры не использовались |
| A0.2.4 | Period report с локальными календарными границами, distinct stage counts, transition durations, очередь/unknown statuses, latest record delivery states, attributed spend, legacy total отдельно, failure share и error classes; RU/KK/EN UI периода; Hermes форма ручного evidence | API regression и статическая проверка PASS; реальный measurement baseline и acceptance редакционного отчёта остаются частичными |
| A0.4.4 | Локальный restore drill DB + media: отдельный schema dump, restore в новую test DB, сравнение logical rows/media bytes, readback опубликованного снимка и файла через восстановленный API | PASS локально. Не доказательство production S3/HA/RPO/RTO или нагрузочного испытания |
| A0.1.4 | Новый `scripts/verify-p0-safety.ts`, отдельный targeted browser profile `--mode=p0 --editorial-only`, P0 backend, Telegram HTTP и Postiz HTTP, Hermes accounting, реальное отключение канала и прямой PDF recall | Полный G0 по-прежнему не принят; результат targeted run записан ниже |

**Rulings:**

- Approve/send в P0 требуют `expectedEditionRevision` даже при повторном запросе — не одобрять новый выпуск со старого экрана. Legacy сохраняет ранее допустимый пустой body.
- В P0 старый неконтекстуальный AI worker не получает новый бюджет, завершённая фаза не получает повторного handoff. Резерв до handoff можно безопасно найти по requestId и освободить; при rollover переносится на актуальный budget day только после повторной проверки бюджета. Неизвестный paid outcome не автоматически коммитится как расчётная оценка.
- Без достоверной карты старого оригинального выпуска mandatory recall консервативно отзывает весь оригинал. Стоимость ошибки — временно скрытый выпуск, а не незаметная раздача потенциально проблемной копии. Независимая проверка приватного S3 и CDN обязательна; флаг допуска не заменяет её.
- Отчёт о delivery states использует фактическое время последнего сохранения записи, не выдуманные исторические transitions. Legacy terminal jobs без timestamps остаются вне новой периодической метрики.

**Независимое ревью:** исправлены lookup/освобождение reserve после config drift, rollover бюджета, отказ старому протоколу P0, запрет повторного handoff завершённой фазы, защита от republish отозванного оригинала и выдачи медиа, не связанного с текущим выпуском.

### Новые доказательства

- Go race + vet: `.runtime/prd-release-final-go.log` — PASS (36.583s); после добавления отдельного P0 Postiz regression он также прошёл.
- Bun: 194/194, fixture helper 4/4; `.runtime/prd-release-final-bun.log`.
- Hermes unit: 60 сценариев, 57 pass, 3 ожидаемых skip live fixture; `.runtime/prd-release-final-hermes.log`. Все 3 отдельные Hermes live cases прошли, включая реальную локальную 503/unknown/reconcile/retry цепочку.
- Typecheck 8/8: `.runtime/prd-release-final-types.log`; production builds 8/8: `.runtime/prd-release-build-final.log`. Срезы сборки изолированы от работы пользователя.
- Legacy editorial runs: каждый 18 pass / 1 fail / 24 skip. Первый сбой — fresh navigation Vite dynamic module fetch, второй — ожидание dev login role. Все отдельные тесты проходили хотя бы в одном из этих двух прогонов; после перехода на frozen Vite preview получен clean legacy PASS (см. ниже). Hermes/Telegram/Postiz fixtures и cleanup оба PASS. Reports `.runtime/prd-verify/verify_a630a13304c3bdff/report.json`, `.runtime/prd-verify/verify_0490e78066e62f03/report.json`.
- Restore drill: `.runtime/prd-backup-restore-1201/result.txt`, hashes `checksums.txt`, synthetic DB/media archives, exact source/restored rows, readback JSON/PNG. Первый старт восстановленного API попытался создать уже существующую схему; повтор с точным restore search_path PASS.
- Targeted P0: PASS целевой проверки (report overall PARTIAL, fullG0=false): backend/Telegram/Postiz/Hermes safety `safety_1d7d503ffbfa08b0`, 2/2 browser smoke на замороженных админских сборках, PDF 206 до отзыва → 404 после, API роли/неподтверждённые возможности/disabled delivery. Evidence `.runtime/prd-verify/verify_c308e386f677dd4d/report.json`; `.runtime/prd-release-p0-frozen-retry.log`. Полный G0-матрикс не приравнивается к целевому профилю.

### Остаток после этого прохода

- Full live P0 workflow/browser matrix (все P0 роли, валидные возможности, подтверждённые полезные действия, UGC и аналитика в браузере, home 0/1/multi + RU/KK/EN, отсутствие контента при отзывах); legacy full public suite; единый clean final editorial regression уже PASS.
- Технические NFR на согласованном стенде: latency/нагрузка/очереди, measured RPO/RTO, S3/private URLs и восстановление production-like storage, staging ingress. Редакционный корпус, наблюдение reader metrics, реальные каналы и 14-дневный пилот — отдельные релизные ворота.
- G0 **НЕ ПРИНЯТ**. Никаких реальных публикаций, платных запросов либо изменений рабочей БД.

**Устойчивость runner:** после двух dev-сбоев браузерные админки теперь собираются и запускаются через Vite preview из отдельной замороженной копии обеих sibling apps и связанного web snapshot; рабочая директория не переписывается. P0 frozen smoke 2/2 прошёл. Legacy frozen PASS: 19/19, 26 ожидаемых mode-specific skip (добавлены 2 P0-only сценария), Hermes/Telegram/Postiz fixtures PASS, cleanup PASS; `.runtime/prd-verify/verify_c5c097ec9a8f8b8e/report.json`.

**Очистка:** одноразовый PostgreSQL с именем `creata-prd-delivery-1201` остановлен и auto-removed; временные порты API/Next/Vite/PostgreSQL/restore API освобождены. Реальные базы и каналы не затронуты.

## 6. Третий проход: публичная матрица, S3-протокол и NFR (01.12.2026)

Реальные локальные API, отдельные схемы PostgreSQL и Chrome; внешние каналы не допущены. Длительный прогон был прерван пользователем; далее выполнена только проверка состояния и очистка собственных временных ресурсов. Ниже результаты реально завершённых стадий, а не единый принятый G0.

| Проверка | Результат | Evidence |
|---|---|---|
| Home-count 0 | PASS 18/18: RU/KK/EN × 360/768/1440 × light/dark; SSR, пустое состояние, нет лишних элементов управления | `.runtime/prd-verify/verify_d055ce42eab86bc0/report.json` |
| Home-count 1 | PASS 18/18: те же параметры, один действующий материал и отсутствующая лишняя навигация | `.runtime/prd-verify/verify_64c0296a6c218d7e/report.json` |
| Home-count multi | PASS 18/18: те же параметры, клавиатурное переключение Spotlight, локализованный href, reduced motion, отсутствие горизонтального overflow | `.runtime/prd-verify/verify_9da521f53b7c4bd7/report.json` |
| Public P0 actual | PASS 4/4: трёхъязычный SSR, canonical/hreflang/JSON-LD/news sitemap, фактический event v2; reader save/search/profile и отключённый personal digest; verified opportunity + сохранение + подтверждённый outbound (цель перехвачена браузером); launch UGC disabled | `.runtime/prd-verify/verify_f7efa0f788a5eb08/report.json`, `.runtime/prd-p0-full-r5.log` — стадия пройдена до прерывания общего запуска |
| Расширенный backend P0 | PASS: 24 Go-теста с race, Telegram protocol 12, Hermes recovery 10; включает reader metrics, historical aliases, manual bank classification и protected storage fixture | `.runtime/prd-p0-safety/safety_beea6d4711a7d7fb/report.json` |
| P0 live Hermes | PASS 3/3: реальный worker с локальным AI/RSS, verified opportunity, checkpoint/unknown reconciliation, публикация и канальный RU edition; personal delivery запрещён, внешняя отправка не допущена | `.runtime/prd-p0-full-r5.log` |
| Private S3 protocol | PASS: симулятор loopback PUT/GET/HEAD/Range, private prefix, 403 прямой запрос без авторизации, no-store, admission disabled, 404 после recall без последующих чтений объекта | `backend/creata/internal/news/protected_issue_s3_test.go`; входит в backend P0; политика настоящего S3 не проверялась |
| Legacy full public | PASS 57/57; 63 mode-specific skip, включая новые scoped P0/home и demo tests | `.runtime/prd-verify/verify_7360f90c61687f76/report.json` |
| Legacy full home | FAIL: 29 pass / 2 fail / 5 skip. Оставшиеся тесты brand wordmark: ожидание асинхронного admin login и нестабильный locator fallback-карточки | `.runtime/prd-legacy-full-r3.log` |
| Расширенный P0 editorial browser | NOT RUN: общий runner прерван после успешных P0 public и Hermes, на стадии multi-home; предыдущий отдельный smoke 2/2 и legacy frozen 19/19 остаются историческими результатами | `.runtime/prd-p0-full-r5.log` |
| NFR-02 mobile lab | Сбор 6 измерений PASS, **пороги не приняты**: 5/6 измерений в пределах целевых значений, Home warm CLS 0,80983 (целевой ≤0,1). Local production Next build, 390×844, CPU ×4, 150ms RTT, 1,6 Mbps download/0,75 Mbps upload; это не p75 пользователей | `.runtime/prd-verify/verify_c08b08e1348144ba/mobile-lab.json` |
| NFR-10 local load | Smoke PASS: 8 с, 50 читателей/5 редакционных сессий, public 400 запросов, p95 34,778 мс, editorial 10, p95 70,002 мс, неожиданных отказов 0; полноценный 30-min прогон прерван, финальный JSON отсутствует, следовательно **NOT RUN/INTERRUPTED**, не PASS | `.runtime/prd-matrix-load.log`, `backend/creata/internal/news/local_load_test.go` |

### Независимое ревью и остаток

Goldfish review выявил: (1) обязательная привязка readiness к своему instance, а не любому HTTP 2xx на выбранном порту; (2) дополнительно фиксировать source hash после прогона, поскольку тесты читают рабочий checkout; (3) разделять сбор mobile telemetry и исполнение порогов, отсутствующее измерение не равно PASS; (4) повторять public PDF anonymous до/после recall; (5) проверять достигнутую частоту запросов и завершённые операции нагрузочного профиля; (6) явно сообщать ошибки удаления Go test schema. Эти замечания **не закрыты**. Лабораторный Home warm CLS требует диагностики, а два legacy brand-теста — исправления и повторного запуска. Оставшиеся полные прогоны P0 editorial/legacy и 30-minute load требуют нового непрерывного локального запуска.

Очистка после прерывания: идентифицирован единственный осиротевший Next по cwd собственной disposable копии, остановлен; контейнер `creata-prd-matrix-1201` (auto-remove) остановлен, отсутствие контейнера подтверждено. Рабочая БД, реальные каналы, реальные OAuth/AI/S3 не затронуты. G0 **НЕ ПРИНЯТ**.

## 7. Финальная техническая приёмка 0.1 (01.12.2026)

**Итог:** локальный функциональный P0, режим legacy, все состояния public Home, standalone demo, редакторские demo-workspaces, лабораторные NFR-02 и NFR-10 прошли. Это техническая готовность к внутренней/staging-проверке, **не допуск к публичному выпуску или реальным каналам**. Каждый отдельный P0 runner сохраняет fullG0=false и releaseGate=NOT_ACCEPTED: один профиль не выдаёт совокупную продуктовую/операционную приёмку.

### 7.1. Закрытые замечания и фактически найденные дефекты

- Instance-bound readiness: точный маркер собственной disposable schema и живой child, включая web/admin proxies. Маркер устанавливается только валидированным test-schema CLI в test environment; production/development его не раскрывают. PostgreSQL URL allowlist в Bun и Go запрещает параметры перенаправления соединения и дубликаты.
- Начальный и конечный sourceHash сравниваются; mixed-time run не выдаёт PASS. Остановка собственных process groups, Go cleanup зарегистрирован сразу при создании ресурса, ошибка удаления схемы учитывается в exit status.
- Анонимные GET/HEAD/Range PDF до отзыва и 404 после отзыва; протокол private storage симулирован локально. Превью защищённой обложки в редакторе, таблице и модальном окне медиатеки используют публичный gate, а не прямой physical storage URL или admin/Vite origin. Сохранённая ссылка не переписывается. UI проверяет фактически декодированное изображение и href.
- Нагрузка учитывает завершённые запросы каждой из 55 сессий, минимальную cadence scheduler/SQL и code exit после cleanup; промежуточный checkpoint не является PASS.
- Два legacy wordmark-теста исправлены: ожидание реальной формы входа/логотипа, стабильная привязка fallback-карточки.
- CLS regression: generic loading fallback выводил «Популярное» в первом экране, затем streamed page вытесняла его. Зарезервирована высота viewport; reduced-motion native dialog не запускает ненужные анимации с нулевой длительностью. Сохранены aria, видимость и scroll restoration.
- Kazakh SSR hydration regression при подтверждённых дедлайнах устранён: детерминированный Gregorian date и numeric 24-hour clock в source timezone. Три RED→GREEN unit-теста, повторный public P0 и Home KK без hydration ошибок.
- P0 opportunity form E2E вводит RFC3339 со смещением, legacy — исходный datetime; demo profile проверяет два действительных navigation links. Assertions функциональных критериев сохранены, длинный многостраничный SSR тест получил отдельный timeout вместо общего ограничения.

### 7.2. Финальные проверки

| Сценарий | Результат | Evidence |
|---|---|---|
| P0 full, production Next + frozen Vite + isolated Go/Hermes | **PASS**, exit 0; public 4/4, multi Home 18/18, editorial 17/17; cleanup и source consistency PASS | .runtime/prd-verify/verify_25546213bdf9c49c/report.json; .runtime/prd-final-polish/p0.log |
| P0 backend/transport | **PASS**, 25 Go selected race cases, 12 Telegram protocol, 10 Hermes recovery, 3 live worker scenarios | .runtime/prd-final-polish/p0.log (ссылка на отдельный safety report внутри) |
| Home 0 / 1 / multi | **PASS** 18 + 18 + 18 = 54/54; RU/KK/EN × 360/768/1440 × light/dark | .runtime/prd-verify/verify_4cb57064bd6eceaa/report.json; .runtime/prd-verify/verify_8cd3185e44c926ff/report.json; P0 full |
| Legacy full | **PASS** exit 0: public 57/57, home 31/31, editorial 19/19; mode-specific skip 63/5/26 (demo-only, P0-only, отдельные home-count/lab, выключенные story development); Hermes 3, Telegram и Postiz receipts PASS | .runtime/prd-verify/verify_ba29518469d1ed3f/report.json; .runtime/prd-final-browser/legacy.log |
| Standalone frontend-only demo | **PASS** 31/31 выполненных, 1 live-only skip | .runtime/prd-demo-final/run.log; exit 0 |
| Browser-local quick workflow / article workspace / bulk / visual fields / impeccable | **PASS** 23/23 | .runtime/prd-final-editorial-demo/run.log; exit 0 |
| Bun workspace units + OpenAPI generator check | **PASS** 198/198, exit 0; 7/7 fixture helper/port tests отдельно | .runtime/prd-final-unit-final.log; .runtime/prd-final-runner-unit-final.log |
| Go full race + vet | **PASS** exit 0 на disposable loopback DB, stricter DSN tests включены | .runtime/prd-final-go-race2.log |
| Hermes full units | **PASS** 57 выполненных из 60, 3 live-only skip; все 3 live отдельно PASS в обоих pipeline profiles | .runtime/prd-final-hermes-unit-r2.log |
| TypeScript / builds | **PASS** восемь workspace-пакетов; финальный production Next build + обе frozen Vite сборки, отдельный bot bundle | .runtime/prd-final-typecheck.log; .runtime/prd-final-polish/p0.log; .runtime/prd-final-bot-build.log |
| Локальный backup/restore | **PASS** fixture DB + media и восстановленный API (предыдущий подтверждённый drill) | §5; .runtime/prd-backup-restore-1201/result.txt |

Финальные P0 и mobile отчёты имеют одинаковый start/end fingerprint 7da751b9bd8a1a9678fa7878fbe1af2aa83ece207ef988aa0d357c99154cbec2. Полные legacy, 0/1 и standalone demo прошли предыдущий стабильный срез 0450e7ed4b1f785df40784b6e6c397e52619cb4c523566fed192729f2578fd70 (runner fingerprints у legacy и 0/1); затем изменены только reduced-motion menu и asset modal preview, с целевыми регрессиями в финальном P0/lab, а не core API/worker. Demo editor workspaces — финальный код редакции. Source hash фиксирует код и документы до добавления этого ledger. Push/deploy/commit не выполнялись.

### 7.3. NFR-10 — непрерывный 30-минутный local laboratory, PASS

1800,0296 с; 60 fixture articles, 12 verified opportunities, HTTP+PostgreSQL внутри network-none disposable контейнера. Go exit 0 после cleanup.

| Показатель | Измерено | Критерий |
|---|---:|---|
| Public completed | 90 000 / 90 000 HTTP 200 | 50 reader sessions, ~50 req/s |
| Editorial completed | 1 800 / 1 800 HTTP 200 | 5 editor sessions, ~1 req/s |
| Public p95 | **59,371 мс** | ≤500 мс |
| Editorial p95 | **116,168 мс** | диагностический |
| Unexpected 5xx/429 rate / other unexpected | **0% / 0** | <1%, без неожиданных отказов |
| Scheduler ticks | 120, 0 ошибок | минимум 108 |
| SQL telemetry | 360 замеров, 0 ошибок | минимум 324 |
| Минимум каждой сессии reader / editor | 1800 / 360 | минимум 1620 / 324 |

36 незавершённых запросов отменены при окончании заданного интервала и отдельно зафиксированы как deadlineCancelled, не объявлены HTTP 200. Очередь idle (max queued jobs 0), scheduler активен; отдельное нагрузочное испытание реального AI/channel не проводилось. Максимум наблюдавшихся lock waits 4. Внешний ingress, HTTPS и production RUM не входят в этот lab.

Evidence: .runtime/prd-final-load-durable.json, .runtime/prd-final-load-durable.log, .runtime/prd-final-load-durable.exit.

### 7.4. NFR-02 — финальный mobile lab, PASS

Один cold + warm sample на маршрут, Chromium 390×844 DPR 2, CPU ×4, RTT 150 мс, down 1,6 Mbps / up 0,75 Mbps, production Next. Все шесть финальных измерений проходят лабораторные пороги; menu regression PASS, всего lab suite 2/2. Interaction — Event Timing реального тестового клика, **не p75 пользователей**.

| Маршрут | Cache | FCP мс | LCP мс | Interaction мс | CLS |
|---|---|---:|---:|---:|---:|
| Home | cold | 700 | 1648 | 136 | 0,00861 |
| Home | warm | 212 | 1320 | 144 | 0,00576 |
| Article | cold | 660 | 1144 | 112 | 0,00038 |
| Article | warm | 236 | 1800 | 120 | 0,03165 |
| Opportunity catalog | cold | 648 | 648 | 128 | 0,00083 |
| Opportunity catalog | warm | 216 | 336 | 104 | 0,00083 |

Исторические замеры сохранены: первичный warm Home CLS 0,80983, после фикса все CLS ≤0,03235; co-resident workload увеличивал interaction до 496 мс, промежуточные idle samples иногда давали 208–216 мс/cold и 2600 мс/warm LCP. Финальный контролируемый прогон прошёл, стабильность на реальной мобильной выборке и нагрузке измеряется на G1/G2. Sample collection и target compliance оцениваются отдельно.

Evidence: .runtime/prd-verify/verify_3c22e32eb2698f83/mobile-lab.json; .runtime/prd-verify/verify_3c22e32eb2698f83/report.json.

### 7.5. Граница релизной готовности

- **Код и локальные тесты P0:** функциональный и лабораторный контур PASS в пределах явно указанных fixtures. Остаток §6 закрыт. Допустима внутренняя проверка/staging-подготовка.
- **Формальный production/channel release approval не выдан.** G1: реальный staging HTTPS/ingress, OAuth, private S3 policy и фактический restore/RPO/RTO, operator alerts, реальные редакционные материалы/переводы и права, защищённая внутренняя репетиция. G2a: контролируемый P0-C и два ненулевых редакционных недельных цикла, фактический открытый QA/SEO/mobile RUM. G2d: реальная подтверждённая операция в изначально допущенном канале/account×mode. P1/P2 — отдельные версии после gates, не заявлены выполненными в 0.1. Ручной screen-reader QA и реальный editorial corpus не подменяются автотестами.
- **Очистка:** оба своих контейнера creata-prd-final-1201 и creata-prd-load-1201 остановлены и auto-removed, процессов из временных verification/demo каталогов не осталось. Рабочий API, БД, реальные OAuth/AI/S3/Telegram/Postiz и внешние публикации не затронуты.

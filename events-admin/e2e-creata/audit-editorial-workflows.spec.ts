import { expect, test, type Page } from '@playwright/test'
import type { Article, AuthState, Category, Job, Locale, Settings, Source, User } from '@creata/contracts'

// Run against the frozen/rebuilt application, with every API call intercepted.
// These role, queue and error fixtures cannot alter normal or verification data.
const editorial = process.env.CREATA_EDITORIAL_TEST_URL
const hermes = process.env.CREATA_HERMES_TEST_URL
test.skip(process.env.CREATA_ENV !== 'test' || !editorial || !hermes,
  'Requires both isolated admin frontends')
test.use({ reducedMotion: 'reduce' })

async function evidence(page: Page, name: string) {
  if (process.env.CREATA_EGM_WORKFLOW_SHOTS === '1') await page.screenshot({ path: test.info().outputPath(name + '.png') })
}

const stamp = '2026-12-08T08:00:00.000Z'
const complete = { ru: 'Проверено', kk: 'Тексерілді', en: 'Reviewed' }
const blank = { ru: '', kk: '', en: '' }
const user = (role: string): User => ({
  id: 'audit-owner', name: 'Audit fixture user', roles: role === 'admin' ? ['admin', 'chief_editor'] : role === 'technical_admin' ? ['admin'] : [role], locale: 'ru',
  stage: 'building', topics: [], verticals: ['science', 'stem'], frequency: 'daily', paused: false, telegramLinked: false,
})
function article(id: string, status: Article['status'], fields: Partial<Article> = {}): Article {
  return {
    id, slug: id, title: { ru: id, kk: id, en: id }, body: { ...complete }, lead: { ...blank }, summary: { ...blank }, actions: { ...blank },
    tags: [], sources: [], reviewNotes: [], authorId: user('author').id, categoryId: 'science', region: 'KZ',
    createdAt: stamp, updatedAt: stamp, revision: 4, layer: 'world', status, ...fields,
  }
}
const baseSettings: Settings = {
  editorialInstructions: 'Verify sources', scoreThreshold: 75, digestHour: 9, timezone: 'Asia/Qyzylorda',
  ai: { endpoint: '', model: '', keyConfigured: false, dailyBudgetUsd: 0, spentTodayUsd: 0, inputPricePerMillion: 0, outputPricePerMillion: 0 },
}
const readySettings: Settings = { ...baseSettings, ai: {
  endpoint: 'https://fixture.invalid/v1', model: 'fixture-only', keyConfigured: true, dailyBudgetUsd: 5,
  spentTodayUsd: 0, inputPricePerMillion: 1, outputPricePerMillion: 1,
} }
const categories: Category[] = [
  { id: 'science', slug: 'science', name: { ru: 'Наука и STEM', kk: 'Ғылым және STEM', en: 'Science & STEM' } },
  { id: 'stem', slug: 'stem', name: { ru: 'Наука и STEM', kk: 'Ғылым және STEM', en: 'Science & STEM' } },
  { id: 'food', slug: 'food', name: { ru: 'AgriTech и еда', kk: 'AgriTech және тағам', en: 'AgriTech & food' } },
  { id: 'agri', slug: 'agri', name: { ru: 'AgriTech и еда', kk: 'Ауыл шаруашылығы', en: 'AgriTech & food' } },
  { id: 'eco-group', slug: 'eco-group', name: { ru: 'Creata Group', kk: 'Creata Group', en: 'Creata Group' } },
]
const source: Source = { id: 'fixture-source', name: 'Audit feed', type: 'rss', url: 'https://fixture.invalid/feed', locale: 'ru',
  active: false, trust: 'unreviewed', topics: ['stem', 'food'], intervalMinutes: 30 }
const diagnostic = 'AI endpoint, model, key, token prices and daily budget must be configured'
function job(id: string, kind: Job['kind'], status: Job['status'], fields: Partial<Job> = {}): Job {
  return { id, kind, status, attempts: 1, payload: {}, createdAt: stamp, updatedAt: stamp, ...fields }
}
type State = { role: string; articles?: Article[]; jobs?: Job[]; settings?: Settings | null; source?: Source; staff?: User; categories?: Category[] }
async function stub(page: Page, origin: string, state: State) {
  const writes: { path: string; data: any }[] = []
  const reads: string[] = []
  const session: AuthState = { user: user(state.role), csrfToken: 'fixture-csrf', providers: { google: false, telegram: false } }
  await page.context().route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== new URL(origin).origin) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.replace('/api/creata/v1', '')
    const method = route.request().method()
    if (method === 'GET') {
      reads.push(path)
      if (path === '/auth/me') return route.fulfill({ json: session })
      if (path === '/public/categories') return route.fulfill({ json: { items: state.categories ?? categories } })
      if (path === '/admin/settings') return state.settings === null
        ? route.fulfill({ status: 503, json: { error: 'Fixture settings unavailable' } })
        : route.fulfill({ json: state.settings ?? baseSettings })
      if (path === '/admin/articles') return route.fulfill({ json: { items: state.articles ?? [] } })
      if (path === '/admin/jobs' || path === '/admin/runs') return route.fulfill({ json: { items: state.jobs ?? [] } })
      if (path === '/admin/sources') return route.fulfill({ json: { items: [state.source ?? source] } })
      if (path === '/admin/users') return route.fulfill({ json: { items: [state.staff ?? user('editor')] } })
      if (path === '/admin/source-discovery') return route.fulfill({ json: { enabled: false, items: [] } })
      if (path === '/admin/staff' || path === '/admin/authors') return route.fulfill({ json: { items: [user('editor')] } })
      if (path.endsWith('/research')) return route.fulfill({ json: { items: state.jobs ?? [] } })
      if (path.endsWith('/postiz') || path.startsWith('/admin/digests') || path.startsWith('/admin/bank/submissions')) return route.fulfill({ json: { items: [] } })
      const item = state.articles?.find(a => path === '/admin/articles/' + a.id)
      if (item) return route.fulfill({ json: item })
      // Return the error for any unexpected read, never the working API.
      return route.fulfill({ status: 404, json: { error: 'Unconfigured intercepted route: ' + path } })
    }
    const data = route.request().postData() ? route.request().postDataJSON() : {}
    writes.push({ path, data })
    const item = state.articles?.find(a => path === '/admin/articles/' + a.id)
    if (method === 'PATCH' && item) {
      const saved = { ...item, ...data, revision: item.revision + 1, activeAIJobId: undefined, status: 'review' }
      state.articles = state.articles!.map(a => a.id === item.id ? saved : a)
      return route.fulfill({ json: saved })
    }
    if (path === '/admin/sources/' + source.id && method === 'PATCH') {
      state.source = { ...source, ...data }
      return route.fulfill({ json: state.source })
    }
    if (path.startsWith('/admin/users/') && method === 'PATCH') {
      state.staff = { ...(state.staff ?? user('editor')), ...data }
      return route.fulfill({ json: state.staff })
    }
    const selected = state.jobs?.find(j => path.startsWith('/admin/jobs/' + j.id + '/'))
    if (selected && method === 'POST') {
      const updated = { ...selected, status: path.endsWith('/cancel') ? 'cancelled' as const : 'queued' as const, error: undefined, errorClass: undefined,
        updatedAt: '2026-12-08T08:01:00.000Z' }
      state.jobs = state.jobs!.map(j => j.id === selected.id ? updated : j)
      return route.fulfill({ json: updated })
    }
    return route.fulfill({ status: 409, json: { error: 'Unexpected intercepted write: ' + path } })
  })
  return { reads, writes }
}

for (const role of ['author', 'editor', 'chief_editor', 'admin']) {
  test(`Today counts accessible current work for ${role}, filters both views, and leaves archive accessible`, async ({ page }) => {
    const state: State = { role, articles: [
      article('new-one', 'new'), article('review-one', 'review'), article('rejected-one', 'rejected'),
      article('unpublished-one', 'unpublished'), article('archive-one', 'published'),
    ] }
    await stub(page, editorial!, state)
    await page.goto(editorial! + '/today')
    const count = page.locator('.section-head .count-inline')
    await expect(count).toHaveText('4')
    await expect(page.locator('.kanban-column')).toHaveCount(4)
    await expect(page.getByRole('link', { name: /archive-one/ })).toHaveCount(0)
    await expect(page.getByRole('link', { name: /rejected-one/ })).toBeVisible()
    const filters = page.locator('.main-content .toolbar')
    await filters.getByRole('textbox', { name: 'Поиск' }).fill('not-present-in-fixture')
    await expect(count).toHaveText('0')
    await expect(page.getByRole('heading', { name: 'Ничего не найдено', exact: true })).toBeVisible()
    await expect(page.locator('.kanban-column')).toHaveCount(0)
    await page.getByRole('button', { name: 'Список', exact: true }).click()
    await expect(count).toHaveText('0')
    await expect(page.getByRole('heading', { name: 'Ничего не найдено', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Сбросить фильтры', exact: true }).click()
    await expect(count).toHaveText('4')
    await filters.getByRole('combobox', { name: 'Статус' }).selectOption('published')
    await expect(count).toHaveText('1')
    await expect(page.getByRole('link', { name: /archive-one/ })).toBeVisible()
    await filters.getByRole('combobox', { name: 'Статус' }).selectOption({ label: 'Все статусы' })
    await expect(count).toHaveText('5')
    await page.getByRole('button', { name: 'Канбан', exact: true }).click()
    await expect(page.locator('.kanban-column')).toHaveCount(5)
    await page.goto(editorial! + '/articles')
    await expect(page.getByRole('link', { name: /archive-one/ })).toBeVisible()
    await page.goto(editorial! + '/today?article=archive-one')
    await expect(page.getByTestId('today-article-switch')).toHaveValue('archive-one')
  })
}

test('Today and Materials restore their own default scope on sidebar navigation', async ({ page }) => {
  await stub(page, editorial!, { role: 'chief_editor', articles: [article('active-draft', 'new'), article('published-archive', 'published')] })
  await page.goto(editorial! + '/today')
  const status = page.locator('.main-content .toolbar').getByRole('combobox', { name: 'Статус', exact: true })
  await expect(status).toHaveValue('current')
  await expect(page.getByRole('link', { name: /published-archive/ })).toHaveCount(0)
  await page.getByRole('link', { name: 'Материалы', exact: true }).click()
  await expect(page).toHaveURL(/\/articles$/)
  await expect(status).toHaveValue('')
  await expect(page.getByRole('link', { name: /published-archive/ })).toBeVisible()
  await status.selectOption('published')
  await page.getByRole('link', { name: 'Сегодня', exact: true }).click()
  await expect(page).toHaveURL(/\/today$/)
  await expect(status).toHaveValue('current')
  await expect(page.getByRole('link', { name: /active-draft/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /published-archive/ })).toHaveCount(0)
})

test('Hermes Jobs, Errors and Runs do not retain filters from another section', async ({ page }) => {
  await stub(page, hermes!, { role: 'admin', jobs: [job('collection-done', 'collect', 'succeeded'), job('collection-error', 'collect', 'failed'), job('translation-error', 'translate', 'failed')] })
  await page.goto(hermes! + '/jobs')
  const status = page.getByRole('combobox', { name: 'Статус', exact: true })
  const kind = page.getByRole('combobox', { name: 'Тип', exact: true })
  await status.selectOption('succeeded')
  await expect(page.locator('tr[data-job-id="collection-done"]')).toBeVisible()
  await expect(page.locator('tr[data-job-id="collection-error"]')).toHaveCount(0)
  const errors = page.getByRole('link', { name: 'Ошибки', exact: true })
  if (!await errors.isVisible()) await page.getByRole('button', { name: 'Управление', exact: true }).click()
  await errors.click()
  await expect(page).toHaveURL(/\/errors$/)
  await expect(status).toHaveValue('')
  await expect(page.locator('tr[data-job-id="collection-error"]')).toBeVisible()
  await kind.selectOption('translate')
  await expect(kind).toHaveValue('translate')
  await expect(page.locator('tr[data-job-id="collection-error"]')).toHaveCount(0)
  await page.getByRole('link', { name: 'Запуски', exact: true }).click()
  await expect(page).toHaveURL(/\/runs$/)
  await expect(kind).toHaveValue('')
  await expect(page.locator('tr[data-job-id="collection-error"]')).toBeVisible()
  await expect(page.locator('tr[data-job-id="translation-error"]')).toHaveCount(0)
})

test('Today filter and new article distinguish overlapping categories without merging their IDs', async ({ page }) => {
  await stub(page, editorial!, { role: 'chief_editor', articles: [article('science-copy', 'new', {categoryId: 'science'}), article('stem-copy', 'new', {categoryId: 'stem'})] })
  await page.goto(editorial!+'/today')
  const topic=page.locator('.main-content .toolbar').getByRole('combobox', {name:'Рубрика',exact:true})
  await expect(topic.locator('option[value="science"]')).toHaveText('Наука и STEM · science')
  await expect(topic.locator('option[value="stem"]')).toHaveText('Наука и STEM · stem')
  await topic.selectOption('stem')
  await expect(page.getByRole('link',{name:/stem-copy/})).toBeVisible()
  await expect(page.getByRole('link',{name:/science-copy/})).toHaveCount(0)
  await page.getByTestId('today-new-article').click()
  const create=page.getByRole('dialog').getByRole('combobox',{name:'Рубрика',exact:true})
  await expect(create.locator('option[value="science"]')).toHaveText('Наука и STEM · science')
  await expect(create.locator('option[value="stem"]')).toHaveText('Наука и STEM · stem')
})

test('empty author starts with a useful empty list on a narrow screen, not nine columns', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await stub(page, editorial!, { role: 'author' })
  await page.goto(editorial! + '/today')
  await expect(page.getByRole('button', { name: 'Список', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.kanban-column')).toHaveCount(0)
  const empty = page.locator('.main-content .empty').first()
  await expect(empty.getByRole('heading')).not.toHaveText('Ничего не найдено')
  await expect(empty.getByRole('button', { name: 'Новый материал', exact: true })).toBeVisible()
  await page.locator('.main-content .toolbar').getByRole('textbox', { name: 'Поиск' }).fill('none')
  await expect(page.getByRole('heading', { name: 'Ничего не найдено', exact: true })).toBeVisible()
})

for (const role of ['editor', 'chief_editor', 'admin']) {
  test(`blocked approval explains exact fields and language jump to ${role}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const current = article('incomplete', 'review', {
      title: { ru: 'Материал', kk: 'Тақырып', en: '' }, body: { ru: 'Исходный текст', kk: '', en: '' },
      activeAIJobId: 'translation',
    })
    const state: State = { role, articles: [current], jobs: [job('translation', 'translate', 'not_configured', {
      error: diagnostic, errorClass: 'not_configured', payload: { article: { id: current.id }, expectedRevision: current.revision },
      checkpoints: { translation: { status: 'failed', error: diagnostic } },
    })] }
    const api = await stub(page, editorial!, state)
    await page.goto(editorial! + '/today?article=incomplete')
    const editor = page.locator('.editor-main'), footer = page.locator('.article-workspace-controls')
    const approve = footer.getByRole('button', { name: 'Одобрить', exact: true })
    await expect(approve).toBeDisabled()
    const readiness = page.getByRole('region', { name: 'Перед публикацией' })
    await expect(readiness).toBeVisible()
    if (role === 'admin') await evidence(page, 'approval-missing-mobile')
    await expect(readiness.getByRole('button', { name: 'ҚАЗ · Текст статьи', exact: true })).toBeVisible()
    await expect(readiness.getByRole('button', { name: 'EN · Заголовок, Текст статьи', exact: true })).toBeVisible()
    await expect(readiness.getByRole('button', { name: /^RU/ })).toHaveCount(0)
    const describedBy = await approve.getAttribute('aria-describedby')
    expect(describedBy, 'Disabled approval names its visible explanation').toBeTruthy()
    expect(await page.locator('#' + describedBy).innerText()).toContain('ҚАЗ')
    if (role === 'admin') await expect(readiness.getByRole('link')).toHaveAttribute('href', /\/ai$/)
    else {
      await expect(readiness.getByRole('link')).toHaveCount(0)
      expect(await readiness.innerText()).toMatch(/администратор/i)
      expect(api.reads).not.toContain('/admin/settings')
    }
    await page.reload()
    await expect(readiness.getByRole('button', { name: 'ҚАЗ · Текст статьи', exact: true })).toBeVisible()
    await readiness.getByRole('button', { name: 'ҚАЗ · Текст статьи', exact: true }).click()
    await expect(editor.getByRole('button', { name: 'ҚАЗ', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(editor.getByLabel('Текст статьи', { exact: true })).toBeFocused()
    await editor.getByLabel('Текст статьи', { exact: true }).fill('Қазақша мәтін')
    await readiness.getByRole('button', { name: 'EN · Заголовок, Текст статьи', exact: true }).click()
    await editor.getByLabel('Заголовок', { exact: true }).fill('English title')
    await editor.getByLabel('Текст статьи', { exact: true }).fill('English body')
    await expect(approve).toBeEnabled({ timeout: 12_000 })
    await expect(readiness).toHaveCount(0)
  })
}

test('configured translation in progress still shows precise missing fields; an author sees failures without publication controls', async ({ page, browser }) => {
  const current = article('in-progress', 'review', {
    title: { ...complete }, body: { ...complete, en: '' }, activeAIJobId: 'translation',
  })
  const active = job('translation', 'translate', 'running', { payload: { expectedRevision: 4, article: { id: current.id } } })
  const state: State = { role: 'chief_editor', articles: [current], jobs: [active], settings: readySettings }
  await stub(page, editorial!, state)
  await page.goto(editorial! + '/articles/in-progress')
  const readiness = page.getByRole('region', { name: 'Перед публикацией' })
  await expect(readiness.getByRole('button', { name: 'EN · Текст статьи', exact: true })).toBeVisible()
  await expect(readiness.getByRole('button')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Одобрить', exact: true })).toBeDisabled()
  await expect(page.getByText('Автоперевод после сохранения заголовка и текста.', { exact: true })).toHaveCount(0)
  state.jobs = [{ ...active, status: 'failed', errorClass: 'provider', error: 'Fixture provider error' }]
  await expect(readiness).toContainText(/не завершён/i, { timeout: 12_000 })
  const authorContext = await browser.newContext()
  const other = await authorContext.newPage()
  try {
    // Route the author in a new independent browser context to keep session cache separate.
    const api = await stub(other, editorial!, { ...state, role: 'author' })
    await other.goto(editorial! + '/today?article=in-progress')
    await expect(other.getByRole('button', { name: 'Одобрить', exact: true })).toHaveCount(0)
    await expect(other.getByRole('region', { name: 'Перед публикацией' })).toContainText(/не завершён/i)
    await expect(other.getByRole('region', { name: 'Перед публикацией' }).getByRole('link')).toHaveCount(0)
    expect(api.reads).not.toContain('/admin/settings')
  } finally { await authorContext.close() }
})

test('publication and scheduling retain readiness descriptions for a legacy incomplete approved article', async ({ page }) => {
  await stub(page, editorial!, { role: 'chief_editor', articles: [article('legacy-approved', 'approved', { approvedRevision: 4, title: { ...blank }, body: { ...blank } })] })
  await page.goto(editorial! + '/articles/legacy-approved')
  const readiness = page.getByRole('region', { name: 'Перед публикацией' })
  await expect(readiness.getByRole('button', { name: 'RU · Заголовок, Текст статьи', exact: true })).toBeVisible()
  await expect(readiness.getByRole('button')).toHaveCount(3)
  const publish = page.getByRole('button', { name: 'Опубликовать', exact: true })
  await expect(publish).toBeDisabled()
  expect(await publish.getAttribute('aria-describedby')).toBeTruthy()
  await page.getByRole('button', { name: 'Другие действия', exact: true }).click()
  const schedule = page.getByRole('button', { name: 'Запланировать', exact: true })
  await expect(schedule).toBeDisabled()
  expect(await schedule.getAttribute('aria-describedby')).toBe(await publish.getAttribute('aria-describedby'))
})

test('Hermes retry uses current configuration and keeps diagnostics in details, not duplicated across list rows', async ({ page }) => {
  const state: State = { role: 'admin', settings: baseSettings, jobs: [
    job('translation', 'translate', 'not_configured', {
      error: diagnostic, errorClass: 'not_configured',
      checkpoints: { translation: { status: 'failed', error: diagnostic } },
    }),
    job('collection', 'collect', 'failed', { error: 'Fixture RSS failure', errorClass: 'transport' }),
    job('recoverable-output', 'classify', 'failed', { error: 'Fixture checkpoint transport interrupted', errorClass: 'transport', checkpoints: { classification: { status: 'running' } } }),
    job('queued', 'check', 'queued'),
    job('running', 'collect', 'running'),
    job('completed', 'check', 'succeeded'),
    job('cancelled', 'check', 'cancelled'),
  ] }
  const api = await stub(page, hermes!, state)
  await page.goto(hermes! + '/jobs')
  const row = page.locator('tbody tr').filter({ has: page.getByRole('button', { name: 'Перевод статьи', exact: true }) })
  await expect(row).toBeVisible()
  await expect(row.getByText(diagnostic, { exact: true })).toHaveCount(0)
  await expect(row.getByRole('button', { name: 'Повторить', exact: true })).toHaveCount(0)
  await expect(row.getByRole('link', { name: /AI/ })).toHaveAttribute('href', /\/ai$/)
  await evidence(page, 'jobs-missing-configuration-desktop')
  await page.setViewportSize({ width: 390, height: 844 })
  await evidence(page, 'jobs-missing-configuration-mobile')
  await page.setViewportSize({ width: 1440, height: 1000 })
  await row.getByRole('button', { name: 'Перевод статьи', exact: true }).click()
  const modal = page.getByRole('dialog')
  await expect(modal.getByRole('button', { name: 'Повторить', exact: true })).toHaveCount(0)
  await expect(modal.getByText(diagnostic, { exact: true })).toHaveCount(1)
  await expect(modal.getByText(diagnostic, { exact: true })).toBeHidden()
  await modal.locator('summary').filter({ hasText: 'Технические подробности' }).click()
  await expect(modal.getByText(diagnostic, { exact: true })).toBeVisible()
  await modal.getByRole('button', { name: 'Закрыть', exact: true }).click()

  const collection = page.locator('tr[data-job-id="collection"]')
  await expect(collection.getByRole('button', { name: 'Повторить', exact: true })).toBeEnabled()
  await expect(page.locator('tr[data-job-id="recoverable-output"]').getByRole('button', { name: 'Повторить', exact: true })).toBeEnabled()
  for (const id of ['running', 'completed']) {
    await expect(page.locator('tr[data-job-id="'+id+'"]').getByRole('button', { name: /^(Отмена|Повторить)$/ })).toHaveCount(0)
  }
  const queued = page.locator('tr[data-job-id="queued"]')
  await queued.getByRole('button', { name: 'Отмена', exact: true }).click()
  await expect(queued.locator('.badge')).toHaveText('Отменено')
  expect(api.writes).toContainEqual({ path: '/admin/jobs/queued/cancel', data: {} })
  await collection.getByRole('button', { name: 'Повторить', exact: true }).click()
  await expect(collection.locator('.badge')).toHaveText('В очереди')
  expect(api.writes).toContainEqual({ path: '/admin/jobs/collection/retry', data: {} })
  state.settings = null
  await page.locator('.page-actions').getByRole('button', { name: 'Обновить', exact: true }).click()
  await expect(row).toContainText(/не удалось проверить.*AI/i)
  await expect(row.getByRole('button', { name: /Обновить/ })).toBeEnabled()
  state.settings = readySettings
  await row.getByRole('button', { name: /Обновить/ }).click()
  await expect(row.getByRole('button', { name: 'Повторить', exact: true })).toBeEnabled()
  await expect(page.locator('body')).not.toContainText(readySettings.ai.endpoint)
  await expect(page.locator('body')).not.toContainText(readySettings.ai.model)
  await row.getByRole('button', { name: 'Повторить', exact: true }).click()
  await expect(row.locator('.badge')).toHaveText('В очереди')
  expect(api.writes).toContainEqual({ path: '/admin/jobs/translation/retry', data: {} })
  state.jobs = state.jobs!.map(j => j.id === 'translation' ? { ...j, status: 'succeeded', updatedAt: '2026-12-08T08:02:00Z' } : j)
  await expect(row.locator('.badge')).toHaveText('Завершено', { timeout: 12_000 })
})

test('Hermes errors shows only error statuses and distinguishes filtered zero from no failures', async ({ page }) => {
  const state: State = { role: 'admin', jobs: [job('failed', 'collect', 'failed', { error: 'Bad feed' }), job('okay', 'check', 'succeeded')] }
  await stub(page, hermes!, state)
  await page.goto(hermes! + '/errors')
  const status = page.getByRole('combobox', { name: 'Статус' })
  await expect(status.locator('option')).toHaveCount(3)
  await expect(status.locator('option[value=succeeded]')).toHaveCount(0)
  await expect(page.locator('tbody tr')).toHaveCount(1)
  await page.getByRole('combobox', { name: 'Тип' }).selectOption('translate')
  await expect(page.getByRole('heading', { name: 'Ничего не найдено', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Сбросить фильтры', exact: true }).click()
  await expect(page.locator('tbody tr')).toHaveCount(1)
  state.jobs = [job('okay', 'check', 'succeeded')]
  await page.locator('.page-actions').getByRole('button', { name: 'Обновить', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Нет заданий с ошибками', exact: true })).toBeVisible()
})

test('source form identifies distinct category IDs in every language and focuses invalid URL', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const api = await stub(page, hermes!, { role: 'admin' })
  await page.goto(hermes! + '/sources')
  const card = page.locator('.source-card').filter({ hasText: source.name })
  for (const locale of ['ru', 'kk', 'en'] as Locale[]) {
    await page.locator('.original-locale-select').selectOption(locale)
    await card.getByRole('button', { name: ({ ru: 'Редактировать', kk: 'Өңдеу', en: 'Edit' })[locale], exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.locator('.topic-check')).toHaveCount(categories.length)
    const labels = await dialog.locator('.topic-check').allTextContents()
    expect(labels).toHaveLength(categories.length)
    expect(new Set(labels.map(label => label.trim())).size).toBe(categories.length)
    const checked = await dialog.locator('.topic-check:has(input:checked)').allTextContents()
    expect(checked).toHaveLength(2)
    await dialog.locator('.topic-check').filter({ hasText: /stem/ }).getByRole('checkbox').uncheck()
    await dialog.locator('.topic-check').filter({ hasText: /science/ }).getByRole('checkbox').check()
    // The original choices are untouched when dismissing.
    await dialog.getByRole('button', { name: ({ ru: 'Закрыть', kk: 'Жабу', en: 'Close' })[locale], exact: true }).click()
  }
  await page.locator('.original-locale-select').selectOption('ru')
  await card.getByRole('button', { name: 'Редактировать', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const url = dialog.getByLabel('Ссылка', { exact: true })
  await dialog.getByLabel('Тип', { exact: true }).selectOption('telegram')
  await url.fill('https://fixture.invalid/not-a-telegram-channel')
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('t.me')
  await expect(url).toBeFocused()
  expect(api.writes).toHaveLength(0)
  await url.fill('https://t.me/fixture_channel')
  await dialog.locator('.topic-check').filter({ hasText: /stem/ }).getByRole('checkbox').uncheck()
  await dialog.locator('.topic-check').filter({ hasText: /science/ }).getByRole('checkbox').check()
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(api.writes.at(-1)?.data.topics).toEqual(['food', 'science'])
})

test('team access shows unambiguous categories without merging rights', async ({ page }) => {
  const api = await stub(page, editorial!, { role: 'admin', staff: { ...user('editor'), verticals: ['agri', 'stem'] } })
  await page.goto(editorial! + '/settings')
  await page.getByRole('button', { name: 'Редактировать', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.locator('.topic-check')).toHaveCount(categories.length)
  const labels = await dialog.locator('.topic-check').allTextContents()
  expect(new Set(labels.map(label => label.trim())).size).toBe(categories.length)
  await expect(dialog.locator('.topic-check').filter({ hasText: /stem/ }).getByRole('checkbox')).toBeChecked()
  await dialog.locator('.topic-check').filter({ hasText: /stem/ }).getByRole('checkbox').uncheck()
  await dialog.locator('.topic-check').filter({ hasText: /science/ }).getByRole('checkbox').check()
  await dialog.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(api.writes.at(-1)?.data.verticals).toEqual(['agri', 'science'])
})

test('long team access dialog keeps save and cancel in view on a phone', async ({ page }) => {
  const all=[...categories,...Array.from({length:22},(_,i)=>({id:'category-'+i,slug:'category-'+i,name:{ru:'Дополнительная рубрика '+i,kk:'Айдар '+i,en:'Category '+i}}))]
  await page.setViewportSize({width:390,height:844})
  await stub(page, editorial!, {role:'admin',staff:user('editor'),categories:all})
  await page.goto(editorial!+'/settings')
  await page.getByRole('button',{name:'Редактировать',exact:true}).click()
  const modal=page.getByRole('dialog'),save=modal.getByRole('button',{name:'Сохранить',exact:true}),cancel=modal.getByRole('button',{name:'Отмена',exact:true})
  await expect(save).toBeInViewport({ratio:.9})
  await expect(cancel).toBeInViewport({ratio:.9})
  await modal.getByRole('checkbox',{name:'Дополнительная рубрика 21',exact:true}).check()
  await expect(save).toBeInViewport({ratio:.9})
  await cancel.click()
  await expect(modal).toHaveCount(0)
})

test('manual link validation keeps its error visible and returns focus to the URL in a long dialog', async ({page})=>{
  const all=[...categories,...Array.from({length:22},(_,i)=>({id:'link-category-'+i,slug:'link-category-'+i,name:{ru:'Дополнительная рубрика '+i,kk:'Айдар '+i,en:'Category '+i}}))]
  await page.setViewportSize({width:390,height:844})
  const api=await stub(page,editorial!,{role:'chief_editor',categories:all})
  await page.goto(editorial!+'/bank')
  await page.getByRole('button',{name:'Добавить ссылку',exact:true}).click()
  const modal=page.getByRole('dialog'),url=modal.getByLabel('Ссылка',{exact:true}),submit=modal.getByRole('button',{name:'Добавить ссылку',exact:true})
  await url.fill('ftp://fixture.invalid/story')
  await modal.getByRole('checkbox',{name:'Дополнительная рубрика 21',exact:true}).check()
  await expect(submit).toBeInViewport({ratio:.9})
  await submit.click()
  await expect(url).toBeFocused()
  await expect(url).toHaveAttribute('aria-invalid','true')
  await expect(modal.getByRole('alert')).toBeVisible()
  await expect(submit).toBeInViewport({ratio:.9})
  await url.fill('not-a-url')
  await submit.click()
  await expect(url).toBeFocused()
  await expect(modal.getByRole('alert')).toBeVisible()
  await url.fill('https://fixture.invalid/story')
  await expect(modal.getByRole('alert')).toHaveCount(0)
  expect(api.writes).toEqual([])
})

test('Hermes preserves full technical input and result but reveals them only on request', async ({page})=>{
  await stub(page,hermes!,{role:'admin',jobs:[job('completed-technical','collect','succeeded',{payload:{marker:'fixture-technical-input'},result:{marker:'fixture-technical-output'}})]})
  await page.goto(hermes!+'/jobs')
  await page.locator('tr[data-job-id="completed-technical"]').getByRole('button',{name:'Подробности',exact:true}).click()
  const modal=page.getByRole('dialog'),input=modal.getByText(/fixture-technical-input/),output=modal.getByText(/fixture-technical-output/)
  await expect(input).toBeHidden()
  await expect(output).toBeHidden()
  await modal.locator('summary').filter({hasText:'Входные данные'}).click()
  await expect(input).toBeVisible()
  await modal.locator('summary').filter({hasText:'Результат'}).click()
  await expect(output).toBeVisible()
})

test('source validation explains the problem and focuses the first invalid field', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const api = await stub(page, hermes!, { role: 'admin' })
  await page.goto(hermes! + '/sources')
  await page.locator('.source-card').filter({ hasText: source.name }).getByRole('button', { name: 'Редактировать', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const url = dialog.getByLabel('Ссылка', { exact: true })
  const save = dialog.getByRole('button', { name: 'Сохранить', exact: true })
  await dialog.getByLabel('Тип', { exact: true }).selectOption('telegram')
  await url.fill('https://fixture.invalid/not-telegram')
  await save.click()
  await expect(url).toBeFocused()
  await expect(dialog.getByRole('alert')).toContainText('t.me')
  await expect(url).toHaveAttribute('aria-invalid', 'true')
  await expect(url).toBeInViewport()
  await evidence(page, 'source-invalid-mobile')
  await url.fill('https://t.me/fixture')
  const name = dialog.getByLabel('Имя', { exact: true })
  await name.fill('')
  await save.click()
  await expect(name).toBeFocused()
  await expect(dialog.getByRole('alert')).toContainText(/обязательн/i)
  expect(api.writes).toEqual([])
})

test('Today combines advanced filters and reset restores the default current scope', async ({ page }) => {
  const state: State = { role: 'chief_editor', articles: [
    article('match-current', 'review'),
    article('wrong-topic', 'new', { categoryId: 'food' }),
    article('wrong-author', 'writing', { authorId: 'some-other-user' }),
    article('wrong-language', 'rework', { title: { ru: 'Wrong language', kk: '', en: '' } }),
    article('wrong-date', 'rejected', { updatedAt: '2026-12-01T08:00:00Z' }),
    article('archive', 'published'),
  ] }
  await stub(page, editorial!, state)
  await page.goto(editorial! + '/today')
  const toolbar = page.locator('.main-content .toolbar').first()
  const count = page.locator('.section-head .count-inline')
  await expect(count).toHaveText('5')
  await toolbar.getByRole('combobox', { name: 'Рубрика' }).selectOption('science')
  await expect(count).toHaveText('4')
  await toolbar.getByRole('button', { name: /^Фильтры/ }).click()
  const advanced = page.locator('#article-extra-filters')
  await advanced.getByRole('combobox', { name: 'Автор' }).selectOption(user('editor').id)
  await expect(count).toHaveText('3')
  await advanced.locator('select').nth(1).selectOption('kk')
  await expect(count).toHaveText('2')
  await advanced.locator('input[type=date]').first().fill('2026-12-08')
  await advanced.locator('input[type=date]').last().fill('2026-12-08')
  await expect(count).toHaveText('1')
  await expect(page.getByRole('link', { name: /match-current/ })).toBeVisible()
  await toolbar.getByRole('textbox', { name: 'Поиск' }).fill('missing')
  await expect(count).toHaveText('0')
  await page.getByRole('button', { name: 'Сбросить фильтры', exact: true }).click()
  await expect(count).toHaveText('5')
  await expect(toolbar.getByRole('combobox', { name: 'Статус' })).toHaveValue('current')
  await expect(toolbar.getByRole('combobox', { name: 'Рубрика' })).toHaveValue('')
  await expect(advanced.locator('select').nth(0)).toHaveValue('')
  await expect(advanced.locator('select').nth(1)).toHaveValue('')
  await expect(advanced.locator('input[type=date]').first()).toHaveValue('')
  await expect(advanced.locator('input[type=date]').last()).toHaveValue('')
  await page.goto(editorial! + '/today?status=published')
  await expect(count).toHaveText('1')
  await expect(page.getByRole('link', { name: /archive/ })).toBeVisible()
})

test('technical administrator empty queue does not recommend forbidden creation', async ({ page }) => {
  await stub(page, editorial!, { role: 'technical_admin' })
  await page.goto(editorial! + '/today')
  const empty = page.locator('.main-content .empty').first()
  await expect(empty.getByRole('heading')).toHaveText('Нет материалов в работе')
  await expect(empty.getByRole('button', { name: 'Новый материал', exact: true })).toHaveCount(0)
  await expect(empty).not.toContainText('Добавьте новый материал')
  await expect(empty.getByRole('link', { name: 'Материалы', exact: true })).toBeVisible()
})

for (const role of ['author', 'editor', 'chief_editor']) {
  test(`Hermes cannot query settings or jobs for ${role} without admin authority`, async ({ page }) => {
    const api = await stub(page, hermes!, { role })
    await page.goto(hermes! + '/errors')
    await expect(page.getByRole('heading', { name: 'Нужен доступ к рабочему пространству' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Повторить', exact: true })).toHaveCount(0)
    expect(api.reads.filter(path => path.startsWith('/admin/'))).toEqual([])
    expect(api.writes).toEqual([])
  })
}

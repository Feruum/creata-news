import { expect, test } from '@playwright/test'
import type { AuthState, Source } from '@creata/contracts'

const configuredURL = process.env.CREATA_HERMES_SOURCE_FIXTURE_URL ||
  (process.env.CREATA_ENV === 'test' ? process.env.CREATA_HERMES_TEST_URL : undefined)
function loopbackURL(value?: string) {
  if (!value) return undefined
  try {
    const url = new URL(value)
    if (['http:', 'https:'].includes(url.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && !url.username && !url.password) return value
  } catch {}
}
const fixtureURL = loopbackURL(configuredURL)
test.use({ baseURL: fixtureURL, reducedMotion: 'reduce', screenshot: 'only-on-failure' })
test.skip(!fixtureURL, 'Requires the disposable Hermes frontend with intercepted API fixtures')

const initialSource: Source = {
  id: 'source-trust-fixture', name: 'QA reviewed source', url: 'https://example.invalid/qa-source',
  type: 'rss', trust: 'trusted', active: true, intervalMinutes: 60, locale: 'ru', topics: [],
}
const pausedSource: Source = {
  ...initialSource, id: 'source-paused-fixture', name: 'QA paused ordinary source', url: 'https://example.invalid/qa-paused',
  trust: 'unreviewed', active: false,
}
const session: AuthState = {
  user: {
    id: 'fixture-admin', name: 'Hermes fixture admin', roles: ['admin'], locale: 'ru',
    stage: 'building', topics: [], verticals: [], frequency: 'daily', paused: false, telegramLinked: false,
  },
  csrfToken: 'fixture-only', providers: { google: false, telegram: false },
}

function gate() {
  let open!: () => void
  const promise = new Promise<void>(resolve => { open = resolve })
  return { promise, open }
}

test('source writes cannot overlap and a confirmed restriction survives slow list refreshes', async ({ page, context, baseURL }) => {
  let source = initialSource, holdReads = false
  const held: Array<{ trust: Source['trust']; release: ReturnType<typeof gate>; finished: ReturnType<typeof gate> }> = []
  const releaseToggle = gate(), releaseSave = gate()
  let toggleWrites = 0, formWrites = 0
  const unexpected: string[] = []
  const pageErrors: string[] = []
  const origin = new URL(baseURL!).origin
  page.on('pageerror', error => pageErrors.push(error.message))
  // Every API call is fulfilled from fixtures; even accidental unrecognized
  // calls cannot reach the ordinary API or an external provider.
  await context.route('**/*', async route => {
    const url = new URL(route.request().url()), method = route.request().method()
    if (url.origin !== origin) return route.abort()
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const path = url.pathname.replace('/api/creata/v1', '')
    if (method === 'GET' && path === '/auth/me') return route.fulfill({ json: session })
    if (method === 'GET' && path === '/public/categories') return route.fulfill({ json: { items: [] } })
    if (method === 'GET' && path === '/admin/source-discovery') return route.fulfill({ json: { enabled: false, items: [] } })
    if (method === 'GET' && path === '/admin/jobs') return route.fulfill({ json: { items: [] } })
    if (method === 'GET' && path === '/admin/sources') {
      const snapshot = { items: [source, pausedSource] }
      if (!holdReads) return route.fulfill({ json: snapshot })
      const read = { trust: source.trust, release: gate(), finished: gate() }
      held.push(read)
      await read.release.promise
      try { await route.fulfill({ json: snapshot }) } catch { /* An aborted stale read cannot overwrite the cache. */ }
      finally { read.finished.open() }
      return
    }
    if (method === 'PATCH' && path === '/admin/sources/' + initialSource.id) {
      const patch = route.request().postDataJSON()
      if (patch.trust === undefined && patch.active === false) {
        const response = source = { ...source, active: false }
        toggleWrites++
        await releaseToggle.promise
        return route.fulfill({ json: response })
      }
      if (patch.trust === 'restricted' && patch.active === false) {
        const response = source = { ...source, ...patch }
        formWrites++
        await releaseSave.promise
        return route.fulfill({ json: response })
      }
      return route.fulfill({ status: 400, json: { error: 'Expected deactivation or explicit restriction' } })
    }
    unexpected.push(method + ' ' + path)
    return route.fulfill({ status: 500, json: { error: 'Unexpected fixture request' } })
  })

  await page.clock.install()
  await page.goto('/sources')
  const card = page.locator('.source-card').filter({ has: page.getByRole('heading', { name: initialSource.name, exact: true }) })
  const run = card.getByRole('button', { name: 'Собрать сейчас', exact: true })
  const check = card.getByRole('button', { name: 'Проверить', exact: true })
  const edit = card.getByRole('button', { name: 'Редактировать', exact: true })
  const toggle = card.locator('.status-toggle')
  const form = page.getByRole('dialog')
  try {
    await expect(run).toBeEnabled({ timeout: 20000 })
    await toggle.click()
    await expect.poll(() => toggleWrites).toBe(1)
    await expect(toggle).toBeDisabled()
    await expect(edit).toBeDisabled()
    await expect(run).toBeDisabled()
    await expect(check).toBeDisabled()

    // The pending write belongs to the QueryClient even if the SourcesPage
    // is unmounted by an in-app route change.
    await page.getByRole('link', { name: 'Задания', exact: true }).click()
    await expect(page).toHaveURL(/\/jobs$/)
    await page.getByRole('link', { name: 'Источники', exact: true }).click()
    await expect(page).toHaveURL(/\/sources$/)
    await expect(toggle).toBeDisabled()
    await expect(edit).toBeDisabled()
    releaseToggle.open()
    await expect(card.getByRole('button', { name: 'Выключен', exact: true })).toBeEnabled()
    await expect(edit).toBeEnabled()
    await expect(run).toBeEnabled()
    await expect(check).toBeEnabled()

    await edit.click()
    await form.getByLabel('Доверие к источнику', { exact: true }).selectOption('restricted')
    await expect(form.getByLabel('Включён', { exact: true })).not.toBeChecked()
    holdReads = true
    // Advance the real query's existing 20-second polling timer; keep that
    // pre-commit response and every subsequent revalidation pending.
    await page.clock.fastForward(21_000)
    await expect.poll(() => held.some(read => read.trust === 'trusted')).toBe(true)
    const save = form.getByRole('button', { name: 'Сохранить', exact: true })
    await save.click()
    await expect.poll(() => formWrites).toBe(1)
    await expect(save).toBeDisabled()
    await expect(form.getByRole('button', { name: 'Отмена', exact: true })).toBeDisabled()
    await expect(form.getByRole('button', { name: 'Закрыть', exact: true })).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(form).toBeVisible()
    await form.getByLabel('Имя', { exact: true }).press('Enter')
    releaseSave.open()
    await expect(form).toHaveCount(0)
    await expect(run).toBeDisabled()
    await expect(check).toBeDisabled()
    await expect(card.getByRole('button', { name: 'Выключен', exact: true })).toBeDisabled()
    await expect(card.getByText('Ограничен', { exact: true })).toBeVisible()
    await expect(edit).toBeEnabled()

    const staleReads = held.filter(read => read.trust === 'trusted')
    staleReads.forEach(read => read.release.open())
    await Promise.all(staleReads.map(read => read.finished.promise))
    await expect(run).toBeDisabled()
    await expect(check).toBeDisabled()
    const ordinary = page.locator('.source-card').filter({ has: page.getByRole('heading', { name: pausedSource.name, exact: true }) })
    await expect(ordinary.getByRole('button', { name: 'Собрать сейчас', exact: true })).toBeEnabled()
    await expect(ordinary.getByRole('button', { name: 'Проверить', exact: true })).toBeEnabled()
  } finally {
    releaseToggle.open()
    releaseSave.open()
    holdReads = false
    held.forEach(read => read.release.open())
    await Promise.all(held.map(read => read.finished.promise))
  }
  expect(toggleWrites).toBe(1)
  expect(formWrites).toBe(1)
  expect(unexpected).toEqual([])
  expect(pageErrors).toEqual([])
})

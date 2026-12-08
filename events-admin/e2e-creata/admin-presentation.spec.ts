import { expect, test, type Locator, type Page } from '@playwright/test'
import type { Article, AuthState, Job, LaunchSubmission } from '@creata/contracts'

const fixtureId = process.env.CREATA_UI_FIXTURE_ID
const editorial = process.env.CREATA_EDITORIAL_TEST_URL
const hermes = process.env.CREATA_HERMES_TEST_URL
const loopback = (value?: string) => {
  try { const url = new URL(value || ''); return ['http:', 'https:'].includes(url.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && !url.username && !url.password }
  catch { return false }
}
test.skip(!fixtureId || !loopback(editorial) || !loopback(hermes), 'Requires a disposable, identity-verified local UI fixture')
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: 'reduce' })
test.beforeEach(async ({ page }) => {
  const allowed = new Set([editorial, hermes, process.env.CREATA_WEB_TEST_URL].filter(loopback).map(value => new URL(value!).origin))
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    return !['http:', 'https:'].includes(url.protocol) || allowed.has(url.origin) ? route.continue() : route.abort()
  })
})

async function login(page: Page, origin: string, path: string, role: 'admin' | 'chief_editor') {
  // Refuse to make even the dev login mutation against the ordinary local environment.
  const identity = async () => {
    const response = await page.request.get(origin + '/api/creata/v1/auth/me')
    expect(response.ok()).toBe(true)
    expect(response.headers()['x-creata-verify-instance']).toBe(fixtureId)
    return await response.json() as AuthState
  }
  await identity()
  await page.goto(origin + path)
  if (!(await identity()).user?.roles.includes(role)) {
    await page.getByLabel('Роль', { exact: true }).selectOption(role)
    await page.getByRole('button', { name: 'Войти в локальной разработке', exact: true }).click()
  }
  await expect.poll(async () => (await identity()).user?.roles).toContain(role)
  await expect(page.locator('.main-content')).toBeVisible()
}

const timestamp = '2026-12-01T12:00:00Z'
const jobs: Job[] = [
  { id: 'presentation-job-1', kind: 'discover_sources', status: 'failed', payload: { note: 'Поиск источников для проверки мобильной очереди' }, attempts: 3, error: 'QA worker unavailable', createdAt: timestamp, updatedAt: timestamp },
  { id: 'presentation-job-3', kind: 'translate', status: 'not_configured', payload: { note: 'Перевод для локальной проверки' }, attempts: 1, error: 'not_configured', createdAt: timestamp, updatedAt: timestamp },
  { id: 'presentation-job-2', kind: 'collect', status: 'succeeded', payload: { source: { name: 'Длинное имя источника операторской очереди' } }, attempts: 1, createdAt: timestamp, updatedAt: timestamp },
]
async function usePresentationJobs(page: Page) {
  // Deterministic, contract-shaped results only for the read endpoints; no job
  // is enqueued or mutated to test responsive layout and opening its details.
  for (const endpoint of ['jobs', 'runs']) {
    await page.route('**/api/creata/v1/admin/' + endpoint, async route => {
      if (route.request().method() !== 'GET') return route.continue()
      return route.fulfill({ json: { items: jobs, total: jobs.length } })
    })
  }
}

async function assertReadable(locator: Locator) {
  await expect(locator).toBeVisible()
  const contrast = await locator.evaluate(node => {
    const parse = (color: string) => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 1
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 1, 1)
      const rgb = ctx.getImageData(0, 0, 1, 1).data
      return [rgb[0], rgb[1], rgb[2], rgb[3] / 255]
    }
    const blend = (front: number[], back: number[]) => {
      const alpha = front[3] + back[3] * (1 - front[3])
      if (alpha === 0) return [0, 0, 0, 0]
      return [...front.slice(0, 3).map((value, i) => (value * front[3] + back[i] * back[3] * (1 - front[3])) / alpha), alpha]
    }
    const layers: number[][] = []
    for (let element: Element | null = node; element; element = element.parentElement) {
      const layer = parse(getComputedStyle(element).backgroundColor)
      layers.push(layer)
      if (layer[3] === 1) break
    }
    const background = layers.reduceRight((back, front) => blend(front, back), [255, 255, 255, 1])
    const foreground = blend(parse(getComputedStyle(node).color), background)
    const luminance = (rgb: number[]) => rgb.slice(0, 3).map(x => x / 255)
      .map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4)
      .reduce((sum, x, i) => sum + x * [.2126, .7152, .0722][i], 0)
    const a = luminance(foreground), b = luminance(background)
    return { ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05), foreground, background, label: node.textContent }
  })
  expect(contrast.ratio, JSON.stringify(contrast)).toBeGreaterThanOrEqual(4.5)
}

async function assertNoHorizontalTableScroll(table: Locator) {
  await expect(table).toBeVisible()
  const metrics = await table.evaluate(node => {
    const parent = node.parentElement!
    const panel = parent.parentElement!
    return { inner: parent.scrollWidth - parent.clientWidth, outer: panel.scrollWidth - panel.clientWidth, document: document.documentElement.scrollWidth - innerWidth }
  })
  expect(metrics.inner, JSON.stringify(metrics)).toBeLessThanOrEqual(1)
  expect(metrics.outer, JSON.stringify(metrics)).toBeLessThanOrEqual(1)
  expect(metrics.document, JSON.stringify(metrics)).toBeLessThanOrEqual(1)
}

test('persisted dark and light themes keep published status readable on actual surfaces', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await login(page, editorial!, '/articles', 'chief_editor')
  const badge = page.locator('.badge.published').first()
  await expect(badge).toBeVisible()
  const original = (await page.request.get(editorial! + '/api/creata/v1/auth/me').then(r => r.json()) as AuthState).user?.adminTheme || 'light'
  try {
    for (const theme of ['dark', 'light'] as const) {
      const toggle = page.getByRole('button', { name: 'Сменить тему', exact: true })
      if (await page.locator('html').getAttribute('data-theme') === 'cats') {
        await toggle.click()
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
      }
      if (await page.locator('html').getAttribute('data-theme') !== theme) await toggle.click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await page.reload()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await assertReadable(badge)
    }
  } finally {
    const session = await page.request.get(editorial! + '/api/creata/v1/auth/me').then(r => r.json()) as AuthState
    if (session.csrfToken && session.user?.adminTheme !== original) {
      await page.request.patch(editorial! + '/api/creata/v1/account', { headers: { 'X-CSRF-Token': session.csrfToken }, data: { adminTheme: original } })
    }
  }
})


test('Hermes error and warning status text stays readable with persisted dark and light themes', async ({ page }) => {
  await usePresentationJobs(page)
  await login(page, hermes!, '/jobs', 'admin')
  const original = (await page.request.get(hermes! + '/api/creata/v1/auth/me').then(r => r.json()) as AuthState).user?.adminTheme || 'light'
  try {
    for (const theme of ['dark', 'light'] as const) {
      const toggle = page.getByRole('button', { name: 'Сменить тему', exact: true })
      if (await page.locator('html').getAttribute('data-theme') === 'cats') {
        await toggle.click()
        await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
      }
      if (await page.locator('html').getAttribute('data-theme') !== theme) await toggle.click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await page.reload()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await assertReadable(page.locator('.badge.failed').first())
      await assertReadable(page.locator('.badge.not_configured').first())
      await assertReadable(page.locator('.badge.succeeded').first())
      await page.getByRole('row').filter({ hasText: jobs[0].payload.note as string }).getByRole('button', { name: 'Подробности', exact: true }).click()
      const dialog = page.getByRole('dialog')
      await expect(dialog).toContainText(jobs[0].payload.note as string)
      const diagnostics = dialog.getByText('Технические подробности', { exact: true })
      await expect(diagnostics).toBeVisible()
      await diagnostics.click()
      await assertReadable(dialog.getByText(jobs[0].error!, { exact: true }).first())
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
    }
  } finally {
    const session = await page.request.get(hermes! + '/api/creata/v1/auth/me').then(r => r.json()) as AuthState
    if (session.csrfToken && session.user?.adminTheme !== original) {
      await page.request.patch(hermes! + '/api/creata/v1/account', { headers: { 'X-CSRF-Token': session.csrfToken }, data: { adminTheme: original } })
    }
  }
})

test('Hermes jobs and errors retain row identity, status and details at narrow widths', async ({ page }) => {
  await usePresentationJobs(page)
  await login(page, hermes!, '/jobs', 'admin')
  for (const path of ['/jobs', '/errors', '/runs']) {
    await page.goto(hermes! + path)
    const table = page.getByRole('table')
    const row = table.getByRole('row').filter({ hasText: jobs[0].payload.note as string })
    const identity = row.getByRole('button', { name: 'Поиск источников', exact: true })
    const details = row.getByRole('button', { name: 'Подробности', exact: true })
    for (const width of [320, 390, 768]) {
      await page.setViewportSize({ width, height: 844 })
      await assertNoHorizontalTableScroll(table)
      await expect(row).toContainText('Ошибка')
      await expect(identity).toBeVisible()
      await expect(details).toBeVisible()
      expect((await identity.boundingBox())?.width).toBeGreaterThan(125)
      expect(await table.getByRole('columnheader').count()).toBeGreaterThanOrEqual(4)
    }
    await details.press('Enter')
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText(jobs[0].payload.note as string)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(details).toBeFocused()
    await page.setViewportSize({ width: 1440, height: 1000 })
    await expect(table).toHaveCSS('display', 'table')
    await expect(row).toHaveCSS('display', 'table-row')
  }
})

test('article and opportunity lists remain real tables on desktop without horizontal scrolling on narrow screens', async ({ page }) => {
  await login(page, editorial!, '/articles', 'chief_editor')
  for (const path of ['/articles', '/opportunities']) {
    await page.goto(editorial! + path)
    const table = page.getByRole('table')
    for (const width of [320, 390, 768]) {
      await page.setViewportSize({ width, height: 844 })
      await assertNoHorizontalTableScroll(table)
      const row = table.locator('tbody tr').first()
      await expect(row.locator('.row-title')).toBeVisible()
      await expect(row.locator('.badge').first()).toBeVisible()
      const control = row.locator(path === '/articles' ? 'a.row-title' : '.external-link')
      await expect(control).toBeVisible()
      expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(44)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
    await page.setViewportSize({ width: 1440, height: 1000 })
    await expect(table).toHaveCSS('display', 'table')
  }
})

test('the explicit board keeps each status group readable and avoids a horizontal swipe-only lane on a phone', async ({ page }) => {
  await login(page, editorial!, '/articles', 'chief_editor')
  // Keep the real seeded article records, but display several status groups
  // even if the isolated database currently contains only published articles.
  const { items: seeded } = await page.request.get(editorial! + '/api/creata/v1/admin/articles').then(response => response.json()) as { items: Article[] }
  expect(seeded.length).toBeGreaterThan(2)
  const items: Article[] = seeded.map((item, index) => index === 0 ? { ...item, status: 'review' } : index === 1 ? { ...item, status: 'rework' } : item)
  await page.route('**/api/creata/v1/admin/articles', route => route.fulfill({ json: { items, total: items.length } }))
  await page.reload()
  await page.getByRole('button', { name: 'Канбан', exact: true }).click()
  const board = page.locator('.kanban')
  await expect(board).toBeVisible()
  expect(await board.locator('.kanban-column').count()).toBeGreaterThanOrEqual(3)
  expect(await board.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
  const status = board.locator('.kanban-column').filter({ hasText: 'Опубликовано' })
  await expect(status.locator('.story-card').first()).toBeVisible()
  await page.setViewportSize({ width: 1440, height: 1000 })
  await expect(board).toHaveCSS('display', 'flex')
})

test('narrow Hermes header, navigation and source actions are touch-sized and legible in every UI locale', async ({ page }) => {
  await login(page, hermes!, '/sources', 'admin')
  await page.setViewportSize({ width: 320, height: 740 })
  const localeSelect = page.locator('.original-locale-select')
  for (const locale of ['ru', 'kk', 'en']) {
    await localeSelect.selectOption(locale)
    for (const control of [localeSelect, page.locator('[data-sidebar=trigger]'), page.locator('.original-site-header [data-slot=button]').last(), page.locator('.page-actions .button').first()]) {
      await expect(control).toBeVisible()
      const box = await control.boundingBox()
      expect(box?.height).toBeGreaterThanOrEqual(44)
      expect(box?.width).toBeGreaterThanOrEqual(44)
    }
    await page.locator('[data-sidebar=trigger]').tap()
    const menu = page.getByRole('dialog')
    const nav = menu.locator('a[data-sidebar=menu-button]').nth(1)
    await expect(nav).toBeVisible()
    expect((await nav.boundingBox())?.height).toBeGreaterThanOrEqual(44)
    expect(parseFloat(await nav.evaluate(node => getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(12)
    const label = menu.locator('[data-sidebar=group-label]').first()
    expect(parseFloat(await label.evaluate(node => getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(12)
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
})

test('source submit stays in reach while native required validation reveals the first invalid field', async ({ page }) => {
  await login(page, hermes!, '/sources', 'admin')
  const open = page.getByRole('button', { name: 'Добавить источник', exact: true }).first()
  await open.click()
  const dialog = page.getByRole('dialog')
  const save = dialog.getByRole('button', { name: 'Сохранить', exact: true })
  const firstRequired = dialog.locator('input[required]').first()
  await expect(save).toBeInViewport({ ratio: 1 })
  await dialog.getByText('Включён', { exact: true }).last().scrollIntoViewIfNeeded()
  await expect(save).toBeInViewport({ ratio: 1 })
  await save.click()
  await expect(firstRequired).toBeFocused()
  await expect(firstRequired).toBeInViewport({ ratio: 1 })
  await expect(save).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(open).toBeFocused()
})

const reviewItem: LaunchSubmission = {
  id: 'presentation-launch', name: 'QA review of a long launch', tagline: { ru: 'Предварительные сведения', kk: '', en: '' },
  description: { ru: ('Подробное описание локальной тестовой заявки с достаточным текстом для прокрутки. ').repeat(32), kk: '', en: '' },
  team: { ru: 'Команда локальной проверки', kk: '', en: '' }, url: 'https://example.invalid', launchDate: '2026-12-01',
  country: 'KZ', categoryId: '', photo: '', status: 'in_review', revision: 1, createdAt: timestamp, updatedAt: timestamp,
}

test('long launch review keeps both actions visible and explains unavailable return without feedback', async ({ page }) => {
  await page.route('**/api/creata/v1/admin/launch-submissions', route => route.fulfill({ json: { items: [reviewItem], total: 1 } }))
  await login(page, editorial!, '/launches', 'chief_editor')
  const open = page.getByRole('button', { name: 'Проверить заявку · ' + reviewItem.name })
  await open.click()
  const dialog = page.getByRole('dialog', { name: reviewItem.name })
  const returnButton = dialog.getByRole('button', { name: 'Вернуть на доработку', exact: true })
  const publish = dialog.getByRole('button', { name: 'Опубликовать', exact: true })
  await expect(returnButton).toBeInViewport({ ratio: 1 })
  await expect(publish).toBeInViewport({ ratio: 1 })
  await expect(returnButton).toBeDisabled()
  await expect(returnButton).toHaveAccessibleDescription(/комментар/i)
  await expect(dialog.getByText(/Чтобы вернуть.*комментар/i)).toBeInViewport({ ratio: 1 })
  const feedback = dialog.getByLabel('Комментарий для основателя')
  await feedback.fill('Дополните описание.')
  await expect(feedback).toBeInViewport({ ratio: 1 })
  await expect(returnButton).toBeEnabled()
  await expect(publish).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(open).toBeFocused()
})

test('long import keeps submit and validation summary in view while retaining local staged files', async ({ page }) => {
  await login(page, editorial!, '/today', 'chief_editor')
  const toggle = page.getByTestId('today-intake-toggle')
  await toggle.click()
  const dialog = page.getByRole('dialog', { name: 'Импорт материалов' })
  const bulk = dialog.getByTestId('bulk-intake')
  const submit = bulk.getByTestId('bulk-submit')
  await expect(submit).toBeInViewport({ ratio: 1 })
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAE0lEQVR4nGPMjtzOAANMcBY6BwA3FwGB6WsTUAAAAABJRU5ErkJggg==', 'base64')
  await bulk.getByTestId('bulk-files').setInputFiles(Array.from({ length: 4 }, (_, index) => ({ name: `qa-image-${index}.png`, mimeType: 'image/png', buffer: png })))
  await expect(bulk.getByTestId('bulk-item')).toHaveCount(4)
  await expect(submit).toBeInViewport({ ratio: 1 })
  await submit.click()
  // Every photo is invalid locally: no API upload or publication is attempted.
  await expect(bulk.getByTestId('bulk-item').filter({ hasText: 'Укажите автора и права на фото.' })).toHaveCount(4)
  await expect(bulk.getByRole('alert').filter({ hasText: 'Укажите автора и права на фото.' })).toHaveCount(4)
  await expect(bulk.getByTestId('bulk-photo-credit').first()).toBeFocused()
  await expect(bulk.getByTestId('bulk-photo-credit').first()).toHaveAttribute('aria-invalid', 'true')
  await expect(bulk.locator('.bulk-footer').getByRole('status')).toContainText('4')
  await expect(bulk.locator('.bulk-footer').getByRole('status')).toBeInViewport({ ratio: 1 })
  await expect(submit).toBeInViewport({ ratio: 1 })
  await bulk.getByTestId('bulk-photo-rights').last().fill('Локальный тест')
  await expect(bulk.getByTestId('bulk-photo-rights').last()).toBeInViewport({ ratio: 1 })
  await expect(submit).toBeInViewport({ ratio: 1 })
  await dialog.getByRole('button', { name: 'Закрыть', exact: true }).click()
  await expect(dialog).toBeHidden()
  await toggle.click()
  await expect(bulk.getByTestId('bulk-item')).toHaveCount(4)
})

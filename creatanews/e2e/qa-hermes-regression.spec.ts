import { expect, test, type Page } from '@playwright/test'

test.use({ baseURL: process.env.CREATA_FULL_DEMO_TEST_URL, reducedMotion: 'reduce' })
test.skip(!process.env.CREATA_FULL_DEMO_TEST_URL, 'Requires the explicit full pipeline demo build')
test.describe.configure({ timeout: 120000 })

const demoStorageKey = 'creata:pipeline-demo:v1'

function sourceCard(page: Page, name: string) {
  return page.locator('.source-card').filter({ has: page.getByRole('heading', { name, exact: true }) })
}

async function createRestrictedSource(page: Page, name: string) {
  await page.goto('/hermes/sources')
  await page.getByRole('button', { name: 'Добавить источник', exact: true }).click()
  const form = page.getByRole('dialog')
  await form.getByLabel('Имя', { exact: true }).fill(name)
  await form.getByLabel('Ссылка', { exact: true }).fill('https://example.invalid/qa-hermes-feed')
  await form.getByLabel('Доверие к источнику', { exact: true }).selectOption('restricted')
  const active = form.getByLabel('Включён', { exact: true })
  await expect(active).not.toBeChecked()
  await expect(active).toBeDisabled()
  await form.getByRole('button', { name: 'Сохранить', exact: true }).click()
  const card = sourceCard(page, name)
  await expect(card).toBeVisible()
  return card
}

test('restricted source actions stay disabled until editorial trust is reviewed', async ({ page }) => {
  const marker = 'QA restricted source'
  const card = await createRestrictedSource(page, marker)
  const run = card.getByRole('button', { name: 'Собрать сейчас', exact: true })
  const check = card.getByRole('button', { name: 'Проверить', exact: true })
  const edit = card.getByRole('button', { name: 'Редактировать', exact: true })
  await expect(run).toBeDisabled()
  await expect(check).toBeDisabled()
  await expect(card.getByRole('button', { name: 'Выключен', exact: true })).toBeDisabled()
  await expect(card.locator('.source-details')).toContainText('Доверие к источнику')
  await expect(card.getByText('Ограничен', { exact: true })).toBeVisible()
  await expect(edit).toBeEnabled()
  const unreviewed = sourceCard(page, 'Creata News · demo')
  await expect(unreviewed.getByRole('button', { name: 'Выключен', exact: true })).toBeEnabled()
  await expect(unreviewed.getByRole('button', { name: 'Собрать сейчас', exact: true })).toBeEnabled()
  await expect(unreviewed.getByRole('button', { name: 'Проверить', exact: true })).toBeEnabled()

  await edit.click()
  const form = page.getByRole('dialog')
  await form.getByLabel('Доверие к источнику', { exact: true }).selectOption('trusted')
  // Pausing scheduling must not prohibit allowed manual checks/collection.
  await expect(form.getByLabel('Включён', { exact: true })).not.toBeChecked()
  await form.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(form).toHaveCount(0)
  await expect(card.getByRole('button', { name: 'Выключен', exact: true })).toBeEnabled()
  await expect(card.getByText('Ограничен', { exact: true })).toHaveCount(0)
  await expect(run).toBeEnabled()
  await expect(check).toBeEnabled()
  await check.click()
  await page.goto('/hermes/runs')
  const runRow = page.locator('tbody tr').filter({ hasText: marker }).filter({ hasText: 'Проверка источника' })
  await expect(runRow).toBeVisible()
  await expect(runRow.locator('.badge')).toHaveText('Завершено', { timeout: 25000 })

  // Restrict the now-trusted source again through the actual editor. The
  // committed response must disable the controls as soon as the form closes.
  await page.goto('/hermes/sources')
  await edit.click()
  await form.getByLabel('Доверие к источнику', { exact: true }).selectOption('restricted')
  await form.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(form).toHaveCount(0)
  await expect(run).toBeDisabled()
  await expect(check).toBeDisabled()
  await expect(card.getByRole('button', { name: 'Выключен', exact: true })).toBeDisabled()
  await expect(card.getByText('Ограничен', { exact: true })).toBeVisible()
})

test('an inconsistent legacy active restricted source can only be safely paused or edited', async ({ page }) => {
  const marker = 'QA legacy restricted source'
  await createRestrictedSource(page, marker)
  // Manufacture the otherwise-invalid persisted demo record solely to exercise
  // the defensive deactivation path; the actual API rejects this combination.
  await page.evaluate(({ key, name }) => {
    const state = JSON.parse(localStorage.getItem(key)!)
    const source = state.sources.find((item: { name: string }) => item.name === name)
    if (!source) throw Error('Expected the just-created demo source')
    source.active = true
    localStorage.setItem(key, JSON.stringify(state))
  }, { key: demoStorageKey, name: marker })
  await page.reload()
  const card = sourceCard(page, marker)
  await expect(card.getByRole('button', { name: 'Собрать сейчас', exact: true })).toBeDisabled()
  await expect(card.getByRole('button', { name: 'Проверить', exact: true })).toBeDisabled()
  await expect(card.getByRole('button', { name: 'Редактировать', exact: true })).toBeEnabled()
  const toggle = card.getByRole('button', { name: 'Включён', exact: true })
  await expect(toggle).toBeEnabled()
  await toggle.click()
  await expect(card.getByRole('button', { name: 'Выключен', exact: true })).toBeDisabled()
})

const failedSourceName = 'Центральная Азия · demo'
function failedCollection(page: Page) {
  return page.locator('tbody tr').filter({ hasText: failedSourceName }).filter({ hasText: 'Сбор материалов' })
}

test('the same open job details track retry, completion and result beyond the failed filter', async ({ page, context }) => {
  await page.goto('/hermes/errors')
  await page.getByLabel('Статус', { exact: true }).selectOption('failed')
  const row = failedCollection(page)
  await expect(row.locator('.badge')).toHaveText('Ошибка')
  await row.getByRole('button', { name: 'Подробности', exact: true }).click()
  const detail = page.getByRole('dialog')
  await expect(detail.locator('.job-detail-meta .badge')).toHaveText('Ошибка')
  await expect(detail.getByText('Попытки: 1', { exact: true })).toBeVisible()
  await expect(detail.locator('.form-error')).toContainText('Демонстрационная ошибка доступа')
  await expect(detail.getByRole('heading', { name: 'Результат', exact: true })).toHaveCount(0)

  // A second operator tab retries the real browser-local job while the first
  // tab keeps its details and originally selected filter open.
  const operator = await context.newPage()
  try {
    await operator.goto('/hermes/jobs')
    const retryRow = failedCollection(operator)
    await retryRow.getByRole('button', { name: 'Повторить', exact: true }).click()
    await expect(retryRow.locator('.badge')).toHaveText(/В очереди|Выполняется/)
  } finally {
    await operator.close()
  }
  await page.bringToFront()
  await expect(row).toHaveCount(0, { timeout: 25000 })
  await expect(detail).toBeVisible()
  await expect(detail.getByText('Попытки: 2', { exact: true })).toBeVisible()
  await expect(detail.locator('.form-error')).toHaveCount(0)
  await expect(detail.locator('.job-detail-meta .badge')).toHaveText('Завершено', { timeout: 25000 })
  await expect(detail.getByRole('heading', { name: 'Результат', exact: true })).toBeVisible()
  await expect(detail).toContainText('"collected": 1')
  await expect(detail).toContainText(failedSourceName)
})

test('a failed background poll leaves the selected job visible and offers recovery in its dialog', async ({ page }) => {
  await page.goto('/hermes/errors')
  await failedCollection(page).getByRole('button', { name: 'Подробности', exact: true }).click()
  const detail = page.getByRole('dialog')
  await expect(detail.locator('.job-detail-meta .badge')).toHaveText('Ошибка')
  // Simulate the real demo transport's storage-read failure, not a replacement
  // jobs response. The actual poll, retry and query-cache paths still execute.
  await page.evaluate(key => {
    const original = Storage.prototype.getItem
    Storage.prototype.getItem = function (name: string) {
      if (name === key) throw new DOMException('QA transient storage read failure', 'SecurityError')
      return original.call(this, name)
    }
    window.addEventListener('qa-restore-storage-read', () => { Storage.prototype.getItem = original }, { once: true })
  }, demoStorageKey)
  try {
    const alert = detail.getByRole('alert')
    await expect(alert).toContainText('Не удалось загрузить данные', { timeout: 15000 })
    await expect(detail.locator('.job-detail-meta .badge')).toHaveText('Ошибка')
    await expect(detail.getByText('Попытки: 1', { exact: true })).toBeVisible()
    await expect(detail).toContainText(failedSourceName)
  } finally {
    await page.evaluate(() => window.dispatchEvent(new Event('qa-restore-storage-read')))
  }
  await detail.getByRole('alert').getByRole('button', { name: 'Повторить', exact: true }).click()
  await expect(detail.getByRole('alert')).toHaveCount(0)
  await expect(detail.locator('.job-detail-meta .badge')).toHaveText('Ошибка')
})

test('the open job shows the current reconciliation reservation rather than an old form', async ({ page }) => {
  await page.goto('/hermes/sources')
  const source = sourceCard(page, 'Исследования и технологии · demo')
  await source.getByRole('button', { name: 'Проверить', exact: true }).click()
  await page.goto('/hermes/runs')
  await expect(page.locator('tbody tr').filter({ hasText: 'Исследования и технологии · demo' }).filter({ hasText: 'Проверка источника' })).toHaveCount(2)
  // The demo has no real paid AI handoff. These fixture records represent
  // reservation changes committed elsewhere, as observed by the real poll.
  const setReservation = (id: string | null) => page.evaluate(({ key, id }) => {
    const state = JSON.parse(localStorage.getItem(key)!)
    const job = state.jobs.find((item: { id: string }) => item.id === 'demo-job-failed')
    if (!job) throw Error('Expected the seeded demo failure')
    if (id) {
      job.requiresAIReconciliation = true
      job.aiReservationId = id
    } else {
      delete job.requiresAIReconciliation
      delete job.aiReservationId
    }
    job.updatedAt = new Date().toISOString()
    localStorage.setItem(key, JSON.stringify(state))
  }, { key: demoStorageKey, id })

  await setReservation('qa-reservation-a')
  await page.goto('/hermes/errors')
  const row = failedCollection(page)
  const retry = row.getByRole('button', { name: 'Повторить', exact: true })
  await expect(retry).toBeDisabled()
  await row.getByRole('button', { name: 'Подробности', exact: true }).click()
  const detail = page.getByRole('dialog')
  const proof = detail.getByLabel('Доказательство (запись или ссылка)', { exact: true })
  await expect(detail.getByText('qa-reservation-a', { exact: true })).toBeVisible()
  await proof.fill('Evidence applies only to reservation A')

  await setReservation('qa-reservation-b')
  await expect(detail.getByText('qa-reservation-b', { exact: true })).toBeVisible({ timeout: 15000 })
  await expect(proof).toHaveValue('')
  await expect(detail.getByText('qa-reservation-a', { exact: true })).toHaveCount(0)
  await setReservation(null)
  await expect(detail.getByRole('heading', { name: 'Согласование платного вызова AI' })).toHaveCount(0, { timeout: 15000 })
  await expect(detail.locator('.job-detail-meta .badge')).toHaveText('Ошибка')
  await expect(detail).toContainText(failedSourceName)
  await detail.getByRole('button', { name: 'Закрыть', exact: true }).click()
  await expect(retry).toBeEnabled()
})

test('Hermes opens the actual generated draft in a new editorial tab', async ({ page }) => {
  await page.goto('/editorial/bank')
  const story = page.locator('tbody tr').filter({ has: page.getByRole('button', { name: 'Взять в работу', exact: true }) }).first()
  const storyTitle = await story.locator('button.row-title').innerText()
  await story.getByRole('button', { name: 'Взять в работу', exact: true }).click()
  await expect(page).toHaveURL(/\/editorial\/articles\/[^/]+$/)
  const articlePath = new URL(page.url()).pathname

  await page.goto('/hermes/jobs')
  const row = page.locator('tbody tr').filter({ hasText: storyTitle }).filter({ hasText: 'Черновик' })
  await expect(row.locator('.badge')).toHaveText('Завершено', { timeout: 25000 })
  await row.getByRole('button', { name: 'Подробности', exact: true }).click()
  const detail = page.getByRole('dialog')
  await expect(detail).toContainText('"costUsd": 0.0042')
  const link = detail.getByRole('link', { name: 'Открыть материал' })
  await expect(link).toHaveAttribute('href', articlePath)
  await expect(link).toHaveAttribute('target', '_blank')
  const [article] = await Promise.all([page.waitForEvent('popup'), link.click()])
  try {
    await expect(article).toHaveURL(new URL(articlePath, page.url()).href)
    await expect(article.getByRole('button', { name: 'Одобрить', exact: true })).toBeVisible({ timeout: 15000 })
  } finally {
    await article.close()
  }
})

test('the saved newspaper preview link opens the rendered issue', async ({ page }) => {
  const title = 'QA saved newspaper preview'
  await page.goto('/editorial/newspapers')
  await page.getByRole('button', { name: 'Создать выпуск', exact: true }).click()
  const form = page.getByRole('dialog')
  await form.getByLabel('Номер выпуска', { exact: true }).fill('99')
  await form.getByLabel('Название выпуска', { exact: true }).fill(title)
  await form.getByLabel('Месяц выпуска', { exact: true }).fill('2026-12')
  await form.getByRole('button', { name: 'Создать выпуск', exact: true }).click()
  await expect(page).toHaveURL(/\/editorial\/newspapers\/[^/]+$/)
  const issueId = new URL(page.url()).pathname.split('/').at(-1)!
  const article = page.locator('.newspaper-picker-item').first()
  const articleTitle = await article.locator('span').first().innerText()
  await article.getByRole('button', { name: 'Добавить в выпуск', exact: true }).click()
  const link = page.getByRole('link', { name: 'Предпросмотр', exact: true })
  await expect(link).toHaveCount(0)
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeDisabled()
  const previewPath = '/ru/gazeta/preview/' + issueId
  await expect(link).toHaveAttribute('href', previewPath)
  await expect(link).toHaveAttribute('target', '_blank')
  const [preview] = await Promise.all([page.waitForEvent('popup'), link.click()])
  try {
    await expect(preview).toHaveURL(new URL(previewPath, page.url()).href)
    await expect(preview.locator('.newspaper-issue')).toContainText(title, { timeout: 15000 })
    await expect(preview.getByRole('heading', { name: articleTitle, exact: true, level: 1 })).toBeVisible()
  } finally {
    await preview.close()
  }
})

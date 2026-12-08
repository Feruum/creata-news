import { expect, test } from '@playwright/test'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { promisify } from 'node:util'

test.skip(process.env.CREATA_ENV !== 'test' || !process.env.CREATA_TEST_API_ORIGIN || !process.env.CREATA_EDITORIAL_TEST_URL || !process.env.CREATA_WORKER_TOKEN,
  'Requires an isolated editorial pipeline with a fixture provider')

test('manual article translates automatically, preserves existing copy and unlocks approval', async ({ page }) => {
  const apiOrigin = process.env.CREATA_TEST_API_ORIGIN!
  const health = await page.request.get(`${apiOrigin}/health`)
  expect(health.headers()['x-creata-verify-instance']).toMatch(/^verify_[a-f0-9]{16}$/)

  await page.goto('/articles')
  await page.getByLabel('Роль', { exact: true }).selectOption('admin')
  await page.getByRole('button', { name: 'Войти в локальной разработке', exact: true }).click()
  await expect(page.locator('.page-actions').getByRole('button', { name: 'Новый материал', exact: true })).toBeVisible()
  const adminApi = '/api/creata/v1'
  const session = await (await page.request.get(`${adminApi}/auth/me`)).json()
  const headers = { 'X-CSRF-Token': session.csrfToken, Origin: new URL(page.url()).origin }
  const settings = await (await page.request.get(`${adminApi}/admin/settings`)).json()
  expect(settings.ai.keyConfigured).toBe(false)

  const marker = randomUUID().slice(0, 8)
  const originalTitle = `Новая лаборатория ${marker}`
  const originalBody = 'Лаборатория открылась в понедельник.'
  const reviewedTitle = 'Редактор жазған тақырып'
  const result = { title: { en: `New laboratory ${marker}` }, body: { kk: 'Зертхана дүйсенбіде ашылды.', en: 'The laboratory opened on Monday.' } }
  let providerCalls = 0
  const fixture = createServer(async (request, response) => {
    try {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      const payload = JSON.parse(Buffer.concat(chunks).toString())
      const prompt: string = payload.messages[1].content
      const input = JSON.parse(prompt.split('<SOURCE_DATA>\n')[1].split('\n</SOURCE_DATA>')[0])
      expect(input).toEqual({ sourceLocale: 'ru', fields: {
        title: { text: originalTitle, targets: ['en'] }, body: { text: originalBody, targets: ['kk', 'en'] },
      } })
      providerCalls++
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }], usage: { prompt_tokens: 100, completion_tokens: 100 } }))
    } catch {
      response.writeHead(400).end('Unexpected translation request')
    }
  })
  fixture.listen(0, '127.0.0.1')
  await once(fixture, 'listening')
  const outbox = mkdtempSync(resolve(tmpdir(), 'creata-translation-'))
  try {
    const configured = await page.request.patch(`${adminApi}/admin/settings`, { headers, data: { ai: {
      endpoint: `http://127.0.0.1:${(fixture.address() as AddressInfo).port}/v1`, model: 'translation-fixture', apiKey: 'fixture-only',
      dailyBudgetUsd: 5, inputPricePerMillion: 1, outputPricePerMillion: 2,
    } } })
    await expect(configured).toBeOK()
    await page.locator('.page-actions').getByRole('button', { name: 'Новый материал', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Заголовок', { exact: true }).fill(originalTitle)
    await dialog.getByLabel('Рубрика', { exact: true }).selectOption('ai')
    await dialog.getByRole('button', { name: 'Новый материал', exact: true }).click()
    await expect(page).toHaveURL(/\/articles\/[^/]+$/)
    const articleId = new URL(page.url()).pathname.split('/').at(-1)!
    const editor = page.locator('.editor-main')
    const footer = page.locator('.article-workspace-controls')
    await expect(editor).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Замечания проверки', exact: true })).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Связанные возможности', exact: true })).toHaveCount(0)
    await expect(footer.getByRole('button', { name: 'Одобрить', exact: true })).toBeDisabled()
    await expect(editor.getByRole('button', { name: 'Перевести на остальные языки', exact: true })).toHaveCount(0)
    const readiness = editor.getByRole('region', { name: 'Перед публикацией' })
    await expect(readiness.getByRole('button', { name: 'RU · Текст статьи', exact: true })).toBeVisible()
    await expect(readiness.getByRole('button', { name: 'ҚАЗ · Заголовок, Текст статьи', exact: true })).toBeVisible()
    await expect(readiness.getByRole('button', { name: 'EN · Заголовок, Текст статьи', exact: true })).toBeVisible()
    await expect(footer.getByRole('button', { name: 'Одобрить', exact: true })).toHaveAttribute('aria-describedby', 'article-publication-readiness')
    await expect(footer.getByText('Автоперевод после сохранения заголовка и текста.', { exact: true })).toBeHidden()
    await expect(footer.getByTestId('article-autosave-status')).toHaveAttribute('data-state', 'saved')
    await expect(footer.getByTestId('article-autosave-status')).toBeHidden()
    await editor.getByRole('button', { name: 'ҚАЗ', exact: true }).click()
    await editor.getByLabel('Заголовок', { exact: true }).fill(reviewedTitle)
    await editor.getByRole('button', { name: 'RU', exact: true }).click()
    const queuedResponse = page.waitForResponse(response => response.url().endsWith(`/articles/${articleId}/translate`), { timeout: 20_000 })
    await editor.getByLabel('Текст статьи', { exact: true }).fill(originalBody)
    const queued = await queuedResponse
    expect(queued.status()).toBe(200)
    const queuedArticle = await queued.json()
    expect(queuedArticle.body.ru).toBe(originalBody)
    expect(queuedArticle.title.kk).toBe(reviewedTitle)
    expect(queuedArticle.activeAIJobId).toBeTruthy()
    await expect(editor.getByLabel('Текст статьи', { exact: true })).toBeEnabled()
    await expect(readiness.getByRole('button', { name: 'ҚАЗ · Текст статьи', exact: true })).toBeVisible()
    await expect(readiness.getByRole('button', { name: 'EN · Заголовок, Текст статьи', exact: true })).toBeVisible()
    await expect(readiness.getByRole('button', { name: /^RU/ })).toHaveCount(0)
    await expect(footer.getByText('Автоперевод…', { exact: true })).toBeHidden()
    await expect(footer.getByRole('button', { name: 'Одобрить', exact: true })).toBeDisabled()

    const root = resolve(import.meta.dirname, '../..')
    const managedPython = resolve(root, '.runtime/hermes-venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
    const python = process.env.CREATA_PYTHON || (existsSync(managedPython) ? managedPython : process.platform === 'win32' ? 'python' : 'python3')
    await promisify(execFile)(python, ['-c', `
import os
from hermes.api import API
from hermes.main import run_job
api = API(os.environ['CREATA_API_ORIGIN'], os.environ['CREATA_WORKER_TOKEN'])
job = api.post('/internal/jobs/claim', {'workerId': 'translation-fixture', 'kinds': ['translate']})['job']
assert job and job['id'] == os.environ['CREATA_TRANSLATION_TEST_JOB']
run_job(api, job)
`], { cwd: resolve(root, 'hermes-worker'), timeout: 30_000, env: { ...process.env,
      CREATA_API_ORIGIN: apiOrigin, CREATA_WORKER_STATE_DIR: outbox, CREATA_TRANSLATION_TEST_JOB: queuedArticle.activeAIJobId, PYTHONDONTWRITEBYTECODE: '1',
    } })
    await expect(footer.getByRole('button', { name: 'Одобрить', exact: true })).toBeEnabled({ timeout: 20_000 })
    await expect(readiness).toHaveCount(0)
    await editor.getByRole('button', { name: 'ҚАЗ', exact: true }).click()
    await expect(editor.getByLabel('Заголовок', { exact: true })).toHaveValue(reviewedTitle)
    await expect(editor.getByLabel('Текст статьи', { exact: true })).toHaveValue(result.body.kk)
    await editor.getByRole('button', { name: 'EN', exact: true }).click()
    await expect(editor.getByLabel('Заголовок', { exact: true })).toHaveValue(result.title.en)
    await expect(editor.getByLabel('Текст статьи', { exact: true })).toHaveValue(result.body.en)
    expect(providerCalls).toBe(1)

    const jobs = await (await page.request.get(`${adminApi}/admin/articles/${articleId}/research`)).json()
    const job = jobs.items.find((item: { id: string }) => item.id === queuedArticle.activeAIJobId)
    expect(job.status).toBe('succeeded')
    expect(job.checkpoints.translation.status).toBe('succeeded')
    expect(job.checkpoints.translation.usage).toHaveLength(1)
    await footer.getByRole('button', { name: 'Одобрить', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Одобрить', exact: true }).click()
    await expect(page.locator('.page-actions .badge')).toHaveText('Одобрено')
  } finally {
    await page.request.patch(`${adminApi}/admin/settings`, { headers, data: { ...settings, ai: { ...settings.ai, apiKey: '' } } })
    fixture.close()
    rmSync(outbox, { recursive: true, force: true })
  }
})

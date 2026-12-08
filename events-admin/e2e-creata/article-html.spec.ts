import { expect, test, type Locator, type Page } from '@playwright/test'

test.skip(process.env.CREATA_QUICK_WORKFLOW_DEMO !== '1', 'Uses isolated browser-local editorial demo')

const htmlFile = (name: string, html: string) => ({ name, mimeType: 'text/html', buffer: Buffer.from(html) })
const fullHtml = `<!doctype html><html><head><style>
.cards {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.cards div {padding:18px;background:#eeebff;border-radius:8px}
@media(max-width:360px){.cards{grid-template-columns:1fr}}
</style></head><body><h2>Готовая HTML-статья</h2><div class="cards"><div>Первая карточка</div><div>Вторая карточка</div></div><p style="color:#4a3bd2">HTML с собственным оформлением.</p></body></html>`
const savedStatus = (page: Page) => page.getByTestId('article-autosave-status')
const editorFrame = (canvas: Locator) => canvas.frameLocator('iframe[data-testid="article-html-frame"]')
async function openEditor(page: Page, canvas: Locator) {
  await canvas.getByRole('button', { name: 'HTML-код', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'HTML-код статьи' })
  await expect(dialog).toBeVisible()
  return dialog
}

async function createPlainDraft(page: Page) {
  await page.goto('/today')
  await page.locator('.page-actions').first().getByRole('button', { name: 'Новый материал', exact: true }).click()
  const modal = page.getByRole('dialog')
  await modal.getByLabel('Заголовок', { exact: true }).fill('Обычная статья')
  await modal.getByLabel('Текст статьи', { exact: true }).fill('Исходный текст статьи.')
  await modal.getByLabel('Рубрика', { exact: true }).selectOption({ index: 1 })
  await modal.getByRole('button', { name: 'Новый материал', exact: true }).click()
  const canvas = page.getByTestId('visual-article-canvas')
  await expect(canvas).toBeVisible()
  return canvas
}

async function openHtmlDraft(page: Page) {
  await page.goto('/today')
  await page.getByTestId('today-intake-toggle').click()
  const bulk = page.getByTestId('bulk-intake')
  await bulk.locator('.bulk-defaults select').nth(1).selectOption('ai')
  await bulk.getByTestId('bulk-files').setInputFiles(htmlFile('article.html', fullHtml))
  const item = bulk.getByTestId('bulk-item').filter({ hasText: 'article.html' })
  await expect(item.getByTestId('bulk-draft-title')).toHaveValue('Готовая HTML-статья')
  await item.locator('summary').click()
  await expect(item.getByLabel('HTML', { exact: true })).toHaveValue(fullHtml)
  await bulk.getByTestId('bulk-submit').click()
  await item.getByTestId('bulk-open-article').click()
  const canvas = page.getByTestId('visual-article-canvas')
  await expect(canvas).toBeVisible()
  await expect(editorFrame(canvas).getByText('Первая карточка', { exact: true })).toBeVisible()
  return canvas
}

test('paste custom HTML, see CSS in the preview, apply and reopen the saved source', async ({ page }) => {
  const canvas = await createPlainDraft(page)
  await expect(canvas.getByRole('button', { name: 'Блоки', exact: true })).toHaveCount(0)
  await expect(canvas.getByLabel('Текст статьи', { exact: true })).toHaveValue('Исходный текст статьи.')
  let dialog = await openEditor(page, canvas)
  await dialog.getByTestId('article-html-code').fill(fullHtml)
  const preview = dialog.getByTestId('article-html-preview').frameLocator('iframe')
  await expect(preview.locator('.cards')).toHaveCSS('display', 'grid')
  await expect(preview.locator('.cards div').first()).toHaveCSS('background-color', 'rgb(238, 235, 255)')
  await expect(dialog.getByTestId('article-html-frame')).not.toHaveAttribute('sandbox', /allow-scripts/)
  await page.screenshot({ path: '/tmp/creata-html-editor-preview.png' })
  await dialog.getByRole('button', { name: 'Применить HTML', exact: true }).click()
  await expect(editorFrame(canvas).getByRole('heading', { name: 'Готовая HTML-статья' })).toBeVisible()
  await expect(canvas.getByLabel('Заголовок', { exact: true })).toHaveValue('Обычная статья')
  await expect(savedStatus(page)).toHaveAttribute('data-state', 'saved', { timeout: 15000 })
  await page.reload()
  await expect(editorFrame(canvas).locator('.cards')).toHaveCSS('display', 'grid')
  dialog = await openEditor(page, canvas)
  await expect(dialog.getByTestId('article-html-code')).toHaveValue(fullHtml)
  await dialog.getByRole('button', { name: 'Отмена', exact: true }).click()
  const editor = page.locator('.editor-main')
  await editor.getByRole('button', { name: 'ҚАЗ', exact: true }).click()
  await expect(canvas.getByLabel('Текст статьи', { exact: true })).toHaveValue('')
  await editor.getByRole('button', { name: 'RU', exact: true }).click()
  await expect(editorFrame(canvas).getByText('Вторая карточка', { exact: true })).toBeVisible()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(editorFrame(canvas).getByText('Вторая карточка', { exact: true })).toBeVisible()
  expect(await canvas.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
  dialog = await openEditor(page, canvas)
  await dialog.getByTestId('article-html-code').fill('')
  await dialog.getByRole('button', { name: 'Удалить HTML', exact: true }).click()
  await expect(canvas.getByLabel('Текст статьи', { exact: true })).toHaveValue('')
})

test('bulk HTML and file upload preserve source, require explicit apply, and cancel pending reads', async ({ page }) => {
  const canvas = await openHtmlDraft(page)
  let dialog = await openEditor(page, canvas)
  await expect(dialog.getByTestId('article-html-code')).toHaveValue(fullHtml)
  const replacement = '<article><h2>Новый материал</h2><p style="color:blue">Содержимое файла</p></article>'
  await dialog.getByTestId('article-html-file').setInputFiles(htmlFile('replacement.htm', replacement))
  await expect(dialog.getByTestId('article-html-code')).toHaveValue(replacement)
  await expect(dialog.getByTestId('article-html-preview').frameLocator('iframe').locator('p')).toHaveCSS('color', 'rgb(0, 0, 255)')
  await dialog.getByRole('button', { name: 'Отмена', exact: true }).click()
  await expect(editorFrame(canvas).getByText('Первая карточка', { exact: true })).toBeVisible()
  dialog = await openEditor(page, canvas)
  await dialog.getByTestId('article-html-file').setInputFiles(htmlFile('replacement.htm', replacement))
  await dialog.getByRole('button', { name: 'Применить HTML', exact: true }).click()
  await expect(editorFrame(canvas).getByText('Содержимое файла', { exact: true })).toBeVisible()
  await expect(savedStatus(page)).toHaveAttribute('data-state', 'saved', { timeout: 15000 })
  await page.reload()
  await expect(editorFrame(canvas).getByText('Содержимое файла', { exact: true })).toBeVisible()

  await page.evaluate(() => {
    const original = File.prototype.arrayBuffer
    File.prototype.arrayBuffer = function () {
      if (this.name !== 'delayed.html') return original.call(this)
      return new Promise<ArrayBuffer>(resolve => {
        (window as unknown as { releaseDelayedHtml?: () => void }).releaseDelayedHtml = () => { void original.call(this).then(resolve) }
      })
    }
  })
  dialog = await openEditor(page, canvas)
  await dialog.getByTestId('article-html-file').setInputFiles(htmlFile('delayed.html', '<p>Отменённый импорт.</p>'))
  await expect(dialog.getByRole('status')).toHaveText('Читаем файл…')
  await dialog.getByRole('button', { name: 'Отмена', exact: true }).click()
  await page.evaluate(() => (window as unknown as { releaseDelayedHtml?: () => void }).releaseDelayedHtml?.())
  await expect(editorFrame(canvas).getByText('Содержимое файла', { exact: true })).toBeVisible()
})

test('oversized HTML and empty documents cannot replace the current article', async ({ page }) => {
  const canvas = await createPlainDraft(page)
  const dialog = await openEditor(page, canvas)
  const input = dialog.getByTestId('article-html-code')
  await input.fill('<p>' + 'я'.repeat(100_000) + '</p>')
  await expect(dialog.getByRole('alert')).toHaveText('HTML превышает 200 КБ.')
  await expect(dialog.getByRole('button', { name: 'Применить HTML', exact: true })).toBeDisabled()
  await input.fill('<style>p{color:blue}</style>')
  await expect(dialog.getByRole('alert')).toHaveText('Добавьте содержимое статьи в HTML.')
  await expect(dialog.getByRole('button', { name: 'Применить HTML', exact: true })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Отмена', exact: true }).click()
  await expect(canvas.getByLabel('Текст статьи', { exact: true })).toHaveValue('Исходный текст статьи.')
})

test('an open HTML editor cannot overwrite a newer body saved from another tab', async ({ page, context }) => {
  const canvas = await openHtmlDraft(page)
  const dialog = await openEditor(page, canvas)
  await dialog.getByTestId('article-html-code').fill('<p>Несохранённый HTML.</p>')
  const other = await context.newPage()
  try {
    await other.goto(page.url())
    const otherCanvas = other.getByTestId('visual-article-canvas')
    const otherDialog = await openEditor(other, otherCanvas)
    await otherDialog.getByTestId('article-html-code').fill('<p>Сохранено другой вкладкой.</p>')
    await otherDialog.getByRole('button', { name: 'Применить HTML', exact: true }).click()
    await expect(savedStatus(other)).toHaveAttribute('data-state', 'saved', { timeout: 15000 })
    await expect(dialog.getByRole('alert')).toContainText('Текст статьи изменился', { timeout: 15000 })
    await expect(dialog.getByRole('button', { name: 'Применить HTML', exact: true })).toBeDisabled()
    await dialog.getByRole('button', { name: 'Отмена', exact: true }).click()
    await expect(editorFrame(canvas).getByText('Сохранено другой вкладкой.', { exact: true })).toBeVisible()
  } finally { await other.close() }
})

test('read-only staff can preview HTML but cannot modify it', async ({ page, context }) => {
  const canvas = await openHtmlDraft(page)
  const id = new URL(page.url()).searchParams.get('article')!
  await page.goto(`/articles/${id}`)
  const dialog = await openEditor(page, canvas)
  await dialog.getByTestId('article-html-code').fill('<p>Не должно примениться.</p>')
  const other = await context.newPage()
  try {
    await other.goto(page.url())
    await other.evaluate(async () => {
      const modulePath = '/src/creata/demo.ts'
      const { getDemoPipeline } = await import(modulePath)
      const demo = await getDemoPipeline()
      await demo.request('/auth/dev-login', { method: 'POST', body: JSON.stringify({ role: 'admin' }) })
    })
    await expect(dialog.getByRole('button', { name: 'Применить HTML', exact: true })).toBeDisabled({ timeout: 15000 })
    await dialog.getByRole('button', { name: 'Отмена', exact: true }).click()
    await expect(canvas.getByRole('button', { name: 'HTML-код', exact: true })).toBeDisabled()
    await expect(editorFrame(canvas).getByText('Первая карточка', { exact: true })).toBeVisible()
  } finally { await other.close() }
})

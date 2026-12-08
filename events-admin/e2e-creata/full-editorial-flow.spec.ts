import { expect, test } from '@playwright/test'

// This scenario publishes a fixture. It is deliberately enabled only by the
// disposable pipeline runner, never by the working local or production stack.
test.skip(process.env.CREATA_ENV !== 'test' || !process.env.CREATA_TEST_API_ORIGIN || !process.env.CREATA_EDITORIAL_TEST_URL || !process.env.CREATA_WEB_TEST_URL,
  'Requires the isolated editorial pipeline runner')

test('bulk intake → visual editor → autosave → approval → public article without leaving Today', async ({page}) => {
  const marker = `Full editorial QA ${Date.now()}`
  await page.goto('/today')
  await page.getByLabel('Роль', {exact:true}).selectOption('chief_editor')
  await page.getByRole('button',{name:'Войти в локальной разработке',exact:true}).click()
  await page.getByTestId('today-intake-toggle').click()
  const bulk = page.getByTestId('bulk-intake')
  await expect(bulk).toBeVisible()
  await bulk.locator('.bulk-defaults select').nth(1).selectOption('ai')
  await bulk.getByTestId('bulk-files').setInputFiles([
    {name:'first.txt',mimeType:'text/plain',buffer:Buffer.from(`${marker}\n\nИсходный материал для тестирования редакции.`)},
    {name:'second.txt',mimeType:'text/plain',buffer:Buffer.from(`${marker} second\n\nНезависимый черновик.`)},
  ])
  await expect(bulk.getByTestId('bulk-item')).toHaveCount(2)
  await bulk.getByTestId('bulk-submit').click()
  await expect(bulk.getByTestId('bulk-open-article')).toHaveCount(2)
  await bulk.getByTestId('bulk-open-article').first().click()
  await expect(page).toHaveURL(/\/today\?article=/)
  const id = new URL(page.url()).searchParams.get('article')!
  const workspace = page.getByTestId('today-article-workspace')
  const editor = workspace.locator('.editor-main')
  await expect(editor.getByTestId('visual-article-canvas')).toBeVisible()
  await expect(workspace.getByRole('region',{name:'Живой предпросмотр'})).toBeVisible()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true)
  for (const language of ['RU','ҚАЗ','EN']) {
    await editor.getByRole('button',{name:language,exact:true}).click()
    await editor.getByLabel('Заголовок',{exact:true}).fill(`${marker} ${language}`)
    await editor.getByLabel('Лид',{exact:true}).fill(`Lead ${language}`)
    await editor.getByLabel('Текст статьи',{exact:true}).fill(`Reviewed article body ${language}.`)
  }
  await expect(workspace.getByTestId('article-autosave-status')).toHaveAttribute('data-state','saved',{timeout:15000})
  await page.reload()
  await expect(workspace).toBeVisible()
  await editor.getByRole('button',{name:'EN',exact:true}).click()
  await expect(editor.getByLabel('Текст статьи',{exact:true})).toHaveValue('Reviewed article body EN.')
  const draftResponse=await page.request.get(`/api/creata/v1/admin/articles/${id}`)
  await expect(draftResponse).toBeOK()
  const draft=await draftResponse.json()
  expect(draft.title.en).toBe(`${marker} EN`)
  expect(draft.revision).toBeGreaterThan(1)
  expect((await page.request.get(`/api/creata/v1/public/articles/${encodeURIComponent(draft.slug)}`)).status()).toBe(404)

  await workspace.getByRole('button',{name:'Одобрить',exact:true}).click()
  await page.getByRole('dialog').getByRole('button',{name:'Одобрить',exact:true}).click()
  await expect(workspace.getByRole('button',{name:'Опубликовать',exact:true})).toBeEnabled()
  await workspace.getByRole('button',{name:'Опубликовать',exact:true}).click()
  await page.getByRole('dialog').getByRole('button',{name:'Опубликовать',exact:true}).click()
  await expect(workspace.locator('.page-actions .badge')).toHaveText('Опубликовано')
  const published=await page.request.get(`/api/creata/v1/public/articles/${encodeURIComponent(draft.slug)}`)
  await expect(published).toBeOK()
  expect((await published.json()).body.en).toBe('Reviewed article body EN.')
  expect(new URL(page.url()).pathname).toBe('/today')
  const reader=await page.context().newPage()
  try {
    await reader.goto(new URL(`/en/articles/${encodeURIComponent(draft.slug)}`,process.env.CREATA_WEB_TEST_URL!).href)
    await expect(reader.getByRole('heading',{level:1,name:`${marker} EN`,exact:true})).toBeVisible()
  } finally { await reader.close() }
  await expect(page.getByTestId('today-article-switch').locator('option').filter({hasText:`${marker} second`})).toHaveCount(1)
})

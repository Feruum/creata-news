import { test, expect } from '@playwright/test'

test.skip(process.env.CREATA_QUICK_WORKFLOW_DEMO !== '1', 'Requires a browser-local demo, without external collection or AI')

test('Today accepts a link, tracks its preparation after reload, and opens a draft without visiting the bank', async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto('/today')
  await page.getByTestId('today-intake-toggle').click()
  const intake = page.getByTestId('bulk-intake')
  await expect(intake).toBeVisible()
  const url = `https://example.org/intake-${Date.now()}`
  await intake.getByTestId('bulk-url-input').fill(url)
  await intake.getByTestId('bulk-submit').click()
  const receipt = page.getByTestId('intake-receipt').filter({ hasText: url })
  await expect(receipt).toBeVisible()
  await page.reload()
  await expect(receipt).toBeVisible()
  await expect(receipt.getByRole('button', { name: 'Взять в работу' })).toBeVisible({ timeout: 25_000 })
  await receipt.getByRole('button', { name: 'Взять в работу' }).click()
  await expect(page).toHaveURL(/\/today\?article=/)
  const editor = page.locator('.editor-main')
  await expect(editor).toBeVisible()
  const body = editor.getByRole('textbox', { name: 'Текст статьи', exact: true })
  await expect(body).not.toHaveValue('', { timeout: 25_000 })
  await expect(body).toBeEditable({ timeout: 25_000 })
})

test('pasted prose creates a draft directly without a staging click or AI rewriting', async ({ page }) => {
  await page.goto('/today')
  await page.getByTestId('today-intake-toggle').click()
  const intake=page.getByTestId('bulk-intake')
  await intake.getByTestId('bulk-text-tab').click()
  const text='Материал редакции\n\nЭто готовый текст редакции. Он не требует переписывания.'
  await intake.getByTestId('bulk-text-input').fill(text)
  await intake.locator('.bulk-defaults select').nth(1).selectOption({index:1})
  await intake.getByTestId('bulk-submit').click()
  await expect(page).toHaveURL(/\/today\?article=/)
  await expect(page.locator('.editor-main').getByRole('textbox',{name:'Текст статьи',exact:true})).toHaveValue(text)
})

test('prepared prose is not discarded by a click outside the draft form', async ({ page }) => {
  await page.goto('/today')
  await page.getByTestId('today-new-article').click()
  const dialog = page.getByRole('dialog')
  const body = dialog.getByRole('textbox', { name: 'Текст статьи', exact: true })
  await body.fill('Готовый материал, который нельзя потерять')
  await page.mouse.click(4, 4)
  await expect(dialog).toBeVisible()
  await expect(body).toHaveValue('Готовый материал, который нельзя потерять')
})

test('the intake is usable on a phone without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/today')
  await page.getByTestId('today-intake-toggle').click()
  const intake = page.getByTestId('bulk-intake')
  await expect(intake.getByTestId('bulk-submit')).toBeVisible()
  expect(await intake.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  await intake.getByTestId('bulk-url-input').fill(`https://example.org/${'long-url-'.repeat(30)}`)
  await intake.getByTestId('bulk-submit').click()
  await expect(page.getByTestId('intake-receipt')).toBeVisible()
  expect(await intake.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
})

import { expect, test } from '@playwright/test'

test('Creati moves, reacts, can be carried, paused, hidden and restored on the public site', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/ru', { waitUntil: 'domcontentloaded' })
  const pet = page.getByTestId('creati-pet')
  const cat = page.getByTestId('creati-cat')
  await expect(pet).toBeVisible()
  const initial = (await pet.boundingBox())!
  await expect.poll(async () => (await pet.boundingBox())!.x, { timeout: 12000 }).toBeLessThan(initial.x - 10)
  await cat.hover()
  await cat.click()
  await expect(cat).toHaveAttribute('data-pose', /happy|excited|shy|reach/)
  const box = (await cat.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await expect(cat).toHaveAttribute('data-pose', 'held')
  await page.mouse.move(340, 250, { steps: 8 })
  await expect.poll(async () => (await pet.boundingBox())!.x).toBeLessThan(345)
  await page.mouse.up()
  const dropped = (await pet.boundingBox())!
  expect(dropped.x).toBeGreaterThan(280)
  expect(dropped.x).toBeLessThan(345)
  expect(dropped.y).toBeGreaterThan(190)
  expect(dropped.y).toBeLessThan(255)
  await pet.getByRole('button', { name: 'Настройки Креати' }).click()
  await pet.getByRole('button', { name: 'Приостановить' }).click()
  await page.mouse.move(0, 0)
  const resting = (await pet.boundingBox())!
  await page.waitForTimeout(3500)
  expect(await pet.boundingBox()).toEqual(resting)
  await pet.getByRole('button', { name: 'Настройки Креати' }).focus()
  await pet.getByRole('button', { name: 'Настройки Креати' }).click()
  await pet.getByRole('button', { name: 'Спрятать' }).click()
  await expect(cat).toHaveCount(0)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('button', { name: 'Показать Креати' })).toBeVisible()
  await page.getByRole('button', { name: 'Показать Креати' }).click()
  await expect(cat).toBeVisible()
})

test('Creati fits a phone and respects reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/en', { waitUntil: 'domcontentloaded' })
  const cat = page.getByTestId('creati-cat')
  await expect(cat).toBeVisible()
  const initial = (await cat.boundingBox())!
  expect(initial.y + initial.height).toBeLessThanOrEqual(640 - 88)
  expect(initial.x + initial.width).toBeLessThanOrEqual(320)
  await page.waitForTimeout(3200)
  expect(await cat.boundingBox()).toEqual(initial)
  await cat.focus()
  await page.keyboard.press('ArrowLeft')
  await expect.poll(async () => (await cat.boundingBox())!.x).toBeLessThan(initial.x)
  await page.keyboard.press('Enter')
  await expect(cat).toHaveAttribute('data-pose', /happy|excited|shy|reach/)
})

test('Creati follows a touch drag without scrolling the page', async ({ browser, baseURL }) => {
  const context = await browser.newContext({
    baseURL, viewport: { width: 390, height: 844 },
    isMobile: true, hasTouch: true, reducedMotion: 'reduce',
  })
  try {
    const page = await context.newPage()
    await page.goto('/ru', { waitUntil: 'domcontentloaded' })
    const cat = page.getByTestId('creati-cat')
    await expect(cat).toBeVisible()
    const box = (await cat.boundingBox())!
    const cdp = await context.newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 24, y: box.y + 35 }] })
    await expect(cat).toHaveAttribute('data-pose', 'held')
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 90, y: 300 }] })
    await expect.poll(async () => (await cat.boundingBox())!.x).toBeLessThan(95)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(cat).toHaveAttribute('data-pose', 'happy')
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
  } finally {
    await context.close()
  }
})

test('shaking a held Creati swings the sprite and changes its reaction without losing the pointer', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/ru', { waitUntil: 'domcontentloaded' })
  const cat = page.getByTestId('creati-cat')
  await expect(cat).toBeVisible()
  const box = (await cat.boundingBox())!
  const swing = cat.locator('.creati-swing')
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await expect(cat).toHaveAttribute('data-pose', 'held')
  await expect(cat.locator('.creati-held-sprite')).toBeVisible()
  await page.mouse.move(700, 380, { steps: 4 })
  await expect.poll(async () => (await swing.evaluate(el => getComputedStyle(el).transform))).not.toBe('none')
  await page.mouse.move(540, 380, { steps: 3 })
  await page.mouse.move(720, 380, { steps: 3 })
  await page.mouse.move(520, 380, { steps: 3 })
  await expect(swing).toHaveAttribute('data-shaking', 'true')
  await expect.poll(async () => (await cat.boundingBox())!.x).toBeLessThan(520)
  await page.mouse.up()
  await expect(cat).toHaveAttribute('data-pose', 'surprised')
  await expect.poll(async () => await swing.evaluate(el => getComputedStyle(el).transform)).toBe('none')
})

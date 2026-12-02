import { expect, test } from '@playwright/test'

test('the shared admin root includes interactive Creati', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(process.env.CREATA_PET_ADMIN_ROUTE || '/today')
  const pet = page.getByTestId('creati-pet')
  const cat = page.getByTestId('creati-cat')
  await expect(pet).toBeVisible()
  await cat.click()
  await expect(cat).toHaveAttribute('data-pose', /happy|excited|shy|reach/)
  const before = (await cat.boundingBox())!
  await cat.focus()
  await page.keyboard.press('ArrowUp')
  await expect.poll(async () => (await cat.boundingBox())!.y).toBeLessThan(before.y)
  await pet.getByRole('button', { name: 'Настройки Креати' }).click()
  await pet.getByRole('button', { name: 'Спрятать' }).click()
  await expect(page.getByRole('button', { name: 'Показать Креати' })).toBeVisible()
  await page.getByRole('button', { name: 'Показать Креати' }).click()
  await expect(cat).toBeVisible()
})

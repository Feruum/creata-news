import { expect, test, type Page } from '@playwright/test'

const dock = (page:Page) => page.locator('[data-testid="creati-dock"]:visible').first()
test('Creati dock preserves every sample of the mobile Hermes save control', async ({page})=>{
  const hermes=process.env.CREATA_HERMES_TEST_URL
  test.skip(!hermes,'Requires the explicit Hermes fixture URL')
  await page.setViewportSize({width:390,height:844})
  await page.goto(hermes+'/ai')
  const role=page.getByLabel('Роль',{exact:true})
  const save=page.getByRole('button',{name:'Сохранить',exact:true}).last()
  await expect(role.or(save).first()).toBeVisible()
  if(await role.isVisible().catch(()=>false)){
    await role.selectOption('admin')
    await page.getByRole('button',{name:'Войти в локальной разработке',exact:true}).click()
  }
  await expect(save).toBeVisible()
  await expect(dock(page)).toBeVisible()
  await expect(page.getByTestId('creati-cat')).toHaveCount(0)
  const completelyReachable=async()=>{
    await save.scrollIntoViewIfNeeded()
    return save.evaluate(el=>{
      const r=el.getBoundingClientRect()
      return [.2,.5,.8,.9].every(x=>[.35,.65].every(y=>el.contains(document.elementFromPoint(r.left+r.width*x,r.top+r.height*y))))
    })
  }
  expect(await completelyReachable()).toBe(true)
  await dock(page).click()
  await expect(page.getByTestId('creati-play-dialog')).toBeVisible()
  expect(await page.getByTestId('creati-play-dialog').evaluate(el=>el.matches(':modal'))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('creati-play-dialog')).toHaveCount(0)
  await expect(dock(page)).toBeFocused()
  expect(await completelyReachable()).toBe(true)
})

test('the shared admin root includes interactive Creati', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(process.env.CREATA_PET_ADMIN_ROUTE || '/today')
  await expect(dock(page)).toBeVisible()
  await dock(page).click()
  await expect(page.getByTestId('creati-play-dialog')).toBeVisible()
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

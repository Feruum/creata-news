import { expect, test } from '@playwright/test'

test.skip(process.env.CREATA_QUICK_WORKFLOW_DEMO !== '1', 'Uses the browser-local editorial demo')

test('daily navigation and secondary filters remain clear while advanced controls stay accessible', async ({ page }) => {
  await page.goto('/today')
  await expect(page.getByTestId('bulk-intake')).toBeVisible()
  const sidebar = page.locator('[data-sidebar="sidebar"]')
  const visibleLinks=sidebar.getByRole('link')
  for(const name of ['Сегодня','Материалы','Газета','Возможности','Медиатека'])await expect(visibleLinks.getByText(name,{exact:true})).toBeVisible()
  await expect(sidebar.getByRole('link',{name:'Банк новостей',exact:true})).toBeHidden()
  const management=sidebar.getByRole('button',{name:'Управление',exact:true})
  await management.click()
  await expect(sidebar.getByRole('link',{name:'Банк новостей',exact:true})).toBeVisible()
  await expect(sidebar.getByRole('link',{name:'Пульт Hermes',exact:true})).toBeVisible()
  await management.click()
  const filter=page.getByRole('button',{name:/^Фильтры/})
  await expect(page.locator('#article-extra-filters')).toHaveCount(0)
  await filter.click()
  await expect(page.locator('#article-extra-filters')).toBeVisible()
  await page.locator('#article-extra-filters select').first().selectOption({index:1})
  await filter.click()
  await expect(page.getByRole('button',{name:/Фильтры.*1/})).toBeVisible()
})

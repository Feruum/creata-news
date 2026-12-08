import { expect, test } from '@playwright/test'
import type { LaunchSubmission, User } from '@creata/contracts'

const user:User = {id:'founder-test-reader',name:'Personal reader',locale:'en',stage:'building',topics:[],interestsOnboarded:true,frequency:'daily',paused:false,roles:['reader'],verticals:[],telegramLinked:false}
const localized = {ru:'',kk:'',en:''}
const endpoint = '/api/creata/v1/account/launch-submissions'

test('profile startup action validates, saves, then sends for review without duplicating a saved draft after a failed request', async ({page}) => {
  const auth = await (await page.request.get('/api/creata/v1/auth/me')).json()
  test.skip(auth.demo === true, 'This test exercises the authenticated API adapter with mock responses')
  await page.setViewportSize({width:390,height:844})
  let draft: LaunchSubmission | undefined
  let failReview = true
  const mutations: {method:string;path:string;expectedRevision?:number}[] = []
  await page.route('**/api/creata/v1/auth/me', route => route.fulfill({json:{user,providers:{google:false,telegram:false}}}))
  await page.route('**/api/creata/v1/account/launch-submissions**', async route => {
    const request = route.request(), method = request.method(), path = new URL(request.url()).pathname
    if (method === 'GET') return route.fulfill({json:{items:draft?[draft]:[],total:draft?1:0}})
    const body = request.postDataJSON()
    mutations.push({method,path,expectedRevision:body.expectedRevision})
    if (path === endpoint && method === 'POST') {
      draft = {name:'',tagline:localized,description:localized,team:localized,url:'',launchDate:'',country:'',categoryId:'',photo:'', ...body,id:'startup-1',status:'draft',revision:1,createdAt:'2026-11-30T00:00:00Z',updatedAt:'2026-11-30T00:00:00Z'}
      return route.fulfill({status:201,json:draft})
    }
    if (path === `${endpoint}/startup-1` && method === 'PATCH' && draft && body.expectedRevision === draft.revision) {
      const {expectedRevision, ...fields} = body
      draft = {...draft,...fields,revision:expectedRevision+1}
      return route.fulfill({json:draft})
    }
    if (path === `${endpoint}/startup-1/submit` && method === 'POST' && draft && body.expectedRevision === draft.revision) {
      if (failReview) {
        failReview = false
        return route.fulfill({status:503,json:{error:'Try again later'}})
      }
      draft = {...draft,status:'in_review',revision:draft.revision+1}
      return route.fulfill({json:draft})
    }
    return route.fulfill({status:409,json:{error:'Unexpected path or revision'}})
  })
  await page.goto('/en/profile')
  const region = page.getByRole('region',{name:'My launch submissions'})
  const form = region.locator('form')
  await page.getByRole('button',{name:'Launch a startup',exact:true}).click()
  await expect(form.getByLabel('Product name')).toBeFocused()
  await form.getByRole('button',{name:'Send for review'}).click()
  await expect(region.getByRole('alert')).toContainText('Correct the highlighted fields')
  await expect(form.getByLabel('Product name')).toHaveAttribute('aria-invalid','true')
  await expect(form.getByText('Enter a product name.',{exact:true})).toBeVisible()
  await expect(form.getByLabel('Launch date')).toHaveAttribute('aria-invalid','true')
  expect(mutations).toEqual([])
  await form.getByLabel('Product name').fill('My demo startup')
  await form.getByLabel('Product URL').fill('adsdasd')
  await form.getByLabel('Launch date').focus()
  await expect(form.getByLabel('Product URL')).toHaveAttribute('aria-invalid','true')
  await expect(form.getByText('Enter a full URL, for example https://example.com.',{exact:true})).toBeVisible()
  await form.getByRole('button',{name:'Send for review'}).click()
  await expect(form.getByLabel('Product URL')).toBeFocused()
  expect(mutations).toEqual([])
  await form.getByLabel('Product URL').fill('https://example.org/startup')
  await expect(form.getByLabel('Product URL')).not.toHaveAttribute('aria-invalid','true')
  await form.getByLabel('Launch date').fill('2026-11-30')
  await form.getByLabel('Language').selectOption('kk')
  await form.getByLabel('Product tagline').fill('A useful tool')
  await form.getByLabel('Product description').fill('Startup product for teams')
  await form.getByLabel('Team',{exact:true}).fill('Two founders')
  await form.getByRole('button',{name:'Send for review'}).click()
  await expect(region.getByRole('alert')).toContainText('Your draft was saved')
  await expect(region.getByRole('article')).toContainText('Draft')
  await expect(form.getByLabel('Product name')).toHaveValue('My demo startup')
  await expect(form.getByLabel('Language')).toHaveValue('kk')
  await expect(form.getByLabel('Product tagline')).toHaveValue('A useful tool')
  await form.getByLabel('Product name').fill('My updated startup')
  await form.getByRole('button',{name:'Send for review'}).click()
  await expect(region.getByRole('article')).toHaveCount(1)
  await expect(region.getByRole('article')).toContainText('My updated startup')
  await expect(region.getByRole('article')).toContainText('In review')
  await expect(form).toHaveCount(0)
  expect(mutations).toEqual([
    {method:'POST',path:endpoint,expectedRevision:undefined},
    {method:'POST',path:`${endpoint}/startup-1/submit`,expectedRevision:1},
    {method:'PATCH',path:`${endpoint}/startup-1`,expectedRevision:1},
    {method:'POST',path:`${endpoint}/startup-1/submit`,expectedRevision:2},
  ])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

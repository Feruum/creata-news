import {expect,test} from '@playwright/test'
import type {User} from '@creata/contracts'

const siteURL=process.env.CREATA_WEB_TEST_URL
test.use({baseURL:siteURL})
test.skip(!siteURL,'Requires an explicit local Creata website URL')

const reader:User={id:'interest-test-reader',name:'Reader',locale:'en',stage:'exploring',topics:[],frequency:'daily',paused:false,roles:['reader'],verticals:[],telegramLinked:false}

test('a new reader landing outside the profile gets a modal, saves choices, and can edit later',async({page})=>{
  let user={...reader},fail=true
  const patches:unknown[]=[]
  await page.setViewportSize({width:390,height:844})
  await page.route('**/api/creata/v1/auth/me',r=>r.fulfill({json:{user,providers:{google:false,telegram:false}}}))
  await page.route('**/api/creata/v1/account/launch-submissions',r=>r.fulfill({json:{items:[]}}))
  await page.route('**/api/creata/v1/account',r=>{
    const fields=r.request().postDataJSON();patches.push(fields)
    if(fail){fail=false;return r.fulfill({status:503,json:{error:'Try again'}})}
    user={...user,...fields};return r.fulfill({json:user})
  })
  await page.goto('/en')
  const panel=page.getByRole('dialog',{name:'Welcome to Creata',exact:true})
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('heading',{name:'Name and language'})).toBeVisible()
  await expect(panel.locator('#onboarding-name')).toHaveValue('Reader')
  await panel.getByRole('button',{name:'Continue',exact:true}).click()
  await expect(panel.getByRole('heading',{name:'What are you interested in?'})).toBeVisible()
  await panel.locator('input[value="ai"]').check()
  await panel.locator('input[value="startups"]').check()
  await panel.getByRole('button',{name:'Continue',exact:true}).click()
  await panel.locator('input[value="building"]').check()
  await panel.getByRole('button',{name:'Finish',exact:true}).click()
  await expect(panel.getByRole('alert')).toBeVisible()
  await panel.getByRole('button',{name:'Finish',exact:true}).click()
  await expect(panel).toHaveCount(0)
  expect(patches.at(-1)).toEqual({name:'Reader',locale:'en',topics:['ai','startups'],stage:'building',interestsOnboarded:true})
  await page.reload()
  await expect(panel).toHaveCount(0)
  await page.goto('/en/profile')
  const summary=page.getByRole('region',{name:'My interests',exact:true})
  await summary.getByRole('button',{name:'Edit interests'}).click()
  const editDialog=page.getByRole('dialog',{name:'My interests',exact:true})
  await expect(editDialog.locator('input[value="ai"]')).toBeChecked()
  await editDialog.getByRole('button',{name:'Cancel',exact:true}).click()
  await expect(editDialog).toHaveCount(0)
  await expect(summary.getByRole('button',{name:'Edit interests'})).toBeFocused()
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
})

test('skipping onboarding preserves saved topics and does not prompt again on reload',async({page})=>{
  let user:User={...reader,topics:['ai'],stage:'trying'}
  await page.route('**/api/creata/v1/auth/me',r=>r.fulfill({json:{user,providers:{google:false,telegram:false}}}))
  await page.route('**/api/creata/v1/account/launch-submissions',r=>r.fulfill({json:{items:[]}}))
  await page.route('**/api/creata/v1/account',r=>{
    expect(r.request().postDataJSON()).toEqual({name:'Reader',locale:'en',interestsOnboarded:true})
    user={...user,...r.request().postDataJSON()};return r.fulfill({json:user})
  })
  await page.goto('/en/profile')
  const panel=page.getByRole('dialog',{name:'Welcome to Creata',exact:true})
  await panel.getByRole('button',{name:'Skip for now'}).click()
  await expect(panel).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('region',{name:'My interests',exact:true}).getByRole('button',{name:'Edit interests'})).toBeVisible()
  await expect(panel).toHaveCount(0)
  expect(user.topics).toEqual(['ai'])
  expect(user.stage).toBe('trying')
})

test('the dialog opens immediately after first sign-in and Escape preserves existing choices',async({page})=>{
  let user:User|null=null
  const patches:unknown[]=[]
  await page.route('**/api/creata/v1/auth/me',r=>r.fulfill({json:{user,devAuth:true,providers:{google:false,telegram:false}}}))
  await page.route('**/api/creata/v1/auth/dev-login',r=>{user={...reader,topics:['ai'],stage:'trying'};return r.fulfill({json:{user}})})
  await page.route('**/api/creata/v1/account/launch-submissions',r=>r.fulfill({json:{items:[]}}))
  await page.route('**/api/creata/v1/account',r=>{const fields=r.request().postDataJSON();patches.push(fields);user={...user!,...fields};return r.fulfill({json:user})})
  await page.goto('/en/profile')
  await expect(page.getByRole('dialog',{name:'Welcome to Creata'})).toHaveCount(0)
  await page.getByRole('button',{name:'Local development sign-in'}).click()
  const dialog=page.getByRole('dialog',{name:'Welcome to Creata',exact:true})
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button',{name:'Continue',exact:true}).click()
  await expect(dialog.locator('input[value="ai"]')).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(patches).toEqual([{name:'Reader',locale:'en',interestsOnboarded:true}])
  expect(user?.topics).toEqual(['ai'])
  await page.goto('/en/latest')
  await expect(dialog).toHaveCount(0)
})

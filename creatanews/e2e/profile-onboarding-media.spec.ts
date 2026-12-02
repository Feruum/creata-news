import {expect,test} from '@playwright/test'
import type {User} from '@creata/contracts'
const siteURL=process.env.CREATA_WEB_TEST_URL
const shots=process.env.CREATA_PROFILE_SCREENSHOTS
test.use({baseURL:siteURL})
test.skip(!siteURL,'Requires a local preview; account requests are intercepted')
const reader:User={id:'onboarding-ui-test',name:'Development reader',locale:'ru',stage:'exploring',topics:[],frequency:'daily',paused:false,roles:['reader'],verticals:[],telegramLinked:false}
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAE0lEQVR4nGPMjtzOAANMcBY6BwA3FwGB6WsTUAAAAABJRU5ErkJggg==','base64')

test('first-run onboarding saves name and chosen language, and localizes the dialog and destination',async({page})=>{
 let user={...reader},patch:unknown
 await page.setViewportSize({width:320,height:780})
 await page.route('**/api/creata/v1/auth/me',r=>r.fulfill({json:{user,providers:{google:false,telegram:false}}}))
 await page.route('**/api/creata/v1/account/launch-submissions',r=>r.fulfill({json:{items:[]}}))
 await page.route('**/api/creata/v1/account',r=>{patch=r.request().postDataJSON();user={...user,...patch as Partial<User>};return r.fulfill({json:user})})
 await page.goto('/ru/profile')
 const dialog=page.getByRole('dialog')
 await expect(dialog.getByRole('heading',{name:'Имя и язык',exact:true})).toBeVisible({timeout:12000})
 if(shots){await page.evaluate(()=>document.fonts.ready);await dialog.screenshot({path:`${shots}/onboarding-name-language.png`})}
 const name=dialog.locator('#onboarding-name')
 await name.fill('   ')
 await expect(dialog.getByRole('button',{name:'Продолжить',exact:true})).toBeDisabled()
 await name.fill('  Aida  ')
 await dialog.getByRole('radio',{name:'English',exact:true}).check()
 await expect(dialog.getByRole('heading',{name:'Name and language'})).toBeVisible()
 await dialog.getByRole('button',{name:'Continue',exact:true}).click()
 await dialog.locator('input[value="ai"]').check()
 await dialog.getByRole('button',{name:'Continue',exact:true}).click()
 await dialog.locator('input[value="building"]').check()
 await dialog.getByRole('button',{name:'Finish',exact:true}).click()
 await expect(page).toHaveURL(/\/en\/profile$/,{timeout:20000})
 await expect(page.getByRole('dialog')).toHaveCount(0)
 await expect(page.locator('#profile-heading')).toHaveText('Aida')
 expect(patch).toEqual({name:'Aida',locale:'en',topics:['ai'],stage:'building',interestsOnboarded:true})
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
})

test('empty cover and full avatar open their native file pickers; profile details are direct',async({page})=>{
 let user:User={...reader,interestsOnboarded:true}
 await page.route('**/api/creata/v1/auth/me',r=>r.fulfill({json:{user,capabilities:{personalDigest:false},providers:{google:false,telegram:false}}}))
 await page.route('**/api/creata/v1/account/launch-submissions',r=>r.fulfill({json:{items:[]}}))
 await page.route('**/api/creata/v1/account/profile-media/banner*',r=>{
  if(r.request().method()==='GET')return r.fulfill({contentType:'image/png',body:png})
  user={...user,bannerUrl:'/api/creata/v1/account/profile-media/banner?v=test'};return r.fulfill({json:user})
 })
 await page.route('**/api/creata/v1/account/profile-media/avatar*',r=>{
  if(r.request().method()==='GET')return r.fulfill({contentType:'image/png',body:png})
  user={...user,avatarUrl:'/api/creata/v1/account/profile-media/avatar?v=test'};return r.fulfill({json:user})
 })
 await page.goto('/ru/profile')
 await expect(page.getByText('О вас',{exact:true})).toHaveCount(0)
 await expect(page.getByRole('heading',{name:'Настройки профиля',exact:true})).toBeVisible()
 await expect(page.locator('#profile-name')).toBeVisible()
 if(shots){await page.evaluate(()=>document.fonts.ready);await page.locator('#digest').screenshot({path:`${shots}/profile-settings.png`})}
 const cover=page.getByRole('button',{name:'Добавить обложку',exact:true})
 await expect(cover).toBeVisible()
 const [bannerChooser]=await Promise.all([page.waitForEvent('filechooser'),cover.click({position:{x:100,y:80}})])
 await bannerChooser.setFiles({name:'cover.png',mimeType:'image/png',buffer:png})
 await expect(page.getByAltText('Обложка профиля')).toHaveAttribute('src','/api/creata/v1/account/profile-media/banner?v=test')
 await expect(cover).toHaveCount(0)
 const avatar=page.getByRole('button',{name:'Выбрать фото профиля',exact:true})
 await avatar.focus()
 const [avatarChooser]=await Promise.all([page.waitForEvent('filechooser'),page.keyboard.press('Enter')])
 await avatarChooser.setFiles({name:'avatar.png',mimeType:'image/png',buffer:png})
 await expect(page.getByAltText('Фото профиля')).toHaveAttribute('src','/api/creata/v1/account/profile-media/avatar?v=test')
 await expect(page.getByRole('button',{name:'Выбрать фото профиля',exact:true})).toBeVisible()
})

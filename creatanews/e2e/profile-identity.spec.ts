import {expect,test} from '@playwright/test'
import type {User} from '@creata/contracts'

const siteURL=process.env.CREATA_WEB_TEST_URL||process.env.CREATA_HOME_TEST_URL
// This suite uses an intercepted account: it does not write to a live reader account.
test.use({baseURL:siteURL})
test.skip(!siteURL,'Requires an explicit local Creata website URL')

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAE0lEQVR4nGPMjtzOAANMcBY6BwA3FwGB6WsTUAAAAABJRU5ErkJggg==','base64')
const makeUser=():User=>({id:'profile-test-reader',name:'Personal reader',locale:'en',stage:'exploring',topics:['ai'],interestsOnboarded:true,frequency:'daily',paused:false,roles:['reader'],verticals:[],telegramLinked:false})

test('profile media mutations stay separate from the digest form',async({page})=>{
  let user=makeUser()
  let holdUpload:()=>void=()=>{}
  const uploadPending=new Promise<void>(resolve=>{holdUpload=resolve})
  let uploadStarted=false,preferenceSaves=0
  let uploadedContentType='',uploadedFilename=false,preferencePatch:unknown
  await page.route('**/api/creata/v1/auth/me',route=>route.fulfill({json:{user,providers:{google:false,telegram:false}}}))
  await page.route('**/api/creata/v1/account/launch-submissions',route=>route.fulfill({json:{items:[]}}))
  await page.route('**/api/creata/v1/account',async route=>{
    if(route.request().method()==='PATCH'){
      const edits=route.request().postDataJSON()
      preferencePatch=edits
      preferenceSaves++
      user={...user,...edits}
    }
    await route.fulfill({json:user})
  })
  await page.route('**/api/creata/v1/account/profile-media/avatar*',async route=>{
    if(route.request().method()==='GET')return route.fulfill({contentType:'image/png',body:png})
    if(route.request().method()==='POST'){
      uploadedContentType=route.request().headers()['content-type']??''
      uploadedFilename=route.request().postDataBuffer()?.includes(Buffer.from('filename="avatar.jpg"'))??false
      uploadStarted=true
      await uploadPending
      user={...user,avatarUrl:'/api/creata/v1/account/profile-media/avatar?v=abc123'}
    }else if(route.request().method()==='DELETE'){user={...user,avatarUrl:undefined}}
    await route.fulfill({json:user})
  })
  try{
    await page.goto('/en/profile')
    await expect(page.locator('#profile-heading')).toHaveText('Personal reader')
    await page.locator('#profile-frequency').selectOption('weekly')
    await page.locator('#profile-name').fill('Edited name')
    await page.locator('#profile-avatar-input').setInputFiles({name:'avatar.png',mimeType:'image/png',buffer:png})
    await expect.poll(()=>uploadStarted).toBe(true)
    expect(uploadedContentType).toContain('multipart/form-data; boundary=')
    expect(uploadedFilename).toBe(true)
    await expect(page.getByRole('status').filter({hasText:'Uploading profile photo'})).toBeVisible()
    await expect(page.getByAltText('Profile photo')).toHaveAttribute('src',/^blob:/)
    holdUpload()
    await expect(page.getByRole('status').filter({hasText:'Profile photo updated'})).toBeVisible()
    await expect(page.getByAltText('Profile photo')).toHaveAttribute('src','/api/creata/v1/account/profile-media/avatar?v=abc123')
    await expect(page.locator('#profile-name')).toHaveValue('Edited name')
    await expect(page.locator('#profile-frequency')).toHaveValue('weekly')
    await expect(page.locator('#profile-heading')).toHaveText('Personal reader')
    expect(preferenceSaves).toBe(0)
    await page.getByRole('button',{name:'Remove profile photo',exact:true}).click()
    await expect(page.getByAltText('Profile photo')).toHaveCount(0)
    await expect(page.locator('#profile-frequency')).toHaveValue('weekly')
    await page.getByRole('button',{name:'Save preferences',exact:true}).click()
    await expect(page.locator('#profile-heading')).toHaveText('Edited name')
    expect(preferenceSaves).toBe(1)
    expect(preferencePatch).not.toHaveProperty('avatarUrl')
    expect(preferencePatch).not.toHaveProperty('bannerUrl')
  }finally{holdUpload()}
})

test('profile retains keyboard-accessible media controls and startup entry at 320px',async({page})=>{
  await page.setViewportSize({width:320,height:780})
  const user=makeUser()
  await page.route('**/api/creata/v1/auth/me',route=>route.fulfill({json:{user,providers:{google:false,telegram:false}}}))
  await page.route('**/api/creata/v1/account/launch-submissions',route=>route.fulfill({json:{items:[]}}))
  await page.goto('/en/profile')
  const cover=page.getByRole('button',{name:'Change cover',exact:true})
  await expect(cover).toBeVisible()
  await cover.focus()
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.keyboard.press('Enter')])
  await chooser.setFiles({name:'not-an-image.txt',mimeType:'text/plain',buffer:Buffer.from('not an image')})
  await expect(page.getByRole('alert').filter({hasText:'Choose a JPG, PNG or WebP image'})).toBeVisible()
  await expect(page.getByRole('button',{name:'Change profile photo',exact:true})).toBeVisible()
  const launch=page.getByRole('button',{name:'Launch a startup',exact:true})
  await expect(launch).toBeVisible()
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  expect(await page.locator('#launch-submissions').evaluate(element=>element.getBoundingClientRect().top)).toBeLessThan(await page.locator('#digest').evaluate(element=>element.getBoundingClientRect().top))
  await launch.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('#launch-submissions').getByRole('textbox',{name:'Product name'})).toBeVisible()
})

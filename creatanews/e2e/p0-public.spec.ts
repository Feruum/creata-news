import {expect,test,type APIRequestContext,type Page} from '@playwright/test'
import type {Article,Locale,Opportunity} from '@/lib/models'

const api='/api/creata/v1'
test.skip(process.env.CREATA_P0_TEST_MODE!=='1'||!!process.env.CREATA_HOME_COUNT,'Requires isolated P0 public fixture runner')
const locales:Locale[]=['ru','kk','en']
async function login(request:APIRequestContext,role:'editor'|'reader'|'admin'){
 await expect(await request.post(api+'/auth/dev-login',{data:{role}})).toBeOK()
 const me=await (await request.get(api+'/auth/me')).json()
 expect(me.capabilities).toMatchObject({p0ReleaseMode:true,personalDigest:false,launchUGC:false})
 expect(me.csrfToken).toBeTruthy()
 return {headers:{'X-CSRF-Token':me.csrfToken}}
}
async function articles(request:APIRequestContext){
 const response=await request.get(api+'/public/articles?locale=en')
 await expect(response).toBeOK()
 const items=(await response.json()).items as Article[]
 expect(items.length).toBeGreaterThanOrEqual(3)
 return items
}
async function onboard(page:Page){
 const me=await (await page.request.get(api+'/auth/me')).json()
 if(!me.user.interestsOnboarded){
  const welcome=page.getByRole('dialog',{name:'Welcome to Creata'})
  await expect(welcome).toBeVisible()
  await welcome.getByRole('button',{name:'Skip for now'}).click()
 }
}
const localized=(ru:string,kk:string,en:string)=>({ru,kk,en})

test('published localized articles: SSR, canonical, hreflang, structured data, sitemap and v2 event',async({page,request})=>{
 test.setTimeout(120000)
 const item=(await articles(request)).find(article=>article.format!=='graphic')!
 expect(item).toBeTruthy()
 for(const locale of locales){
  const path=`/${locale}/articles/${item.slug}`
  const event=page.waitForResponse(response=>response.url().endsWith('/public/events')&&response.request().method()==='POST'&&response.request().postDataJSON()?.schemaVersion===2)
  const html=await page.goto(path)
  expect(html?.status()).toBe(200)
  await expect(page.locator('html')).toHaveAttribute('lang',locale)
  await expect(page.getByRole('heading',{level:1})).toHaveText(item.title[locale])
  expect(await page.evaluate(source=>new DOMParser().parseFromString(source,'text/html').querySelector('h1')?.textContent,await html!.text())).toBe(item.title[locale])
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href',new URL(path,page.url()).href)
  for(const alternate of locales)await expect(page.locator(`link[rel="alternate"][hreflang="${alternate}"]`)).toHaveAttribute('href',new URL(`/${alternate}/articles/${item.slug}`,page.url()).href)
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content',item.title[locale])
  const structured=await page.locator('script[type="application/ld+json"]').allTextContents()
  expect(structured.some(value=>JSON.parse(value)['@type']==='NewsArticle')).toBe(true)
  const received=await event
  expect(received.ok()).toBe(true)
  expect(received.request().postDataJSON()).toMatchObject({schemaVersion:2,type:'view',targetId:item.id,targetKind:'article',locale,context:'public_detail'})
  expect(Number(received.request().postDataJSON().targetVersion)).toBeGreaterThan(0)
 }
 const sitemap=await request.get('/sitemap.xml');await expect(sitemap).toBeOK()
 for(const locale of locales)expect(await sitemap.text()).toContain(`/${locale}/articles/${item.slug}`)
 const news=await request.get('/news-sitemap.xml');await expect(news).toBeOK()
 expect(await news.text()).toContain('news:news')
 expect(await news.text()).toContain(`/en/articles/${item.slug}`)
})

test('actual reader: article save, search, account edit and disabled personal delivery',async({page,request})=>{
 const item=(await articles(request)).find(article=>article.format!=='graphic')!
 const auth=await login(page.request,'reader')
 await page.goto(`/en/articles/${item.slug}`)
 await onboard(page)
 const save=page.getByRole('button',{name:'Save',exact:true})
 await expect(save).toBeEnabled()
 await save.click()
 await expect(page.getByRole('button',{name:'Remove from saved'})).toHaveAttribute('aria-pressed','true')
 await page.goto('/en/saved')
 await expect(page.locator('.story-grid')).toContainText(item.title.en)
 await page.goto(`/en/articles/${item.slug}`)
 await page.getByRole('button',{name:'Remove from saved'}).click()
 await expect(save).toHaveAttribute('aria-pressed','false')
 await page.goto('/en/profile')
 await expect(page.locator('#profile-name')).toBeVisible()
 await expect(page.locator('#profile-frequency')).toHaveCount(0)
 await expect(page.locator('#profile-telegram-title')).toHaveCount(0)
 await page.locator('#profile-name').fill('Fixture Reader P0')
 await page.getByRole('button',{name:'Save preferences',exact:true}).click()
 await expect.poll(async()=>((await(await page.request.get(api+'/auth/me')).json()).user.name)).toBe('Fixture Reader P0')
 expect((await page.request.patch(api+'/account',{...auth,data:{frequency:'weekly'}})).status()).toBe(403)
 expect((await page.request.post(api+'/account/telegram-link',{...auth,data:{}})).status()).toBe(403)
 const query=item.title.en.split(' ').slice(0,3).join(' ')
 await page.goto(`/en/search?q=${encodeURIComponent(query)}`)
 await expect(page.locator('.search-results-section .story-grid')).toContainText(item.title.en)
 await page.goto('/en/search?q=zzznomatch987654321')
 await expect(page.getByRole('heading',{name:'No results found'})).toBeVisible()
})

test('verified opportunity only: localized catalog, real confirmed save and outbound receipt',async({browser,page,request})=>{
 const errors:string[]=[]
 page.on('pageerror',error=>errors.push(error.message))
 const initial=await request.get(api+'/public/opportunities?locale=en');await expect(initial).toBeOK()
 expect((await initial.json()).items).toHaveLength(0)
 const staff=await browser.newContext({baseURL:process.env.CREATA_WEB_URL})
 let opportunity:Opportunity
 try{
  const auth=await login(staff.request,'editor')
  // This URL is fixture data; the browser intercepts its only navigation.
  const payload={title:localized('Проверенный грант','Тексерілген грант','Verified fixture grant'),description:localized('Официальные условия','Ресми шарттар','Official conditions'),organization:'Fixture organization',type:'grant',country:'KZ',categoryId:'ai',url:'https://example.org/grant',deadline:new Date(Date.now()+48*3600000).toISOString(),status:'approved'}
  expect((await staff.request.post(api+'/admin/opportunities',{...auth,data:payload})).status()).toBe(409)
  const verified=await staff.request.post(api+'/admin/opportunities',{...auth,data:{...payload,verify:{evidenceUrl:payload.url,deadlineTimezone:'UTC'}}})
  await expect(verified).toBeOK()
  opportunity=await verified.json()
 }finally{await staff.close()}
 const id=opportunity!.id
 await login(page.request,'reader')
 await page.goto('/en/profile');await onboard(page)
 for(const locale of locales){
  const list=await request.get(api+`/public/opportunities?locale=${locale}`);await expect(list).toBeOK()
  const items=(await list.json()).items as Opportunity[]
  expect(items).toHaveLength(1)
  expect(items[0]).toMatchObject({id,deadlineTimezone:'UTC',url:'https://example.org/grant'})
  expect(items[0].verificationId).toBeTruthy();expect(items[0].verifiedAt).toBeTruthy()
  await page.goto(`/${locale}/opportunities`)
  await expect(page.locator(`[data-opportunity-id="${id}"]`)).toBeVisible()
  await page.goto(`/${locale}/opportunities/${id}`)
  await expect(page.getByRole('heading',{level:1})).toHaveText(items[0].title[locale])
  await expect(page.locator('.opportunity-facts')).toContainText('UTC')
 }
 const card=page.locator(`[data-opportunity-id="${id}"]`)
 const receipt=page.waitForResponse(r=>r.url().endsWith(`/account/saved/opportunity/${id}`)&&r.request().method()==='POST')
 await card.getByRole('button',{name:'Save',exact:true}).click()
 const recorded=await receipt;expect(recorded.ok()).toBe(true)
 expect(recorded.request().postDataJSON()).toMatchObject({locale:'en',context:'catalog'})
 expect(recorded.request().postDataJSON().verificationId).toBeTruthy()
 await expect(card.getByRole('button',{name:'Remove from saved'})).toHaveAttribute('aria-pressed','true')
 const saved=await (await page.request.get(api+'/account/saved')).json()
 expect(saved.opportunities.some((item:Opportunity)=>item.id===id)).toBe(true)
 await page.route('https://example.org/grant',route=>route.fulfill({contentType:'text/html',body:'<h1>Local intercepted fixture</h1>'}))
 const outbound=page.waitForResponse(r=>r.url().endsWith(`/public/opportunities/${id}/outbound`)&&r.request().method()==='POST')
 await card.getByRole('button',{name:'Apply',exact:true}).click()
 const result=await outbound;expect(result.ok()).toBe(true)
 expect(result.request().postDataJSON()).toMatchObject({locale:'en',context:'catalog'})
 expect(result.request().postDataJSON().verificationId).toBeTruthy()
 await expect(page).toHaveURL('https://example.org/grant')
 await expect(page.getByRole('heading',{name:'Local intercepted fixture'})).toBeVisible()
 expect(errors).toEqual([])
})

test('editorial launch remains readable, voting and discussion are actually disabled',async({browser,page,request})=>{
 const staff=await browser.newContext({baseURL:process.env.CREATA_WEB_URL})
 let id:string
 try{
  const auth=await login(staff.request,'admin')
  const res=await staff.request.post(api+'/admin/launches',{...auth,data:{slug:'p0-fixture-launch',name:'P0 fixture launch',tagline:localized('Команда','Команда','Team'),description:localized('Описание','Сипаттама','Description'),team:localized('Команда','Команда','Team'),url:'https://example.org/product',launchDate:'2026-11-14',country:'KZ',categoryId:'startups',photo:''}})
  await expect(res).toBeOK()
  const draft=await res.json();id=draft.id
  expect((await request.get(api+'/public/launches/p0-fixture-launch')).status()).toBe(404)
  await expect(await staff.request.patch(api+`/admin/launches/${id}`,{...auth,data:{expectedRevision:draft.revision,status:'published'}})).toBeOK()
 }finally{await staff.close()}
 const reader=await login(page.request,'reader')
 await page.goto('/en/launches/p0-fixture-launch')
 await onboard(page)
 await expect(page.getByRole('heading',{level:1})).toHaveText('P0 fixture launch')
 await expect(page.locator('#discussion')).toContainText('Discussion and voting are not available yet.')
 await expect(page.locator('#launch-comment')).toHaveCount(0)
 await expect(page.getByRole('button',{name:'Upvote',exact:true})).toHaveCount(0)
 expect((await page.request.post(api+`/account/launches/${id!}/vote`,{...reader,data:{voted:true}})).status()).toBe(403)
 expect((await page.request.post(api+`/account/launches/${id!}/comments`,{...reader,data:{body:'Fixture',clientId:'p0-fixture-comment'}})).status()).toBe(403)
})

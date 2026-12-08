import {expect,test} from '@playwright/test'
import {writeFileSync} from 'node:fs'

const instance=process.env.CREATA_PUBLIC_AUDIT_INSTANCE
test.skip(!instance,'Requires an isolated public audit fixture')
test.beforeEach(async({request,context})=>{
 const response=await request.get('/api/creata/v1/auth/me')
 await expect(response).toBeOK()
 expect(response.headers()['x-creata-verify-instance']).toBe(instance)
 const allowed=new Set([process.env.CREATA_WEB_URL,process.env.CREATA_TEST_API_ORIGIN])
 await context.route('**/*',route=>{
  const url=new URL(route.request().url())
  return !['http:','https:'].includes(url.protocol)||allowed.has(url.origin)?route.continue():route.abort()
 })
})

test('spotlight artwork links retain the localized story name with or without a photograph',async({page})=>{
 await page.setViewportSize({width:1440,height:1000})
 await page.emulateMedia({reducedMotion:'reduce'})
 await page.goto('/ru')
 const picker=page.getByTestId('home-spotlight-picker')
 const choices=picker.getByRole('button')
 const artwork=page.getByTestId('home-spotlight-transition').locator('a').first()
 const headline=page.locator('#home-spotlight-title')
 const firstPhoto=choices.filter({has:page.locator('img')}).first()
 await expect(firstPhoto).toBeVisible()
 const photoId=await firstPhoto.getAttribute('data-story-id')
 const photoChoice=picker.locator(`button[data-story-id="${photoId}"]`)
 await expect(photoChoice).toBeVisible()
 const fallbackChoice=choices.filter({hasNot:page.locator('img')}).first()
 if(await fallbackChoice.count()){
  await fallbackChoice.click()
  await expect(artwork.locator('img')).toHaveCount(0)
  await expect.soft(artwork).toHaveAccessibleName(await headline.innerText())
 }else{
  // Fresh fixture snapshots may not contain the synthetic coverless story.
  // Reproduce a real failed image load without changing any article.
  const src=await photoChoice.locator('img').getAttribute('src')
  const original=src?.includes('/_next/image')?new URL(src,page.url()).searchParams.get('url'):src
  expect(original).toBeTruthy()
  await page.route(url=>url.href===new URL(original!,page.url()).href,route=>route.abort())
  await page.reload()
  await expect(photoChoice).toBeVisible()
  await photoChoice.click()
  await expect(artwork.locator('img')).toHaveCount(0)
  await expect.soft(artwork).toHaveAccessibleName(await headline.innerText())
  await page.unrouteAll({behavior:'ignoreErrors'})
  await page.reload()
 }
 await photoChoice.click()
 await expect(artwork.locator('img')).toBeVisible()
 await expect(artwork).toHaveAccessibleName(await headline.innerText())
})

test('desktop opportunity calendar stays in place when the branded fonts arrive',async({browser},testInfo)=>{
 const origin=process.env.CREATA_WEB_URL!
 const context=await browser.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:1,reducedMotion:'no-preference',locale:'ru-RU'})
 try{
  const page=await context.newPage()
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url())
   if(!['http:','https:'].includes(url.protocol))return route.continue()
   if(url.origin!==new URL(origin).origin&&url.origin!==process.env.CREATA_TEST_API_ORIGIN)return route.abort()
   if(url.pathname.endsWith('.woff2'))await new Promise(resolve=>setTimeout(resolve,300))
   return route.continue()
  })
  await page.addInitScript(()=>{
   let cls=0,sum=0,start=0,last=0
   const shifts:unknown[]=[]
   Object.assign(window,{calendarLayout:()=>({cls,shifts})})
   new PerformanceObserver(entries=>{
    for(const metric of entries.getEntries()){
     const shift=metric as PerformanceEntry&{hadRecentInput:boolean;value:number;sources?:{node:Node;previousRect:DOMRectReadOnly;currentRect:DOMRectReadOnly}[]}
     if(shift.hadRecentInput)continue
     if(!sum||shift.startTime-last>1000||shift.startTime-start>5000){sum=0;start=shift.startTime}
     sum+=shift.value;last=shift.startTime;cls=Math.max(cls,sum)
     shifts.push({time:shift.startTime,value:shift.value,sources:shift.sources?.map(source=>({node:source.node?.nodeName,classes:source.node instanceof Element?source.node.className:undefined,previous:source.previousRect.toJSON(),current:source.currentRect.toJSON()}))})
    }
   }).observe({type:'layout-shift',buffered:true})
  })
  await page.goto(origin+'/ru/opportunities',{waitUntil:'load'})
  await page.evaluate(()=>document.fonts.ready)
  await page.waitForTimeout(500)
  const layout=await page.evaluate(()=>(window as unknown as{calendarLayout:()=>{cls:number;shifts:unknown[]}}).calendarLayout())
  writeFileSync(testInfo.outputPath('calendar-cls.json'),JSON.stringify(layout,null,2)+'\n')
  expect(layout.cls).toBeLessThanOrEqual(.1)
  const calendar=page.getByTestId('deadline-navigator')
  await expect(calendar).toBeVisible()
  await calendar.locator('[data-date]:not([data-date="all"])').filter({has:page.locator('time')}).first().click()
  await expect(page.getByTestId('deadline-panel')).not.toHaveAttribute('data-date','all')
 }finally{await context.close()}
})

import {expect,test,type Page} from '@playwright/test'
import {writeFileSync} from 'node:fs'
import {copy} from '@/lib/i18n'

// The reference story and opportunities are part of the isolated audit seed.
const instance=process.env.CREATA_PUBLIC_AUDIT_INSTANCE
test.skip(!instance,'Requires the isolated audit fixture')
test.use({reducedMotion:'reduce'})
test.beforeEach(async({request})=>{
 const response=await request.get('/api/creata/v1/auth/me')
 await expect(response).toBeOK()
 expect(response.headers()['x-creata-verify-instance']).toBe(instance)
})

async function changeLocale(page:Page,from:'ru'|'kk'|'en',to:'ru'|'kk'|'en',mobile=false){
 const header=page.locator('.site-header')
 if(mobile)await header.getByRole('button',{name:copy[from].menu,exact:true}).click()
 const scope=mobile?page.locator('#creata-menu'):header
 await scope.getByRole('button',{name:to==='kk'?'ҚАЗ':to.toUpperCase(),exact:true}).click()
 await expect(page.locator('html')).toHaveAttribute('lang',to)
 await expect(page.locator('#creata-menu')).not.toBeVisible()
}

test('locale switch keeps region filters, repeated and encoded values, pagination and hash',async({page})=>{
 await page.setViewportSize({width:1440,height:900})
 await page.goto('/ru/latest?region=UZ')
 await changeLocale(page,'ru','en')
 await expect(page).toHaveURL('/en/latest?region=UZ')
 await expect(page.getByRole('heading',{level:1})).toHaveText('Uzbekistan')
 await expect(page.locator('.site-header .language-switch button[aria-pressed=true]')).toBeFocused()
 const suffix='?region=UZ&region=KZ&section=technology&q=AI%20%2B%20EDU&page=2#main-content'
 await page.goto('/ru/latest'+suffix)
 await changeLocale(page,'ru','kk')
 await expect(page).toHaveURL('/kk/latest'+suffix)
 await expect(page.getByRole('heading',{level:1})).toHaveText('Технологиялар')

 await page.setViewportSize({width:390,height:844})
 await page.goto('/kk/articles/akku-vtoraya-zhizn#article-sources')
 await changeLocale(page,'kk','en',true)
 await expect(page).toHaveURL('/en/articles/akku-vtoraya-zhizn#article-sources')
 await expect(page.locator('#article-sources')).toBeVisible()
 await page.goto('/en/search?q=AI%20%26%20%2B%20robotics')
 await changeLocale(page,'en','ru',true)
 await expect(page).toHaveURL('/ru/search?q=AI%20%26%20%2B%20robotics')
 await expect(page.locator('.site-header .original-menu-trigger')).toBeFocused()
})

test('opportunity filters show a clear no-match state, localized countries and reset to the calendar',async({page})=>{
 await page.setViewportSize({width:390,height:844})
 await page.goto('/ru/opportunities')
 const country=page.locator('#opp-country'),type=page.locator('#opp-type')
 await expect(country.locator('option[value="KZ"]')).toHaveText('Казахстан')
 await expect(country.locator('option[value="Online"]')).toHaveText('Онлайн')
 await type.selectOption('program');await country.selectOption('Online')
 await page.locator('.listing-toolbar').getByRole('button',{name:'Применить фильтры',exact:true}).click()
 await expect(page.getByRole('heading',{name:'По выбранным фильтрам ничего не найдено'})).toBeVisible()
 await expect(page.getByText('Новые возможности скоро появятся',{exact:true})).toHaveCount(0)
 await changeLocale(page,'ru','kk',true)
 await expect(page).toHaveURL(url=>url.pathname==='/kk/opportunities'&&url.searchParams.get('type')==='program'&&url.searchParams.get('country')==='Online')
 await expect(country.locator('option[value="KZ"]')).toHaveText('Қазақстан')
 await expect(type).toHaveValue('program');await expect(country).toHaveValue('Online')
 await page.getByRole('link',{name:'Сүзгілерді тазалау',exact:true}).click()
 await expect(page).toHaveURL('/kk/opportunities')
 await expect(type).toHaveValue('');await expect(country).toHaveValue('')
 const calendar=page.getByTestId('deadline-navigator')
 await expect(calendar).toBeVisible()
 await calendar.locator('button[data-date]:not([data-date="all"])').first().click()
 await expect(page.getByTestId('deadline-panel')).not.toHaveAttribute('data-date','all')
})

test('short article region codes do not split into letters on narrow phones',async({page})=>{
 await page.setViewportSize({width:320,height:844})
 for(const locale of ['ru','kk','en']){
  await page.goto('/'+locale+'/articles/akku-vtoraya-zhizn')
  await page.evaluate(()=>document.fonts.ready)
  const region=page.locator('.article-header .card-kicker > span').filter({hasText:/^KZ$/})
  await expect(region).toBeVisible()
  expect(await region.evaluate(element=>{
   const text=document.createRange();text.selectNodeContents(element)
   return text.getClientRects().length
  })).toBe(1)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
 }
})

test('atlas functional labels are readable and all regions remain selectable by touch and keyboard',async({browser})=>{
 const context=await browser.newContext({isMobile:true,hasTouch:true,viewport:{width:320,height:844},reducedMotion:'reduce'})
 try{
  const page=await context.newPage()
  for(const locale of ['ru','kk','en']){
   await page.goto('/'+locale+'/regions?region=KZ')
   await page.evaluate(()=>document.fonts.ready)
   const explorer=page.getByTestId('regions-explorer')
   const tiny=await explorer.evaluate(element=>Array.from(element.querySelectorAll('*')).flatMap(node=>{
    if(!(node instanceof HTMLElement)||!node.checkVisibility()||node.closest('[aria-hidden=true],.sr-only')||!Array.from(node.childNodes).some(child=>child.nodeType===Node.TEXT_NODE&&child.textContent?.trim()))return []
    const size=parseFloat(getComputedStyle(node).fontSize)
    return size<12?[{text:node.textContent?.trim(),size}]:[]
   }))
   expect(tiny).toEqual([])
   const stage=explorer.getByTestId('news-globe-stage')
   await stage.focus();await stage.press('ArrowLeft')
   await expect(stage).not.toHaveAttribute('data-orientation','67,48')
   const chooser=explorer.getByRole('combobox')
   await expect(chooser).toBeVisible()
   expect((await chooser.boundingBox())!.height).toBeGreaterThanOrEqual(44)
   await chooser.selectOption('JP')
   await expect(page.getByTestId('region-archive')).toHaveAttribute('data-region','JP')
   expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
  }
 }finally{await context.close()}
})

test('spotlight uses genuinely smaller thumbnails only for bundled public assets',async({page,request},testInfo)=>{
 await page.setViewportSize({width:390,height:844})
 await page.goto('/ru')
 const picker=page.getByTestId('home-spotlight-picker')
 await expect(picker.getByRole('button')).toHaveCount(5)
 const images=picker.locator('img')
 // An approved story may legitimately lack a photo and render the brand
 // fallback. The concurrent disposable editorial fixture can add one.
 expect(await images.count()).toBeGreaterThan(0)
 expect(await images.count()).toBeLessThanOrEqual(5)
 for(const image of await images.all()){
  await image.evaluate(node=>{(node as HTMLImageElement).loading='eager'})
  await expect.poll(()=>image.evaluate(node=>(node as HTMLImageElement).complete&&(node as HTMLImageElement).naturalWidth>0)).toBe(true)
 }
 const evaluated=await images.evaluateAll(nodes=>nodes.map(node=>{
  const image=node as HTMLImageElement
  return {src:image.getAttribute('src')||'',srcSet:image.srcset}
 }))
 const resized=evaluated.filter(image=>image.srcSet.includes('/_next/image'))
 expect(resized.length).toBeGreaterThan(0)
 const derivatives=await images.evaluateAll(nodes=>nodes.map(node=>(node as HTMLImageElement).currentSrc))
 expect(derivatives.filter(src=>src.includes('/_next/image')).length).toBe(resized.length)
 const measured:{source:string;width:number;originalBytes:number;thumbnailBytes:number}[]=[]
 for(const image of derivatives.filter(src=>src.includes('/_next/image'))){
  const url=new URL(image),source=url.searchParams.get('url')!
  expect(source).toMatch(/^\/images\/home\/stories\//)
  const original=await request.get(source),thumbnail=await request.get(url.pathname+url.search)
  await expect(original).toBeOK();await expect(thumbnail).toBeOK()
  expect(thumbnail.headers()['content-type']).toMatch(/^image\//)
  const originalBytes=(await original.body()).length,thumbnailBytes=(await thumbnail.body()).length,width=Number(url.searchParams.get('w'))
  expect(thumbnailBytes).toBeLessThan(originalBytes)
  expect(width).toBeLessThanOrEqual(256)
  measured.push({source,width,originalBytes,thumbnailBytes})
 }
 for(const original of evaluated.filter(image=>!image.srcSet)){
  expect(original.src).not.toContain('/_next/image')
 }
 // Protect all revision-controlled aliases; only versioned, bundled references
 // belong in the public optimizer even if their current original is readable.
 const legacy=await request.get('/_next/image?url='+encodeURIComponent('/news/photos/c35.jpg')+'&w=128&q=75')
 expect(legacy.status()).toBe(400)
 const linkedOriginal=evaluated.find(image=>!image.srcSet&&/^https?:/.test(image.src))
 expect(linkedOriginal).toBeTruthy()
 const publishedPhoto=await request.get(linkedOriginal!.src)
 await expect(publishedPhoto).toBeOK()
 const cachedPhoto=await request.get('/_next/image?url='+encodeURIComponent(linkedOriginal!.src)+'&w=128&q=75')
 expect(cachedPhoto.status()).toBe(400)
 const privatePath=process.env.CREATA_AUDIT_PRIVATE_PHOTO_PATH
 if(privatePath){
  const original=await request.get(privatePath)
  expect(original.status()).toBe(404)
  const derivative=await request.get('/_next/image?url='+encodeURIComponent(privatePath)+'&w=128&q=75')
  expect(derivative.status()).toBe(400)
  expect(derivative.headers()['cache-control']||'').not.toMatch(/immutable|s-maxage=[1-9]/)
 }
 writeFileSync(testInfo.outputPath('thumbnail-responses.json'),JSON.stringify({
  measured,optimizedCount:resized.length,originalCount:evaluated.length-resized.length,
  currentPublishedOriginal:publishedPhoto.status(),blockedDerivative:cachedPhoto.status(),
 },null,2)+'\n')

 // Deliberately fail one *safe* derivative after the normal network check.
 // The existing image fallback first retries its original bundle path.
 const source=measured[0].source
 let blocked=false
 await page.route(url=>url.pathname==='/_next/image'&&url.searchParams.get('url')===source,route=>{
  blocked=true
  return route.fulfill({status:503,body:'Local test: derivative unavailable'})
 })
 await page.reload()
 await expect.poll(()=>blocked).toBe(true)
 const fallback=picker.locator(`img[src="${source}"]`)
 await expect(fallback).toHaveCount(1)
 await expect.poll(()=>fallback.evaluate(node=>(node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
})

test('original newspaper shows measured PDF size without downloading it',async({page,request})=>{
 const pdf='/newspaper/issues/01/creata-news-01.pdf'
 const response=await request.head(pdf)
 await expect(response).toBeOK()
 expect(Number(response.headers()['content-length'])).toBe(63276137)
 await page.goto('/ru/gazeta/01',{waitUntil:'domcontentloaded'})
 // The preserved print HTML may include its own embedded legacy toolbar.
 // Inspect the localized, outer reader toolbar, not its imported content.
 const link=page.locator('.gazeta-reader > .gazeta-reader-toolbar a[href$=".pdf"]:visible').first()
 await expect(link).toContainText('63,3')
 await expect(page.locator('.sheet')).toHaveCount(36)
 // When metadata is unavailable the original print link still works and
 // nothing falsely claims a known download size.
 const href=await link.getAttribute('href')
 const original=new URL(href!, page.url()).href
 let failedHead=false
 await page.route(url=>url.href===original,route=>{
  if(route.request().method()!=='HEAD')return route.continue()
  failedHead=true
  return route.fulfill({status:404,headers:{'Access-Control-Allow-Origin':'*'}})
 })
 await page.reload({waitUntil:'domcontentloaded'})
 await expect.poll(()=>failedHead).toBe(true)
 await expect(link).toHaveText('Открыть PDF')
})

test('headlines balance without changing article content',async({page})=>{
 await page.setViewportSize({width:1440,height:900})
 for(const locale of ['ru','kk','en']){
  await page.goto('/'+locale)
  await page.evaluate(()=>document.fonts.ready)
  const pair=page.locator('.classic-home-pair-grid .article-card h2').first()
  await expect(pair).toHaveCSS('text-wrap-mode','wrap')
  await expect(pair).toHaveCSS('text-wrap-style','balance')
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
 }
})

test('mobile article has low cumulative layout shift in three cold production samples',async({browser},testInfo)=>{
 test.setTimeout(120000)
 const origin=new URL(process.env.CREATA_WEB_URL!).origin
 const samples:unknown[]=[]
 for(let i=0;i<3;i++){
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'})
  try{
   const page=await context.newPage(),cdp=await context.newCDPSession(page)
   await cdp.send('Network.enable')
   await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:70,downloadThroughput:500000,uploadThroughput:250000})
   await cdp.send('Emulation.setCPUThrottlingRate',{rate:3})
   await page.addInitScript(()=>{
    let cls=0,sum=0,start=0,last=0,lcp=0
    const shifts:{time:number;value:number;sources:unknown[]}[]=[]
    const observation=()=>({cls,lcp,shifts})
    Object.assign(window,{creataLayoutObservation:observation})
    new PerformanceObserver(entries=>{
     for(const metric of entries.getEntries()){
      const shift=metric as PerformanceEntry&{hadRecentInput:boolean;value:number;sources?:{node:Node;previousRect:DOMRectReadOnly;currentRect:DOMRectReadOnly}[]}
      if(shift.hadRecentInput)continue
      if(!sum||shift.startTime-last>1000||shift.startTime-start>5000){sum=0;start=shift.startTime}
      sum+=shift.value;last=shift.startTime;cls=Math.max(cls,sum)
      shifts.push({time:shift.startTime,value:shift.value,sources:(shift.sources||[]).map(source=>({node:source.node instanceof Element?source.node.tagName+'.'+source.node.className:source.node?.nodeName,previous:source.previousRect.toJSON(),current:source.currentRect.toJSON()}))})
     }
    }).observe({type:'layout-shift',buffered:true})
    new PerformanceObserver(entries=>{for(const metric of entries.getEntries())lcp=metric.startTime}).observe({type:'largest-contentful-paint',buffered:true})
   })
   const response=await page.goto(origin+'/ru/articles/akku-vtoraya-zhizn',{waitUntil:'load',timeout:45000})
   expect(response?.status()).toBe(200)
   await page.waitForTimeout(2200)
   const observed=await page.evaluate(()=>(window as unknown as{creataLayoutObservation:()=>{cls:number;lcp:number;shifts:unknown[]}}).creataLayoutObservation())
   samples.push({sample:i+1,...observed})
   await page.screenshot({path:testInfo.outputPath('article-cls-'+(i+1)+'.png')})
   expect.soft(observed.cls,`sample ${i+1} CLS`).toBeLessThanOrEqual(.1)
   expect.soft(observed.lcp,`sample ${i+1} LCP`).toBeGreaterThan(0)
   expect.soft(observed.lcp,`sample ${i+1} LCP`).toBeLessThanOrEqual(2500)
  }finally{await context.close()}
 }
 writeFileSync(testInfo.outputPath('article-cls.json'),JSON.stringify(samples,null,2)+'\n')
})

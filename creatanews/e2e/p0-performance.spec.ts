import {test,expect,type Page} from '@playwright/test'
import {writeFileSync} from 'node:fs'
import type {Article} from '@/lib/models'

test.skip(process.env.CREATA_LAB_PERFORMANCE!=='1','Requires isolated production web-build lab profile')
type ShiftSource={element:string;previous:{x:number;y:number;width:number;height:number};current:{x:number;y:number;width:number;height:number}}
type InteractionSample={name:string;duration:number;inputDelay:number;processingTime:number;presentationDelay:number}
type Metrics={interactionEvents:InteractionSample[];lcp:number;fcp:number;cls:number;interactionLatency:number|null;url:string;navigation:number;transferBytes:number;scrollY:number;shifts:{time:number;value:number;scrollY:number;headerHeight:number;mainY:number;className:string;sources:ShiftSource[]}[]}
type Observations={interactionEvents:InteractionSample[];lcp:number;cls:number;interactions:Record<number,number>;shifts:Metrics['shifts']}
test('mobile laboratory cold/warm Home, article and catalog (not real-user p75)',async({browser,request})=>{
 test.setTimeout(240000)
 const reportPath=process.env.CREATA_LAB_REPORT
 expect(reportPath).toBeTruthy()
 const list=await request.get('/api/creata/v1/public/articles?locale=en')
 await expect(list).toBeOK()
 const article=((await list.json()).items as Article[]).find(item=>item.format!=='graphic')
 expect(article).toBeTruthy()
 const origin=new URL(process.env.CREATA_WEB_URL!).origin
 const allowedOrigins=new Set([origin,new URL(process.env.CREATA_TEST_API_ORIGIN!).origin])
 const login=await request.post('/api/creata/v1/auth/dev-login',{data:{role:'editor'}});await expect(login).toBeOK()
 const me=await(await request.get('/api/creata/v1/auth/me')).json()
 const loc=(text:string)=>({ru:text,kk:text,en:text});const url='https://example.org/fixture-lab'
 await expect(await request.post('/api/creata/v1/admin/opportunities',{headers:{'X-CSRF-Token':me.csrfToken},data:{title:loc('Lab opportunity fixture'),description:loc('Local fixture only'),organization:'Lab fixture',type:'grant',country:'KZ',categoryId:'ai',url,deadline:new Date(Date.now()+48*3600000).toISOString(),status:'approved',verify:{evidenceUrl:url,deadlineTimezone:'UTC'}}})).toBeOK()
 const rows:{page:string;cache:'cold'|'warm';sample:Metrics;beforeInteraction:Metrics;exceeds:string[]}[]=[]
 const external=new Set<string>()
 const save=()=>writeFileSync(reportPath!,JSON.stringify({scope:'Local production Next build; Chromium synthetic single sample per page/cache; no RUM percentile or production ingress claim',viewport:{width:390,height:844},deviceScaleFactor:2,cpuSlowdown:4,network:{latencyMs:150,downloadBitsPerSecond:1_600_000,uploadBitsPerSecond:750_000},targets:{lcpMs:2500,interactionMs:200,cls:.1,fcpStretchMs:2000},unexpectedThirdPartyOrigins:[...external],sampleCollection:rows.length===6?'COMPLETE':'PARTIAL',labThresholds:rows.length!==6?'NOT_MEASURED':rows.some(row=>row.exceeds.some(item=>['LCP','CLS','interaction latency'].includes(item)))?'FAIL':rows.some(row=>row.sample.interactionLatency===null)?'NOT_MEASURED':'PASS',rows},null,2)+'\n')
 const read=async(page:Page):Promise<Metrics>=>page.evaluate(()=>{
  const observed=(window as unknown as {creataLab:Observations}).creataLab
  const nav=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming
  return {interactionEvents:observed.interactionEvents,lcp:Math.round(observed.lcp),fcp:Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime||0),cls:Number(observed.cls.toFixed(5)),interactionLatency:Object.values(observed.interactions).length?Math.max(...Object.values(observed.interactions)):null,url:location.pathname,scrollY:window.scrollY,shifts:observed.shifts,navigation:Math.round(nav.duration),transferBytes:Math.round(nav.transferSize+performance.getEntriesByType('resource').reduce((sum,value)=>sum+(value as PerformanceResourceTiming).transferSize,0))}
 })
 const routeDefs=[{key:'home',path:'/en'},{key:'article',path:`/en/articles/${article!.slug}`},{key:'catalog',path:'/en/opportunities'}]
 for(const route of routeDefs){
  const context=await browser.newContext({baseURL:origin,viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2,reducedMotion:'reduce'})
  try{
   // Use CDP blocking rather than interception, which would disable the HTTP
   // cache and invalidate the warm run. Fixture has no external provider.
   const page=await context.newPage(),cdp=await context.newCDPSession(page)
   page.on('request',req=>{try{const target=new URL(req.url());if(['http:','https:'].includes(target.protocol)&&!allowedOrigins.has(target.origin))external.add(target.origin)}catch{}})
   await cdp.send('Network.enable')
   await cdp.send('Network.setBlockedURLs',{urls:['https://*']})
   await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:150,downloadThroughput:1_600_000/8,uploadThroughput:750_000/8,connectionType:'cellular3g'})
   await cdp.send('Emulation.setCPUThrottlingRate',{rate:4})
   await page.addInitScript(()=>{
    const observations:Observations={interactionEvents:[],lcp:0,cls:0,interactions:{},shifts:[]}
    let sessionStart=0,lastShift=0,sessionValue=0
    Object.assign(window,{creataLab:observations})
    new PerformanceObserver(entries=>{for(const e of entries.getEntries())observations.lcp=e.startTime}).observe({type:'largest-contentful-paint',buffered:true})
    new PerformanceObserver(entries=>{for(const e of entries.getEntries()){const shift=e as PerformanceEntry&{hadRecentInput:boolean;value:number;sources?:{node:Node|null;previousRect:DOMRectReadOnly;currentRect:DOMRectReadOnly}[]};if(shift.hadRecentInput)continue;if(!sessionStart||shift.startTime-lastShift>=1000||shift.startTime-sessionStart>=5000){sessionStart=shift.startTime;sessionValue=0}lastShift=shift.startTime;sessionValue+=shift.value;observations.cls=Math.max(observations.cls,sessionValue);const rect=(r:DOMRectReadOnly)=>({x:r.x,y:r.y,width:r.width,height:r.height});observations.shifts.push({time:Math.round(shift.startTime),value:shift.value,scrollY:scrollY,headerHeight:document.querySelector('header.site-header')?.getBoundingClientRect().height??0,mainY:document.querySelector('main')?.getBoundingClientRect().y??0,className:(document.querySelector('.app-shell')?.className??'').toString(),sources:(shift.sources||[]).map(source=>({element:source.node instanceof Element?source.node.tagName+'.'+[...source.node.classList].slice(0,3).join('.'):'unknown',previous:rect(source.previousRect),current:rect(source.currentRect)}))})}}).observe({type:'layout-shift',buffered:true})
    new PerformanceObserver(entries=>{for(const e of entries.getEntries()){const event=e as PerformanceEntry&{interactionId:number;duration:number;processingStart:number;processingEnd:number};if(event.interactionId){observations.interactions[event.interactionId]=Math.max(observations.interactions[event.interactionId]||0,event.duration);observations.interactionEvents.push({name:event.name,duration:event.duration,inputDelay:Math.round(event.processingStart-event.startTime),processingTime:Math.round(event.processingEnd-event.processingStart),presentationDelay:Math.max(0,Math.round(event.startTime+event.duration-event.processingEnd))})}}}).observe({type:'event',buffered:true,durationThreshold:16} as PerformanceObserverInit)
   })
   for(const cache of ['cold','warm'] as const){
    const loaded=await page.goto(route.path,{waitUntil:'load',timeout:90000})
    expect(loaded?.status()).toBe(200)
    await expect(page.getByRole('heading',{level:1})).toBeVisible()
    if(route.key==='article')await expect(page.getByRole('heading',{level:1})).toHaveText(article!.title.en)
    if(route.key==='home')await expect(page.getByRole('heading',{level:1})).toHaveText(article!.title.en)
    if(route.key==='catalog')await expect(page.getByRole('link',{name:'Lab opportunity fixture',exact:true})).toBeVisible()
    await page.evaluate(()=>document.fonts.ready)
    await expect.poll(async()=>(await read(page)).lcp,{timeout:15000}).toBeGreaterThan(0)
    // Let pending above-fold media settle, then perform one real menu
    // interaction. Event Timing is a lab diagnostic, not field INP.
    await page.waitForTimeout(1500)
    const beforeInteraction=await read(page)
    const menu=page.getByRole('button',{name:'Open menu'})
    const menuDialog=page.locator('#creata-menu')
    await menu.click()
    await expect(menuDialog).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(1)
    await menuDialog.getByRole('button',{name:'Close',exact:true}).click()
    await expect(menuDialog).not.toBeVisible()
    await page.waitForTimeout(500)
    const sample=await read(page)
    expect(sample.fcp).toBeGreaterThan(0)
    expect(sample.lcp).toBeGreaterThanOrEqual(sample.fcp)
    const exceeds:string[]=[]
    if(sample.lcp>2500)exceeds.push('LCP')
    if(sample.cls>.1)exceeds.push('CLS')
    if(sample.interactionLatency===null)exceeds.push('interaction not observed (below observer threshold or unavailable)')
    else if(sample.interactionLatency>200)exceeds.push('interaction latency')
    if(sample.fcp>=2000)exceeds.push('FCP stretch')
    rows.push({page:route.key,cache,sample,beforeInteraction,exceeds});save()
   }
  }finally{await context.close()}
 }
 expect(rows).toHaveLength(6)
 expect(external.size).toBe(0)
})

test('reduced-motion menu opens and closes without scheduling menu animations',async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'})
 await page.addInitScript(()=>{
  const nativeAnimate=Element.prototype.animate
  Object.assign(window,{menuAnimations:0})
  Element.prototype.animate=function(this:Element,...args:Parameters<Element['animate']>){
   if(this.closest('#creata-menu')){
    const state=window as unknown as {menuAnimations:number}
    state.menuAnimations++
   }
   return nativeAnimate.apply(this,args)
  }
 })
 await page.goto('/en')
 const opener=page.getByRole('button',{name:'Open menu'}),dialog=page.locator('#creata-menu')
 await opener.click()
 await expect(dialog).toHaveAttribute('data-state','open')
 await expect(dialog).toBeVisible()
 await dialog.getByRole('button',{name:'Close',exact:true}).click()
 await expect(dialog).toBeHidden()
 await expect(opener).toHaveAttribute('aria-expanded','false')
 expect(await page.evaluate(()=>document.body.style.overflow)).toBe('')
 expect(await page.evaluate(()=>(window as unknown as {menuAnimations:number}).menuAnimations)).toBe(0)
})

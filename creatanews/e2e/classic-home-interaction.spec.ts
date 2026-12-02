import {expect,test,type Page} from '@playwright/test'
import {createPipelineDemo,DEMO_PIPELINE_KEY,type DemoSeed} from '@creata/demo-pipeline'
import type {Article,Locale} from '@creata/contracts'
import demoSeed from '../src/demo/content.json'
import imageSources from '../content/home-story-image-sources.json'

const homeURL=process.env.CREATA_HOME_TEST_URL||process.env.CREATA_WEB_TEST_URL
if(homeURL)test.use({baseURL:homeURL})

async function published(page:Page,locale:Locale){
 const response=await page.request.get(`/api/creata/v1/public/articles?locale=${locale}&limit=24`)
 await expect(response).toBeOK()
 return (await response.json()).items as Article[]
}

async function expectSpotlight(page:Page,article:Article,locale:Locale){
 const panel=page.getByTestId('home-spotlight-transition')
 const lead=page.getByTestId('home-lead')
 await expect(lead.getByRole('heading',{level:1})).toHaveText(article.title[locale])
 await expect(lead.getByRole('heading',{level:1}).getByRole('link')).toHaveAttribute('href',`/${locale}/articles/${article.slug}`)
 await expect(lead).toContainText(article.lead[locale])
 if(article.author?.name)await expect(lead).toContainText(article.author.name)
 const source=imageSources.assets.find(item=>item.slug===article.slug)
 const curated=source&&(!article.media?.url||/\/maps\/[^/?]+\.svg(?:\?|$)/i.test(article.media.url))
 const credit=curated?source.credit:article.media?.credit
 if(credit)await expect(panel).toContainText(credit)
}

async function openHome(page:Page,locale:Locale){
 await page.goto(`/${locale}`)
 // The existing carousel's initialized snap list confirms client hydration
 // in both real-API and browser-local demo modes.
 const viewport=page.getByTestId('home-story-rail').locator('..')
 await expect.poll(async()=>Number(await viewport.getAttribute('data-snap-count'))).toBeGreaterThan(0)
}

async function recordSpotlightMotion(page:Page){
 await page.addInitScript(()=>{
  const nativeAnimate=Element.prototype.animate
  Object.assign(window,{spotlightAnimations:[]})
  Element.prototype.animate=function(keyframes,options){
   if(this.matches('[data-testid="home-spotlight-transition"]'))(window as unknown as {spotlightAnimations:number[]}).spotlightAnimations.push(typeof options==='number'?options:Number(options?.duration))
   return nativeAnimate.call(this,keyframes,options)
  }
 })
}

test('spotlight previews on hover and commits a choice without navigating',async({page})=>{
 await page.setViewportSize({width:1440,height:1000})
 await page.emulateMedia({reducedMotion:'no-preference'})
 await recordSpotlightMotion(page)
 const items=await published(page,'ru');test.skip(items.length<3,'Needs at least three published articles')
 await openHome(page,'ru')
 const picker=page.getByTestId('home-spotlight-picker'),choices=picker.getByRole('button')
 await expect(choices).toHaveCount(Math.min(5,items.length))
 const [first,second,other]=items
 const selected=picker.locator(`[data-story-id="${first.id}"]`),next=picker.locator(`[data-story-id="${second.id}"]`),third=picker.locator(`[data-story-id="${other.id}"]`)
 await expectSpotlight(page,first,'ru')
 await expect(selected).toHaveAttribute('aria-pressed','true')
 const firstImage=await page.getByTestId('home-spotlight-transition').locator('img').evaluateAll(images=>images[0]?.getAttribute('src'))
 await next.hover();await expectSpotlight(page,second,'ru')
 await expect.poll(()=>page.evaluate(()=>(window as unknown as {spotlightAnimations:number[]}).spotlightAnimations)).toEqual([180])
 await expect(selected).toHaveAttribute('aria-pressed','true')
 await expect(next).toHaveAttribute('aria-pressed','false')
 if(firstImage&&second.media?.url&&second.media.url!==first.media?.url)await expect(page.getByTestId('home-spotlight-transition').locator('img').first()).not.toHaveAttribute('src',firstImage)
 await page.mouse.move(0,0);await expectSpotlight(page,first,'ru')
 await next.click();await expect(next).toHaveAttribute('aria-pressed','true')
 await expectSpotlight(page,second,'ru');await expect(page).toHaveURL(/\/ru$/)
 await third.hover();await expectSpotlight(page,other,'ru')
 await page.mouse.move(0,0);await expectSpotlight(page,second,'ru')
 await page.getByTestId('home-lead').getByRole('heading',{level:1}).getByRole('link').click()
 await expect(page).toHaveURL(`/ru/articles/${second.slug}`)
})

test('keyboard previews and commits instantly, retaining direct localized story links',async({page})=>{
 await page.setViewportSize({width:1280,height:960})
 await recordSpotlightMotion(page)
 const items=await published(page,'en');test.skip(items.length<2,'Needs at least two published articles')
 await openHome(page,'en')
 const picker=page.getByTestId('home-spotlight-picker'),first=picker.locator(`[data-story-id="${items[0].id}"]`)
 await first.focus();await page.keyboard.press('Tab')
 const focused=picker.locator('button:focus'),id=await focused.getAttribute('data-story-id'),next=items.find(item=>item.id===id)!
 const second=picker.locator(`[data-story-id="${id}"]`);await expect(second).toBeFocused()
 expect(next.id).not.toBe(items[0].id)
 await expectSpotlight(page,next,'en');await expect(first).toHaveAttribute('aria-pressed','true')
 await page.keyboard.press('Enter');await expect(second).toHaveAttribute('aria-pressed','true')
 await page.getByTestId('home-lead').getByRole('heading',{level:1}).getByRole('link').focus();await expectSpotlight(page,next,'en')
 expect(await page.evaluate(()=>(window as unknown as {spotlightAnimations:number[]}).spotlightAnimations)).toEqual([])
})

test('touch selection fits narrow screens in Kazakh and reduced motion',async({browser})=>{
 const context=await browser.newContext({baseURL:homeURL||process.env.CREATA_WEB_URL||'http://localhost:3002',viewport:{width:320,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'})
 try{
  const page=await context.newPage(),items=await published(page,'kk');test.skip(items.length<2,'Needs at least two published articles')
  await openHome(page,'kk')
  const article=items[1],next=page.getByTestId('home-spotlight-picker').locator(`[data-story-id="${article.id}"]`)
  await next.tap();await expect(next).toHaveAttribute('aria-pressed','true');await expectSpotlight(page,article,'kk')
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
  expect(await page.getByTestId('home-spotlight-transition').evaluate(element=>element.getAnimations().length)).toBe(0)
  await expect(page.getByTestId('home-story-rail')).toBeVisible()
 }finally{await context.close()}
})

test('topic collection expands descriptions and more stories without losing article or topic links',async({page})=>{
 const items=await published(page,'en');test.skip(!items.length,'Needs published stories')
 await openHome(page,'en')
 const collections=page.getByTestId('home-topic-collection'),technology=collections.filter({has:page.locator('h2 a[href="/en/latest?section=technology"]')})
 const collection=await technology.count()?technology:collections.first(),toggle=collection.getByRole('button')
 await expect(collection).toBeVisible()
 const links=collection.locator('.story-grid .article-card h2 a'),original=await links.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href')))
 expect(original.length).toBeGreaterThan(0)
 const topicLink=collection.locator('.section-heading h2 a'),href=await topicLink.getAttribute('href')
 await expect(toggle).toHaveAttribute('aria-expanded','false')
 await expect(collection.locator('.card-lead')).toHaveCount(0)
 await toggle.click();await expect(toggle).toHaveAttribute('aria-expanded','true')
 await expect(collection.locator('.card-lead').first()).toBeVisible()
 const expanded=await links.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href')))
 expect(expanded).toEqual(expect.arrayContaining(original))
 await expect(topicLink).toHaveAttribute('href',href!)
 await toggle.click();await expect(toggle).toHaveAttribute('aria-expanded','false')
 await expect(collection.locator('.card-lead')).toHaveCount(0)
 expect((await links.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href')))).sort()).toEqual(original.sort())
})

test('a published graphic is contained and the new read link opens its canonical chart page',async({page})=>{
 const items=await published(page,'en'),graphic=items.find(item=>item.slug==='demo-creative-teams'&&item.format==='graphic')
 test.skip(!graphic,'Needs the published demo chart')
 await openHome(page,'en')
 const choice=page.getByTestId('home-spotlight-picker').locator(`[data-story-id="${graphic!.id}"]`)
 test.skip(!await choice.count(),'Demo chart is not among current lead candidates')
 await choice.click()
 await expectSpotlight(page,graphic!,'en')
 const panel=page.getByTestId('home-spotlight-transition')
 await expect(panel.locator('img')).toHaveCSS('object-fit','contain')
 const read=panel.getByRole('link',{name:'Read the story'});await expect(read).toHaveAttribute('href',`/en/charts/${graphic!.slug}`)
 await read.click();await expect(page).toHaveURL(`/en/charts/${graphic!.slug}`);await expect(page.getByRole('heading',{level:1})).toHaveText(graphic!.title.en)
})

for(const count of [0,1])test(`spotlight handles ${count} published stories without unnecessary controls`,async({page})=>{
 const auth=await(await page.request.get('/api/creata/v1/auth/me')).json();test.skip(!auth.demo,'Needs isolated browser-local demo mode')
 const seed=createPipelineDemo(demoSeed as unknown as DemoSeed).getSnapshot()
 const first=Object.values(seed.publications)[0]
 seed.publications=count===0?{}:{[first.id]:first}
 await page.addInitScript(({key,state})=>localStorage.setItem(key,JSON.stringify(state)),{key:DEMO_PIPELINE_KEY,state:seed})
 await page.goto('/en')
 const lead=page.getByTestId('home-lead')
 if(count===0){await expect(lead.getByRole('heading',{level:1})).toHaveText('The world is changing. Create with it.');await expect(page.getByText('New stories are taking shape')).toBeVisible()}
 else await expectSpotlight(page,first,'en')
 await expect(page.getByTestId('home-spotlight-picker')).toHaveCount(0)
})

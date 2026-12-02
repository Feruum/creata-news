import {expect,test} from '@playwright/test'
import type {Article,Locale} from '@/lib/models'
import {copy} from '@/lib/i18n'

const profile=process.env.CREATA_HOME_COUNT
test.skip(process.env.CREATA_P0_TEST_MODE!=='1'||!profile,'Requires isolated P0 home-count fixture runner')
const locales:Locale[]=['ru','kk','en']
for(const locale of locales)for(const width of [360,768,1440])for(const theme of ['light','dark'])test(`live ${profile}: ${locale} / ${width}px / ${theme}`,async({page,request})=>{
 const errors:string[]=[]
 page.on('pageerror',error=>errors.push(error.message))
 const response=await request.get(`/api/creata/v1/public/articles?locale=${locale}&limit=24`)
 await expect(response).toBeOK()
 const items=(await response.json()).items as Article[]
 if(profile==='multi')expect(items.length).toBeGreaterThanOrEqual(3)
 else expect(items).toHaveLength(Number(profile))
 await page.setViewportSize({width,height:900})
 await page.emulateMedia({reducedMotion:'reduce'})
 await page.addInitScript(value=>localStorage.setItem('creata:theme',value),theme)
 const html=await page.goto(`/${locale}`)
 expect(html?.status()).toBe(200)
 await expect(page.locator('html')).toHaveAttribute('lang',locale)
 await expect(page.locator('html')).toHaveAttribute('data-theme',theme)
 const lead=page.getByTestId('home-lead'),picker=page.getByTestId('home-spotlight-picker'),rail=page.getByTestId('home-story-rail')
 const heading=lead.getByRole('heading',{level:1})
 const ssr=await html!.text()
 expect(await page.evaluate(source=>new DOMParser().parseFromString(source,'text/html').querySelector('#home-spotlight-title')?.textContent,ssr)).toBe(items[0]?.title[locale]||copy[locale].tagline)
 if(items.length===0){
  await expect(heading).toHaveText(copy[locale].tagline)
  await expect(page.getByText(copy[locale].emptyTitle,{exact:true})).toBeVisible()
  await expect(rail).toHaveCount(0)
  await expect(picker).toHaveCount(0)
 }else{
  await expect(heading).toHaveText(items[0].title[locale])
  await expect(heading.getByRole('link')).toHaveAttribute('href',`/${locale}/articles/${items[0].slug}`)
  await expect(rail.locator('article')).toHaveCount(items.length)
  const viewport=rail.locator('..')
  await expect.poll(async()=>Number(await viewport.getAttribute('data-snap-count'))).toBeGreaterThan(0)
  if(items.length===1){
   await expect(picker).toHaveCount(0)
   const railId=await viewport.getAttribute('id')
   await expect(page.locator(`button[aria-controls="${railId}"]`)).toHaveCount(0)
  }else{
   const choices=picker.getByRole('button')
   await expect(choices).toHaveCount(Math.min(5,items.length))
   await choices.nth(1).focus()
   await page.keyboard.press('Enter')
   await expect(choices.nth(1)).toHaveAttribute('aria-pressed','true')
   await expect(heading).toHaveText(items[1].title[locale])
   await expect(heading.getByRole('link')).toHaveAttribute('href',`/${locale}/articles/${items[1].slug}`)
   expect(await page.getByTestId('home-spotlight-transition').evaluate(element=>element.getAnimations().length)).toBe(0)
  }
 }
 await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
 expect(errors).toEqual([])
})

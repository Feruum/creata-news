import { expect, test, type Page } from '@playwright/test'
import type { Opportunity, User } from '@creata/contracts'
import { createPipelineDemo, DEMO_PIPELINE_KEY, type DemoSeed } from '@creata/demo-pipeline'
import demoSeed from '../src/demo/content.json'

const demoOrigin = process.env.CREATA_DEMO_TEST_URL
const fixtureOrigin = process.env.CREATA_WEB_TEST_URL
test.use({baseURL:demoOrigin||fixtureOrigin,reducedMotion:'reduce'})

const opportunityId = 'o-creative-start'
const cardSelector = `[data-opportunity-id="${opportunityId}"]`
const removeLabel = 'Remove from saved'
const readerStorageKey = 'creata:demo:v1'

async function saveOpportunity(page:Page) {
  // Fixed only for the bundled demo deadline, not the browser's timers.
  await page.clock.setFixedTime(new Date('2026-11-25T12:00:00Z'))
  await page.goto(`/en/opportunities/${opportunityId}`)
  const card=page.locator(cardSelector)
  await card.getByRole('button',{name:'Save',exact:true}).click()
  await expect(card.getByRole('button',{name:removeLabel,exact:true})).toHaveAttribute('aria-pressed','true')
}

function articleCard(page:Page,slug:string,locale='en') {
  return page.getByRole('article').filter({has:page.locator(`h2 a[href="/${locale}/articles/${slug}"]`)})
}

async function saveArticle(page:Page,slug:string) {
  await page.goto(`/en/articles/${slug}`)
  const actions=page.locator('.article-sidebar')
  await actions.getByRole('button',{name:'Save',exact:true}).click()
  await expect(actions.getByRole('button',{name:removeLabel,exact:true})).toHaveAttribute('aria-pressed','true')
}

async function failNextSavedWrite(page:Page) {
  await page.evaluate(key=>{
    const original=Storage.prototype.setItem
    Storage.prototype.setItem=function(name,value){
      if(name===key){Storage.prototype.setItem=original;throw new DOMException('Fixture write failure','QuotaExceededError')}
      original.call(this,name,value)
    }
  },readerStorageKey)
}

async function expectPublications(page:Page) {
  await page.goto('/en/gazeta')
  await expect(page.locator('.gazeta-edition')).toHaveCount(1)
  await expect(page.locator('.gazeta-edition h2 a')).toHaveAttribute('href','/en/gazeta/01')
  await page.goto('/en/gazeta/01')
  await expect(page.locator('.sheet')).toHaveCount(36,{timeout:20000})
  await page.goto('/en/about')
  await expect(page.getByRole('heading',{level:1,name:'A world of ideas. A place to act.'})).toBeVisible()
  await page.goto('/en/ecosystem')
  await expect(page.locator('#ecosystem-title')).toContainText('to a project of your own.')
}

test.describe('browser-local reader regressions',()=>{
  test.skip(!demoOrigin,'Requires explicit isolated demo URL')

  test('creating and submitting a launch does not erase the existing public issue or pages',async({page})=>{
    test.setTimeout(120000)
    await expectPublications(page)
    await page.goto('/en/profile')
    const region=page.getByRole('region',{name:'My launch submissions'}),form=region.locator('form')
    await page.getByRole('button',{name:'Launch a startup',exact:true}).click()
    await form.getByLabel('Product name').fill('Publication regression founder')
    await form.getByLabel('Product URL').fill('https://example.org/fixture-launch')
    await form.getByLabel('Launch date').fill('2026-11-30')
    await form.getByLabel('Product tagline').fill('A useful local demo product')
    await form.getByLabel('Product description').fill('Publication regression demo')
    await form.getByLabel('Team',{exact:true}).fill('Two founders')
    await form.getByRole('button',{name:'Save draft',exact:true}).click()
    const draft=region.getByRole('article').filter({hasText:'Publication regression founder'})
    await expect(draft.locator('[data-status]')).toHaveText('Draft')
    await expectPublications(page)
    await page.goto('/en/profile')
    await expect(draft.locator('[data-status]')).toHaveText('Draft')
    await draft.getByRole('button',{name:'Edit',exact:true}).click()
    await form.getByLabel('Product name').fill('Publication regression founder updated')
    await form.getByRole('button',{name:'Send for review',exact:true}).click()
    await expect(region.getByRole('article')).toHaveCount(1)
    await expect(region.getByRole('article')).toContainText('Publication regression founder updated')
    await expect(region.locator('[data-status]')).toHaveText('In review')
    await expectPublications(page)
    await page.goto('/en/profile')
    await expect(region.locator('[data-status]')).toHaveText('In review')
  })

  test('deleting the last saved opportunity renders the empty collection without a reload',async({page})=>{
    await saveOpportunity(page)
    await page.goto('/en/saved')
    const card=page.locator(cardSelector)
    await expect(card).toBeVisible()
    await card.getByRole('button',{name:removeLabel,exact:true}).click()
    await expect(card).toHaveCount(0)
    await expect(page.getByRole('heading',{name:'Build your own collection'})).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading',{name:'Build your own collection'})).toBeVisible()
  })

  test('removing a saved article preserves all unrelated saves and ordinary article cards',async({page})=>{
    await saveArticle(page,'w-ucode')
    await saveArticle(page,'w-kenya-ai')
    await saveOpportunity(page)
    await page.goto('/en/latest')
    const ordinary=articleCard(page,'w-ucode')
    await expect(ordinary.first()).toBeVisible()
    await expect(ordinary.getByRole('button',{name:removeLabel,exact:true})).toHaveCount(0)

    await page.goto('/en/saved')
    const first=articleCard(page,'w-ucode'),other=articleCard(page,'w-kenya-ai'),opportunity=page.locator(cardSelector)
    await expect(other).toBeVisible()
    await expect(opportunity).toBeVisible()
    await first.getByRole('button',{name:removeLabel,exact:true}).click({timeout:5000})
    await expect(first).toHaveCount(0)
    await expect(other).toBeVisible()
    await expect(opportunity).toBeVisible()
    await page.reload()
    await expect(other).toBeVisible()
    await expect(opportunity).toBeVisible()
    await expect(first).toHaveCount(0)
  })

  test('saved article removal is retryable and fits narrow cards in all three locales',async({page})=>{
    const slug='w-kenya-ai'
    await saveArticle(page,slug)
    const locales=[
      {locale:'ru',name:'Убрать из сохранённого',short:'Убрать',error:'Не удалось выполнить действие. Попробуйте ещё раз.'},
      {locale:'kk',name:'Сақталғандардан өшіру',short:'Өшіру',error:'Әрекет орындалмады. Қайталап көріңіз.'},
      {locale:'en',name:removeLabel,short:'Remove',error:'The action could not be completed. Please try again.'},
    ]
    for(const width of [320,390])for(const {locale,name,short,error} of locales){
      await page.setViewportSize({width,height:844})
      await page.goto(`/${locale}/saved`)
      const card=articleCard(page,slug,locale),remove=card.getByRole('button',{name,exact:true})
      await expect(remove).toBeEnabled({timeout:5000})
      await expect(remove).toHaveText(short)
      await expect(remove).toHaveAttribute('aria-pressed','true')
      await page.evaluate(()=>document.fonts.ready)
      const fits=()=>card.evaluate(node=>{
        const outer=node.getBoundingClientRect(),button=node.querySelector('button')!
        const bounds=button.getBoundingClientRect()
        return bounds.width>=44&&bounds.height>=44&&document.documentElement.scrollWidth<=innerWidth&&
          Array.from(node.querySelectorAll('button,[role="alert"]')).every(child=>{
            const rect=child.getBoundingClientRect()
            return rect.left>=outer.left-1&&rect.right<=outer.right+1&&rect.top>=outer.top-1&&rect.bottom<=outer.bottom+1&&child.scrollWidth<=child.clientWidth+1
          })
      })
      expect(await fits(),`${locale} ${width}px control fits`).toBe(true)
      await failNextSavedWrite(page)
      await remove.click()
      await expect(card.getByRole('alert')).toHaveText(error)
      await expect(remove).toBeEnabled()
      await expect(remove).toHaveAttribute('aria-pressed','true')
      expect(await fits(),`${locale} ${width}px rejected state fits`).toBe(true)
    }
    const last=articleCard(page,slug)
    const remove=last.getByRole('button',{name:removeLabel,exact:true})
    await remove.focus()
    await remove.press('Enter')
    await expect(last).toHaveCount(0)
    await expect(page.getByRole('heading',{name:'Build your own collection'})).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading',{name:'Build your own collection'})).toBeVisible()
  })

  test('a rejected removal preserves the card, reports failure and allows a successful retry',async({page})=>{
    await saveOpportunity(page)
    await page.goto('/en/saved')
    const card=page.locator(cardSelector),remove=card.getByRole('button',{name:removeLabel,exact:true})
    await expect(remove).toBeEnabled()
    // Exercise the actual demo mutation through a failing browser storage write.
    await page.evaluate(key=>{
      const original=Storage.prototype.setItem
      Storage.prototype.setItem=function(name,value){
        if(name===key){Storage.prototype.setItem=original;throw new DOMException('Fixture write failure','QuotaExceededError')}
        original.call(this,name,value)
      }
    },readerStorageKey)
    await remove.click()
    await expect(card.getByRole('alert')).toContainText('The action could not be completed.')
    await expect(remove).toHaveAttribute('aria-pressed','true')
    await expect(card).toBeVisible()
    await remove.click()
    await expect(card).toHaveCount(0)
    await expect(page.getByRole('heading',{name:'Build your own collection'})).toBeVisible()
  })

  test('expired saved opportunities remain removable without reopening the application',async({page})=>{
    await saveOpportunity(page)
    await page.clock.setFixedTime(new Date('2026-12-10T12:00:00Z'))
    await page.goto('/en/saved')
    const card=page.locator(cardSelector)
    await expect(card.getByText('Applications closed',{exact:true})).toBeVisible()
    await expect(card.getByRole('button',{name:'Apply',exact:true})).toHaveCount(0)
    await card.getByRole('button',{name:removeLabel,exact:true}).click({timeout:5000})
    await expect(card).toHaveCount(0)
    await expect(page.getByRole('heading',{name:'Build your own collection'})).toBeVisible()
  })

  test('a saved record withdrawn from the catalog can be removed by its reader',async({page})=>{
    await saveOpportunity(page)
    // Simulate staff deletion with the actual shared pipeline, retaining the
    // reader's existing save in this isolated browser context.
    const storage=new Map<string,string>()
    const staff=createPipelineDemo(demoSeed as unknown as DemoSeed,storage)
    await staff.request(`/admin/opportunities/${opportunityId}`,{method:'DELETE'})
    await page.evaluate(({key,value})=>localStorage.setItem(key,value),{key:DEMO_PIPELINE_KEY,value:storage.get(DEMO_PIPELINE_KEY)!})
    await page.goto('/en/saved')
    const unavailable=page.getByTestId('unavailable-saved-opportunity')
    await expect(unavailable).toContainText('This opportunity is no longer available')
    await unavailable.getByRole('button',{name:removeLabel,exact:true}).click()
    await expect(unavailable).toHaveCount(0)
    await expect(page.getByRole('heading',{name:'Build your own collection'})).toBeVisible()
    await page.reload()
    await expect(unavailable).toHaveCount(0)
    await expect(page.getByRole('heading',{name:'Build your own collection'})).toBeVisible()
  })
})

test('catalog controls wait for the current account saved state before sending a mutation',async({page,request})=>{
  test.skip(!fixtureOrigin||!!demoOrigin,'Requires an explicitly configured, isolated non-demo fixture')
  const list=await request.get('/api/creata/v1/public/opportunities?locale=en')
  await expect(list).toBeOK()
  const item=((await list.json()).items as Opportunity[]).find(o=>Date.parse(o.deadline)>Date.now()&&o.status==='approved')
  test.skip(!item,'Requires an active isolated opportunity fixture')
  const user:User={id:'saved-regression-reader',name:'Saved fixture reader',locale:'en',stage:'building',topics:[],interestsOnboarded:true,frequency:'daily',paused:false,roles:['reader'],verticals:[],telegramLinked:false}
  let release!:()=>void,started!:()=>void
  const gate=new Promise<void>(resolve=>release=resolve),getStarted=new Promise<void>(resolve=>started=resolve)
  const mutations:string[]=[]
  let saved=true
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url()),method=route.request().method()
    // Never call an external destination or forward a mutation to the fixture.
    if(url.origin!==new URL(fixtureOrigin!).origin)return route.abort()
    if(url.pathname==='/api/creata/v1/auth/me')return route.fulfill({json:{user,csrfToken:'test-only',providers:{google:false,telegram:false}}})
    if(url.pathname==='/api/creata/v1/account/saved'&&method==='GET'){
      started();await gate
      return route.fulfill({json:{articles:[],opportunities:saved?[item]:[],unavailableOpportunities:[]}})
    }
    if(url.pathname===`/api/creata/v1/account/saved/opportunity/${item!.id}`){mutations.push(method);saved=method!=='DELETE';return route.fulfill({json:{ok:true}})}
    if(!['GET','HEAD','OPTIONS'].includes(method))return route.abort()
    return route.continue()
  })
  try{
    await page.goto(`/en/opportunities/${item!.id}`)
    await getStarted
    const card=page.locator(`[data-opportunity-id="${item!.id}"]`)
    const action=card.getByRole('button',{name:/^(Save|Remove from saved)$/})
    await expect(action).toBeDisabled({timeout:3000})
    expect(mutations).toEqual([])
    release()
    await expect(card.getByRole('button',{name:removeLabel,exact:true})).toBeEnabled()
    await card.getByRole('button',{name:removeLabel,exact:true}).click()
    await expect(card.getByRole('button',{name:'Save',exact:true})).toHaveAttribute('aria-pressed','false')
    expect(mutations).toEqual(['DELETE'])
  }finally{release()}
})

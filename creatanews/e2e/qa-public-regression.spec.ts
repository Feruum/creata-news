import {expect,test} from '@playwright/test'

const siteURL=process.env.CREATA_HOME_TEST_URL||process.env.CREATA_DEMO_TEST_URL||process.env.CREATA_WEB_TEST_URL||process.env.CREATA_FULL_DEMO_TEST_URL
const fullDemoURL=process.env.CREATA_FULL_DEMO_TEST_URL
const locales=[
 {locale:'ru',menu:'Открыть меню',topics:['Наука и образование','Креативные индустрии','Общество и импакт'],geography:'География новостей',title:'Мир в историях',action:'Выбрать регион'},
 {locale:'kk',menu:'Мәзірді ашу',topics:['Ғылым және білім','Креативті индустриялар','Қоғам және ықпал'],geography:'Жаңалықтар географиясы',title:'Әлем оқиғалары',action:'Аймақты таңдау'},
 {locale:'en',menu:'Open menu',topics:['Science & education','Creative industries','Society & impact'],geography:'News geography',title:'A world of stories',action:'Explore regions'},
] as const

test.describe('public responsive regressions',()=>{
 test.use({baseURL:siteURL,reducedMotion:'reduce',hasTouch:true,isMobile:true})
 test.skip(!siteURL,'Requires an explicit local public site')

 for(const {locale,menu:menuLabel,topics,geography,title,action} of locales){
  test(`${locale}: long menu labels wrap without clipping or duplicate words`,async({page},testInfo)=>{
   await page.setViewportSize({width:320,height:900})
   await page.goto('/'+locale)
   await page.evaluate(()=>document.fonts.ready)
   const opener=page.getByRole('button',{name:menuLabel,exact:true}),menu=page.locator('#creata-menu')
   await opener.focus()
   await opener.press('Enter')
   await expect(menu).toBeVisible()
   await expect(opener).toHaveAttribute('aria-expanded','true')
   await expect(menu.locator('input[name="q"]')).toBeFocused()
   for(const width of [320,360,390]){
    await page.setViewportSize({width,height:900})
    await page.screenshot({path:testInfo.outputPath(`menu-${width}.png`)})
    for(const name of topics){
     const link=menu.getByRole('link',{name,exact:true})
     await expect(link).toHaveCount(1)
     expect.soft(await link.innerText(),`${locale} ${width}px: only one visible ${name} label`).toBe(name)
     const geometry=await link.evaluate(el=>{
      const box=el.getBoundingClientRect(),walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),rects:DOMRect[]=[]
      while(walker.nextNode()){
       const node=walker.currentNode
       if(!node.textContent?.trim()||!node.parentElement?.checkVisibility())continue
       const range=document.createRange();range.selectNodeContents(node)
       rects.push(...[...range.getClientRects()].filter(rect=>rect.width>0&&rect.height>0))
      }
      return {width:box.width,height:box.height,clipped:rects.some(rect=>rect.left<box.left-1||rect.right>box.right+1||rect.top<box.top-1||rect.bottom>box.bottom+1)}
     })
     expect.soft(geometry.clipped,`${locale} ${width}px: ${name} fits its target`).toBe(false)
     expect.soft(geometry.width).toBeGreaterThanOrEqual(43.9)
     expect.soft(geometry.height).toBeGreaterThanOrEqual(43.9)
    }
    expect.soft(await menu.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
    expect.soft(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1)
   }
   await page.keyboard.press('Escape')
   await expect(menu).toBeHidden()
   await expect(opener).toHaveAttribute('aria-expanded','false')
   await expect(opener).toBeFocused()
   await opener.tap()
   const science=menu.getByRole('link',{name:topics[0],exact:true})
   await expect(science).toHaveAttribute('href',`/${locale}/latest?section=education`)
   await science.tap()
   await expect(page).toHaveURL(`/${locale}/latest?section=education`)
   await expect(menu).toBeHidden()
  })

  test(`${locale}: geography card uses readable text and an accessible compact action`,async({page},testInfo)=>{
   await page.goto('/'+locale)
   await page.evaluate(()=>document.fonts.ready)
   const entry=page.getByTestId('regions-explorer-entry')
   await expect(entry).toBeVisible()
   await expect(entry).toHaveAttribute('href',`/${locale}/regions`)
   for(const width of [320,360,390,768,1440]){
    await page.setViewportSize({width,height:900})
    await entry.scrollIntoViewIfNeeded()
    await entry.screenshot({path:testInfo.outputPath(`geography-${width}.png`)})
    await expect(entry).toHaveAccessibleName(`${geography} ${title} ${action}`)
    const small=await entry.evaluate(el=>[...el.querySelectorAll('*')].filter(node=>node instanceof HTMLElement&&node.checkVisibility()&&[...node.childNodes].some(child=>child.nodeType===Node.TEXT_NODE&&child.textContent?.trim())&&parseFloat(getComputedStyle(node).fontSize)<12).map(node=>node.textContent))
    expect.soft(small,`${locale} ${width}px: every displayed geography label is at least 12px`).toEqual([])
    expect.soft(await entry.getByText(action,{exact:true}).isVisible(),`${locale} ${width}px: action label is only visual on larger layouts`).toBe(width>480)
    expect.soft(await entry.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1)
    const size=await entry.boundingBox()
    expect.soft(size!.width).toBeGreaterThanOrEqual(43.9)
    expect.soft(size!.height).toBeGreaterThanOrEqual(43.9)
   }
   await page.setViewportSize({width:320,height:900})
   await entry.focus()
   await page.keyboard.press('Enter')
   await expect(page).toHaveURL(`/${locale}/regions`)
   await expect(page.getByRole('heading',{level:1,name:title,exact:true})).toBeVisible()
  })
 }

 test('the original newspaper archive card has one issue number and working reader links',async({page})=>{
  await page.goto('/ru/gazeta')
  const edition=page.locator('.gazeta-edition').filter({has:page.locator('h2 a[href="/ru/gazeta/01"]')})
  await expect(edition).toBeVisible()
  await expect.soft(edition.getByRole('heading',{level:2})).toHaveText('Creata News №01')
  const cover=edition.getByRole('link',{name:'Читать выпуск №01',exact:true})
  await expect(cover.locator('img')).toBeVisible()
  await expect(cover.locator('img')).not.toHaveAttribute('src','')
  await cover.tap()
  await expect(page).toHaveURL('/ru/gazeta/01')
  await expect(page.locator('.newspaper-issue')).toBeVisible()
 })

 test('desktop search shortcut hints are readable and the keyboard can open and close search',async({page})=>{
  await page.setViewportSize({width:1440,height:900})
  await page.goto('/ru')
  const trigger=page.getByRole('button',{name:'Быстрый поиск',exact:true})
  const hint=trigger.getByText('Ctrl K',{exact:true})
  await expect(hint).toBeVisible()
  expect.soft(await hint.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(12)
  await trigger.focus()
  await page.keyboard.press('Control+k')
  const search=page.getByRole('dialog',{name:'Быстрый поиск',exact:true})
  await expect(search).toBeVisible()
  const escape=search.getByText('Esc',{exact:true})
  await expect(escape).toBeVisible()
  expect.soft(await escape.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(12)
  await page.keyboard.press('Escape')
  await expect(search).toBeHidden()
  await expect(trigger).toBeFocused()
 })
})

test.describe('coverless published newspaper',()=>{
 test.use({baseURL:fullDemoURL,reducedMotion:'reduce'})
 test.skip(!fullDemoURL,'Requires the explicit isolated full pipeline demo')

 test('a new issue retains its custom title and opens from a branded fallback instead of an empty image',async({page,context},testInfo)=>{
  test.setTimeout(90000)
  const slug=`qa-coverless-${Date.now()}`,title='QA field notes'
  await page.goto('/editorial/newspapers')
  await page.getByRole('button',{name:'Создать выпуск',exact:true}).click()
  const dialog=page.getByRole('dialog')
  await dialog.getByLabel('Номер выпуска').fill('42')
  await dialog.getByLabel('Адрес выпуска').fill(slug)
  await dialog.getByLabel('Название выпуска').fill(title)
  await dialog.getByLabel('Месяц выпуска').fill('2026-11')
  await dialog.getByRole('button',{name:'Создать выпуск',exact:true}).click()
  await expect(page).toHaveURL(/\/editorial\/newspapers\/[a-z0-9-]+$/)
  const article=page.locator('.newspaper-picker-item').first()
  await expect(article).toBeVisible()
  await article.getByRole('button',{name:'Добавить в выпуск',exact:true}).click()
  await page.getByRole('button',{name:'Сохранить',exact:true}).click()
  await expect(page.getByRole('button',{name:'Сохранить',exact:true})).toBeDisabled()
  await page.getByRole('button',{name:'Опубликовать',exact:true}).click()
  await page.getByRole('dialog').getByRole('button',{name:'Опубликовать',exact:true}).click()
  await expect(page.locator('.page-head .badge')).toHaveText('Опубликовано')

  const reader=await context.newPage(),errors:string[]=[]
  reader.on('console',message=>{
   if(['warning','error'].includes(message.type())&&/empty string.*attribute|missing required.*src/i.test(message.text()))errors.push(message.text())
  })
  reader.on('pageerror',err=>errors.push(err.message))
  await reader.goto('/ru/gazeta')
  const card=reader.locator('.gazeta-edition').filter({has:reader.locator(`h2 a[href="/ru/gazeta/${slug}"]`)})
  await expect(card.getByRole('heading',{level:2})).toHaveText(`${title} №42`)
  await expect(card.locator('.gazeta-edition-meta')).toContainText('1 полос')
  const cover=card.getByRole('link',{name:'Читать выпуск №42',exact:true})
  await expect(cover).toBeVisible()
  await reader.setViewportSize({width:390,height:900})
  await card.screenshot({path:testInfo.outputPath('coverless-archive-390.png')})
  expect.soft(await cover.locator('img:not([src]),img[src=""]').count(),'no empty image source').toBe(0)
  expect.soft(await cover.locator('.creata-wordmark').isVisible(),'brand fallback is displayed').toBe(true)
  expect.soft(errors).toEqual([])
  await cover.click()
  await expect(reader).toHaveURL(`/ru/gazeta/${slug}`)
  await expect(reader.locator('.managed-newspaper-sheet')).toHaveCount(1)
  await expect(reader.locator('.gazeta-reader-toolbar')).toContainText('1 полос')
  for(const [path,testId] of [['/ru','classic-home-newspaper-promo'],['/ru/v2','home-newspaper-promo']]){
   await reader.goto(path)
   const promo=reader.getByTestId(testId)
   await expect(promo.getByRole('link',{name:'Читать выпуск',exact:true})).toHaveAttribute('href',`/ru/gazeta/${slug}`)
   const artwork=promo.locator(`a[aria-hidden="true"][href="/ru/gazeta/${slug}"]`)
   await expect(artwork).toBeVisible()
   expect.soft(await artwork.locator('img:not([src]),img[src=""]').count(),`${path}: no empty promotional image source`).toBe(0)
   expect.soft(await artwork.locator('.creata-wordmark').isVisible(),`${path}: brand fallback is displayed`).toBe(true)
   await promo.scrollIntoViewIfNeeded()
   await promo.screenshot({path:testInfo.outputPath(`${testId}-coverless-390.png`)})
  }
  expect(errors).toEqual([])
 })
})

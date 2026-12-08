import { expect, test, type Page } from '@playwright/test'

test.skip(process.env.CREATA_QUICK_WORKFLOW_DEMO !== '1', 'Uses isolated browser-local editorial demo')

test.beforeEach(async({page})=>{
  await page.route(/^https?:\/\//,route=>['localhost','127.0.0.1'].includes(new URL(route.request().url()).hostname)?route.continue():route.abort())
})

const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/alsAAAAASUVORK5CYII=','base64')
const fixture={name:'park-photo.png',mimeType:'image/png',buffer:bytes}

async function createDraft(page:Page) {
  await page.locator('.page-actions').first().getByRole('button',{name:'Новый материал',exact:true}).click()
  const dialog=page.getByRole('dialog')
  await dialog.getByLabel('Заголовок',{exact:true}).fill('Материал с фотографией')
  await dialog.getByLabel('Текст статьи',{exact:true}).fill('Первый абзац.\n\nВторой абзац.')
  await dialog.getByLabel('Рубрика',{exact:true}).selectOption({index:1})
  await dialog.getByRole('button',{name:'Новый материал',exact:true}).click()
  const canvas=page.getByTestId('visual-article-canvas')
  await expect(canvas).toBeVisible()
  return canvas
}

test('upload and insert a photo between paragraphs from the editor, then save and remove it',async({page})=>{
  await page.goto('/today')
  const canvas=await createDraft(page)
  const body=canvas.getByLabel('Текст статьи',{exact:true})
  await body.focus();await body.press('Control+End');await body.press('Home')
  await canvas.getByRole('button',{name:'Вставить фото в текст',exact:true}).click()
  const modal=page.getByRole('dialog',{name:'Вставить фото в текст'})
  await modal.getByRole('button',{name:'Загрузить фото',exact:true}).click()
  await modal.locator('input[type=file]').setInputFiles(fixture)
  await modal.getByLabel('Подпись',{exact:true}).fill('Городской парк')
  await modal.getByLabel('Автор изображения',{exact:true}).fill('Тестовый фотограф')
  await modal.getByLabel('Права на использование',{exact:true}).fill('Разрешение автора')
  await modal.getByRole('button',{name:'Загрузить фото',exact:true}).click()
  const option=modal.locator('.visual-media-option').filter({hasText:'Городской парк'})
  const choose=option.getByRole('button',{name:'Вставить фото · Городской парк',exact:true})
  await expect(choose).toBeDisabled()
  await option.getByRole('button',{name:'Подтвердить проверку прав',exact:true}).click()
  await expect(choose).toBeEnabled();await choose.click()
  await expect(modal).toBeHidden()
  const figure=canvas.locator('.visual-body-photo')
  await expect(figure.getByRole('img',{name:'Городской парк'})).toBeVisible()
  await expect(figure).toContainText('Тестовый фотограф')
  await expect(figure).toContainText('Разрешение автора')
  await expect(body).toHaveValue('Первый абзац.')
  const second=canvas.getByLabel('Текст статьи · 2',{exact:true})
  await expect(second).toHaveValue('Второй абзац.')
  await expect(second).toBeFocused()
  const preview=page.locator('#article-live-preview .article-live-prose')
  await expect(preview.locator('p').first()).toHaveText('Первый абзац.')
  await expect(preview.locator('p').last()).toHaveText('Второй абзац.')
  await expect(preview.locator('p + figure + p')).toHaveCount(1)
  await expect(preview.getByRole('img',{name:'Городской парк'})).toBeVisible()
  await expect(page.getByTestId('article-autosave-status')).toHaveAttribute('data-state','saved',{timeout:15000})
  await page.reload()
  await expect(figure.getByRole('img',{name:'Городской парк'})).toBeVisible()
  await expect(second).toHaveValue('Второй абзац.')
  await page.setViewportSize({width:390,height:844})
  expect(await canvas.evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(1)
  await figure.getByRole('button',{name:'Удалить фото · Городской парк',exact:true}).click()
  await expect(figure).toHaveCount(0)
  await expect(body).toHaveValue('Первый абзац.\n\nВторой абзац.')
})

test('an author sees the simple controls and can only insert photos with reviewed rights',async({page})=>{
  await page.goto('/today')
  await page.evaluate(async raw=>{
    const modulePath='/src/creata/demo.ts'
    const {getDemoPipeline}=await import(modulePath)
    const demo=await getDemoPipeline()
    for(const caption of ['Проверенная фотография','Непроверенная фотография']){
      const form=new FormData()
      form.set('file',new File([Uint8Array.from(raw)],'photo.png',{type:'image/png'}))
      form.set('caption',caption);form.set('credit','Фотограф');form.set('rights','Разрешение автора')
      const asset=await demo.request('/admin/media',{method:'POST',body:form})
      if(caption==='Проверенная фотография')await demo.request(`/admin/media/${asset.id}`,{method:'PATCH',body:JSON.stringify({expectedRevision:asset.revision,confirmRights:true})})
    }
    await demo.request('/auth/dev-login',{method:'POST',body:JSON.stringify({role:'author'})})
  },Array.from(bytes))
  await page.reload()
  const canvas=await createDraft(page)
  await expect(canvas.getByRole('button',{name:'Исходный текст',exact:true})).toHaveCount(0)
  await expect(canvas.getByRole('button',{name:'HTML-код',exact:true})).toBeHidden()
  await canvas.getByRole('button',{name:'Вставить фото в текст',exact:true}).click()
  const modal=page.getByRole('dialog',{name:'Вставить фото в текст'})
  await expect(modal.getByRole('button',{name:'Подтвердить проверку прав',exact:true})).toHaveCount(0)
  await expect(modal.getByRole('button',{name:'Вставить фото · Непроверенная фотография',exact:true})).toBeDisabled()
  await modal.getByRole('button',{name:'Вставить фото · Проверенная фотография',exact:true}).click()
  await expect(canvas.locator('.visual-body-photo').getByRole('img',{name:'Проверенная фотография'})).toBeVisible()
  await canvas.locator('.visual-body-more summary').click()
  await expect(canvas.getByRole('button',{name:'HTML-код',exact:true})).toBeVisible()
})

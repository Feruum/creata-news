import { expect, test } from '@playwright/test'
import { deflateRawSync } from 'node:zlib'

test.skip(process.env.CREATA_QUICK_WORKFLOW_DEMO !== '1', 'Browser-local demo only')

function checksum(bytes: Buffer) {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit=0;bit<8;bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}
// Real deflated ZIP directory and file with WordprocessingML paragraphs.
function docxFixture() {
  const filename=Buffer.from('word/document.xml')
  const xml=Buffer.from('<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Документ Word</w:t></w:r></w:p><w:p><w:r><w:t>Импортированный абзац.</w:t></w:r></w:p></w:body></w:document>')
  const compressed=deflateRawSync(xml), crc=checksum(xml)
  const local=Buffer.alloc(30+filename.length+compressed.length)
  local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(8,8);local.writeUInt32LE(crc,14);local.writeUInt32LE(compressed.length,18);local.writeUInt32LE(xml.length,22);local.writeUInt16LE(filename.length,26)
  filename.copy(local,30);compressed.copy(local,30+filename.length)
  const central=Buffer.alloc(46+filename.length)
  central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt16LE(8,10);central.writeUInt32LE(crc,16);central.writeUInt32LE(compressed.length,20);central.writeUInt32LE(xml.length,24);central.writeUInt16LE(filename.length,28);filename.copy(central,46)
  const end=Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(central.length,12);end.writeUInt32LE(local.length,16)
  return Buffer.concat([local,central,end])
}
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jY2sAAAAASUVORK5CYII=','base64')

test('compressed DOCX and multiple photos settle independently; rights and category are required, a selected cover is attached', async ({page})=>{
  await page.goto('/today')
  await page.getByTestId('today-intake-toggle').click()
  const bulk=page.getByTestId('bulk-intake')
  await bulk.locator('.bulk-defaults select').nth(1).selectOption('')
  await bulk.getByTestId('bulk-files').setInputFiles([
    {name:'document.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:docxFixture()},
    {name:'cover.png',mimeType:'image/png',buffer:png},
    {name:'library.png',mimeType:'image/png',buffer:png},
  ])
  const draft=bulk.getByTestId('bulk-item').filter({hasText:'document.docx'})
  const cover=bulk.locator('[data-testid=bulk-item][data-kind=photo]').filter({hasText:'cover.png'})
  const library=bulk.locator('[data-testid=bulk-item][data-kind=photo]').filter({hasText:'library.png'})
  await expect(bulk.getByTestId('bulk-item')).toHaveCount(3)
  await expect(draft.getByTestId('bulk-draft-title')).toHaveValue('Документ Word')
  await draft.getByTestId('bulk-cover').selectOption({label:'cover.png'})
  await cover.getByTestId('bulk-photo-credit').fill('Автор обложки')
  await cover.getByTestId('bulk-photo-rights').fill('Собственная съёмка')
  await bulk.getByTestId('bulk-submit').click()
  await expect(cover).toHaveAttribute('data-state','done')
  await expect(draft).toHaveAttribute('data-state','failed')
  await expect(library).toHaveAttribute('data-state','failed')
  await expect(draft.getByRole('alert')).toContainText('Выберите доступную вам рубрику')
  await expect(library.getByRole('alert')).toContainText('Укажите автора и права')
  await draft.getByLabel('Рубрика',{exact:true}).selectOption({index:1})
  await draft.getByTestId('bulk-retry').click()
  await expect(draft).toHaveAttribute('data-state','done')
  await expect(library).toHaveAttribute('data-state','failed')
  await library.getByTestId('bulk-photo-credit').fill('Автор фото для медиатеки')
  await library.getByTestId('bulk-photo-rights').fill('Разрешение автора')
  await library.getByTestId('bulk-retry').click()
  await expect(library).toHaveAttribute('data-state','done')
  const stored=await page.evaluate(()=>{
    const state=JSON.parse(localStorage.getItem('creata:pipeline-demo:v1')!)
    const articles=state.articles.filter((item:any)=>item.title.ru==='Документ Word')
    const media=state.media.filter((item:any)=>['Автор обложки','Автор фото для медиатеки'].includes(item.credit))
    return {articles,media}
  })
  expect(stored.articles).toHaveLength(1)
  expect(stored.articles[0]).toMatchObject({status:'new',body:{ru:'Документ Word\n\nИмпортированный абзац.'},media:{credit:'Автор обложки'}})
  expect(stored.media).toHaveLength(2)
  await draft.getByTestId('bulk-open-article').click()
  await expect(page).toHaveURL(/\/today\?article=/)
  await expect(page.getByTestId('today-article-workspace')).toBeVisible()
})

test('unsent queue survives Today article selection and prompts before leaving the route', async ({page})=>{
  await page.goto('/today')
  await page.getByTestId('today-intake-toggle').click()
  const bulk=page.getByTestId('bulk-intake')
  await bulk.locator('.bulk-defaults select').nth(1).selectOption({index:1})
  await bulk.getByTestId('bulk-text-tab').click()
  await bulk.getByTestId('bulk-text-input').fill('Материал для открытия\n\nТекст.')
  await bulk.getByTestId('bulk-add-text').click()
  await bulk.getByTestId('bulk-submit').click()
  await expect(bulk.getByTestId('bulk-open-article')).toHaveCount(1)
  await bulk.getByTestId('bulk-links-tab').click()
  await bulk.getByTestId('bulk-url-input').fill('https://example.org/unfinished-local')
  await bulk.getByTestId('bulk-add-links').click()
  const sameRoutePrompts: string[]=[]
  const cancelDialog = (dialog: import('@playwright/test').Dialog) => {sameRoutePrompts.push(dialog.message());void dialog.dismiss()}
  page.on('dialog',cancelDialog)
  await bulk.getByTestId('bulk-open-article').click()
  await expect(page).toHaveURL(/\/today\?article=/)
  expect(sameRoutePrompts).toHaveLength(0)
  await page.getByTestId('today-intake-toggle').click()
  await expect(bulk.getByTestId('bulk-item')).toHaveCount(2)
  await page.getByRole('dialog',{name:'Импорт материалов'}).getByRole('button',{name:'Закрыть',exact:true}).click()
  await page.getByRole('link',{name:'Материалы',exact:true}).click()
  await expect(page).toHaveURL(/\/today\?article=/)
  expect(sameRoutePrompts).toHaveLength(1)
  page.off('dialog',cancelDialog)
  page.once('dialog',dialog=>void dialog.accept())
  await page.getByRole('link',{name:'Материалы',exact:true}).click()
  await expect(page).toHaveURL(/\/articles$/)
})

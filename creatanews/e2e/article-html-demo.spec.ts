import { expect, test } from '@playwright/test'
import { encodeHtmlArticleBody } from '@creata/contracts'
import { createPipelineDemo, DEMO_PIPELINE_KEY, type DemoSeed } from '@creata/demo-pipeline'
import demoSeed from '../src/demo/content.json'

const demo = process.env.CREATA_HTML_DEMO_URL
test.use({ baseURL: demo, viewport: { width: 1280, height: 900 } })
test.skip(!demo, 'Requires isolated browser-local public demo')

test('custom HTML renders with its own responsive CSS in the reader and saved staff preview', async ({ page }) => {
  const state = createPipelineDemo(demoSeed as unknown as DemoSeed).getSnapshot()
  const base = Object.values(state.publications)[0]
  const source = `<!doctype html><html><head><style>
    .html-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
    .html-grid>div{padding:20px;background:#eeebff;border-radius:8px}
    .article-header{background:#ff3333}
    @media(max-width:480px){.html-grid{grid-template-columns:1fr}}
    </style></head><body><h2>Custom HTML layout</h2><div class="html-grid"><div>First card</div><div>Second card</div></div><p>End of article.</p></body></html>`
  const article = { ...base, id: 'demo-custom-html', slug: 'demo-custom-html',
    title: { ru:'HTML', kk:'HTML', en:'HTML article' },
    body: { ...base.body, en: encodeHtmlArticleBody(source) },
    lead: { ru:'', kk:'', en:'' }, summary: { ru:'', kk:'', en:'' },
    photos: [], media: { url:'', caption:'', credit:'', rights:'' }, sources: [],
  }
  state.articles.push(article)
  state.publications[article.id] = article
  await page.addInitScript(({ key, state }) => {
    if (window.top === window) localStorage.setItem(key, JSON.stringify(state))
  }, { key: DEMO_PIPELINE_KEY, state })
  await page.goto('/en/articles/demo-custom-html')
  const iframe = page.getByTestId('article-html-frame')
  const frame = iframe.contentFrame()
  await expect(page.getByRole('heading', { level:1, name:'HTML article', exact:true })).toBeVisible({ timeout:30000 })
  await expect(frame.getByRole('heading', { name:'Custom HTML layout' })).toBeVisible()
  await expect(frame.locator('.html-grid')).toHaveCSS('display','grid')
  await expect(frame.locator('.html-grid>div').first()).toHaveCSS('background-color','rgb(238, 235, 255)')
  await expect(page.locator('.article-header')).not.toHaveCSS('background-color','rgb(255, 51, 51)')
  await expect.poll(() => iframe.evaluate(node => {
    const element = node as HTMLIFrameElement
    return (element.contentDocument?.body.scrollHeight ?? 0) - element.clientHeight
  })).toBeLessThanOrEqual(2)
  await page.setViewportSize({ width:390, height:844 })
  await expect(frame.locator('.html-grid')).toHaveCSS('grid-template-columns', /^\d+(?:\.\d+)?px$/)
  await expect(frame.getByText('End of article.', { exact:true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
  await page.goto('/en/preview/demo-custom-html')
  await expect(frame.getByRole('heading', { name:'Custom HTML layout' })).toBeVisible({ timeout:30000 })
  await expect(frame.locator('.html-grid')).toHaveCSS('display','grid')
})

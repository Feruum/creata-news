import {expect,test,type APIRequestContext} from '@playwright/test'
import type {Article,Author,Category,List} from '@creata/contracts'

const siteURL=process.env.CREATA_WEB_TEST_URL||process.env.CREATA_DEMO_TEST_URL
test.use({baseURL:siteURL,reducedMotion:'reduce'})
test.skip(!siteURL,'Requires the explicit local public fixture')

async function items<T>(request:APIRequestContext,path:string){
  const response=await request.get('/api/creata/v1'+path)
  await expect(response).toBeOK()
  return (await response.json() as List<T>).items
}

test('the category topic filter opens the selected collection and can reset to all news',async({page,request})=>{
  const categories=await items<Category>(request,'/public/categories')
  const articles=await items<Article>(request,'/public/articles?locale=en&limit=100')
  const available=categories.filter(category=>articles.some(article=>article.categoryId===category.id))
  expect(available.length).toBeGreaterThanOrEqual(2)
  const [first,second]=available
  const secondArticle=articles.find(article=>article.categoryId===second.id)!
  await page.goto('/en/categories/'+encodeURIComponent(first.slug||first.id))
  const toolbar=page.locator('.listing-toolbar'),category=toolbar.locator('#category'),region=toolbar.locator('#region')
  await expect(category).toHaveValue(first.id)
  await category.selectOption(second.id)
  await toolbar.getByRole('button',{name:'Filters',exact:true}).click()
  await expect(page).toHaveURL(url=>url.pathname==='/en/categories/'+encodeURIComponent(second.slug||second.id))
  await expect(page.getByRole('heading',{level:1})).toHaveText(second.name.en)
  await expect(category).toHaveValue(second.id)
  await expect(page.locator('.article-card-horizontal h2 a[href="/en/articles/'+secondArticle.slug+'"]').first()).toBeVisible()
  if(secondArticle.region){
    await region.selectOption(secondArticle.region)
    await toolbar.getByRole('button',{name:'Filters',exact:true}).click()
    await expect(page).toHaveURL(url=>url.searchParams.get('region')===secondArticle.region)
    await expect(region).toHaveValue(secondArticle.region)
  }
  await category.selectOption('')
  await toolbar.getByRole('button',{name:'Filters',exact:true}).click()
  await expect(page).toHaveURL(url=>url.pathname==='/en/latest'&&(!secondArticle.region||url.searchParams.get('region')===secondArticle.region))
})

test('author filters keep the author, selected topic and region across submit, reload and reset',async({page,request})=>{
  const categories=await items<Category>(request,'/public/categories')
  const articles=await items<Article>(request,'/public/articles?locale=en&limit=100')
  const authors=await items<Author>(request,'/public/authors')
  const article=articles.find(item=>item.region&&authors.some(author=>author.id===item.authorId)&&categories.some(category=>category.id===item.categoryId)&&categories.some(category=>!articles.some(candidate=>candidate.authorId===item.authorId&&candidate.categoryId===category.id)))!
  expect(article).toBeTruthy()
  const author=authors.find(item=>item.id===article.authorId)!
  const topic=categories.find(item=>item.id===article.categoryId)!
  const scoped=(await items<Article>(request,'/public/articles?locale=en&limit=100&authorId='+encodeURIComponent(author.id))).filter(item=>item.authorId===author.id)
  const empty=categories.find(category=>!scoped.some(item=>item.categoryId===category.id))!
  expect(empty).toBeTruthy()
  await page.goto('/en/authors/'+encodeURIComponent(author.id))
  const toolbar=page.locator('.listing-toolbar'),category=toolbar.locator('#category'),region=toolbar.locator('#region')
  const cards=page.locator('.article-card-horizontal')
  await expect(page.getByRole('heading',{level:1})).toHaveText(author.name)
  await expect(cards.first()).toBeVisible()
  await category.selectOption(topic.id)
  await toolbar.getByRole('button',{name:'Filters',exact:true}).click()
  await expect(page).toHaveURL(url=>url.pathname==='/en/authors/'+encodeURIComponent(author.id)&&url.searchParams.get('category')===topic.id)
  await expect(category).toHaveValue(topic.id)
  await expect(page.getByRole('heading',{level:1})).toHaveText(author.name)
  await expect(cards.locator('h2 a[href="/en/articles/'+article.slug+'"]').first()).toBeVisible()
  const validSlugs=new Set(scoped.filter(item=>item.categoryId===topic.id).map(item=>'/en/articles/'+item.slug))
  const hrefs=await cards.locator('h2 a').evaluateAll(links=>links.map(link=>link.getAttribute('href')))
  expect(hrefs.every(href=>href!==null&&validSlugs.has(href))).toBe(true)
  await region.selectOption(article.region)
  await toolbar.getByRole('button',{name:'Filters',exact:true}).click()
  await expect(page).toHaveURL(url=>url.searchParams.get('region')===article.region)
  await expect(region).toHaveValue(article.region)
  // Preserve the nonempty region while selecting a topic without results.
  await category.selectOption(empty.id)
  await toolbar.getByRole('button',{name:'Filters',exact:true}).click()
  await expect(category).toHaveValue(empty.id)
  await expect(region).toHaveValue(article.region)
  await expect(cards).toHaveCount(0)
  await page.reload()
  await expect(category).toHaveValue(empty.id)
  await expect(region).toHaveValue(article.region)
  await expect(cards).toHaveCount(0)
  await category.selectOption('')
  await region.selectOption('')
  await toolbar.getByRole('button',{name:'Filters',exact:true}).click()
  await expect(category).toHaveValue('')
  await expect(cards.locator('h2 a[href="/en/articles/'+article.slug+'"]').first()).toBeVisible()
})

import {expect,test} from '@playwright/test'
import {createPipelineDemo,DEMO_PIPELINE_KEY,type DemoSeed} from '@creata/demo-pipeline'
import demoSeed from '../src/demo/content.json'
const demo=process.env.CREATA_DISCOVERY_DEMO_URL
test.use({baseURL:demo,viewport:{width:1440,height:1000},reducedMotion:'reduce'})
test.skip(!demo,'Requires isolated browser-local demo mode')
test.setTimeout(90000)

test('calendar changes date and shows only matching approved future opportunities',async({page})=>{
 const seed=createPipelineDemo(demoSeed as unknown as DemoSeed).getSnapshot()
 const day=(offset:number)=>new Date(Date.now()+offset*86400000).toISOString().slice(0,10)
 const first=day(3),last=day(6),past=day(-2)
 const [one,two,three,four,five]=seed.opportunities
 seed.opportunities=[
  {...one,deadline:first+'T12:00:00Z',deadlineTimezone:'UTC',status:'approved'},
  {...two,deadline:first+'T16:00:00Z',deadlineTimezone:'UTC',status:'approved'},
  {...three,deadline:last+'T12:00:00Z',deadlineTimezone:'UTC',status:'approved'},
  {...four,deadline:past+'T12:00:00Z',deadlineTimezone:'UTC',status:'approved'},
  {...five,deadline:last+'T18:00:00Z',deadlineTimezone:'UTC',status:'pending'},
 ]
 await page.addInitScript(({key,state})=>localStorage.setItem(key,JSON.stringify(state)),{key:DEMO_PIPELINE_KEY,state:seed})
 await page.goto('/en/opportunities')
 const calendar=page.getByTestId('deadline-navigator'),dates=calendar.getByTestId('deadline-choices').getByRole('button'),panel=calendar.getByTestId('deadline-panel')
 const cards=panel.locator('[data-opportunity-id]'),links=panel.locator('h3 a')
 await expect(calendar).toBeVisible({timeout:20000})
 await expect(dates).toHaveCount(3)
 await expect(panel).toHaveAttribute('data-date','all')
 await expect(cards).toHaveCount(4)
 await dates.nth(1).click()
 await expect(panel).toHaveAttribute('data-date',first)
 await expect(cards).toHaveCount(2)
 await expect(links.first()).toHaveAttribute('href',`/en/opportunities/${one.id}`)
 await dates.last().click()
 await expect(panel).toHaveAttribute('data-date',last)
 await expect(cards).toHaveCount(1)
 await expect(links.first()).toHaveAttribute('href',`/en/opportunities/${three.id}`)
 const shots=process.env.CREATA_DISCOVERY_SCREENSHOTS
 if(shots)await calendar.screenshot({path:`${shots}/deadlines-multiple-demo.png`})
 await dates.first().click()
 await expect(panel).toHaveAttribute('data-date','all')
 await expect(cards).toHaveCount(4)
})

for(const count of [0,1])test(`the regional explorer handles ${count} published stories`,async({page})=>{
 const seed=createPipelineDemo(demoSeed as unknown as DemoSeed).getSnapshot()
 const first=Object.values(seed.publications)[0]
 seed.publications=count?{[first.id]:first}:{}
 await page.addInitScript(({key,state})=>localStorage.setItem(key,JSON.stringify(state)),{key:DEMO_PIPELINE_KEY,state:seed})
 await page.goto('/en')
 await expect(page.getByTestId('home-lead').getByRole('heading',{level:1})).toHaveText(count?first.title.en:'The world is changing. Create with it.',{timeout:20000})
 await expect(page.getByTestId('news-globe')).toHaveCount(0)
 await page.goto('/en/regions')
 await expect(page.getByRole('heading',{level:1,name:'A world of stories'})).toBeVisible()
 if(count===0){
  await expect(page.getByTestId('news-globe')).toHaveCount(0)
  await expect(page.getByRole('status')).toContainText('New stories are taking shape')
 }else{
  await expect(page.getByTestId('news-globe-pin')).toHaveCount(1)
  await expect(page.getByTestId('region-archive').locator('[data-story-id]')).toHaveCount(1)
 }
})

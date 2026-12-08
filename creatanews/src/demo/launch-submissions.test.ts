import { expect, test } from 'bun:test'
import type { AboutContent, Launch, LaunchSubmission, List, NewspaperIssue, NewspaperPublication, SitePage } from '@creata/contracts'
import { createPipelineDemo, DEMO_PIPELINE_KEY, type DemoSeed } from '@creata/demo-pipeline'
import { createDemoRequest } from './browser'
import fullContent from './content.json'
import readerContent from './reader-data.json'

const endpoint = '/account/launch-submissions'
const queue = '/admin/launch-submissions'
const text = (en: string) => ({ en, ru: '', kk: '' })
const fields = {name: 'Demo founder launch', url: 'https://example.org/product', launchDate: '2026-11-30', tagline: text('A startup product'), description: text('Product details'), team: text('Two founders')}
const input = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) })
function setup() {
  const browser = new Map<string, string>()
  const storage = {getItem: (key: string) => browser.get(key) ?? null, setItem: (key: string, value: string) => { browser.set(key, value) }}
  const staff = createPipelineDemo(fullContent as unknown as DemoSeed, storage)
  return {staff, storage, reader: createDemoRequest(storage)}
}

async function expectSeedPublications(staff: ReturnType<typeof createPipelineDemo>) {
  for (const slug of ['about', 'ecosystem', 'newspaper-01']) {
    expect(await staff.request<SitePage>(`/public/pages/${slug}`)).toMatchObject({slug, publishedRevision: 1})
  }
  expect(await staff.request<NewspaperPublication>('/public/newspapers/01')).toMatchObject({id:'demo-original-01',pages:36,publishedRevision:1})
  expect((await staff.request<List<NewspaperPublication>>('/public/newspapers')).items).toHaveLength(1)
}

test('a first reader draft, subsequent edits and submission retain all public seed publications', async () => {
  const {staff, storage, reader} = setup()
  await expectSeedPublications(staff)
  expect(storage.getItem(DEMO_PIPELINE_KEY)).toBeNull()
  await reader('/auth/me')
  expect(storage.getItem(DEMO_PIPELINE_KEY)).toBeNull()
  const draft = await reader<LaunchSubmission>(endpoint, input('POST', fields))
  // Inspect the *first persisted reader write*, before a full staff engine can
  // project missing seed snapshots through its legacy migration.
  const persisted = JSON.parse(storage.getItem(DEMO_PIPELINE_KEY)!)
  expect(Object.keys(persisted.pagePublications).sort()).toEqual(['about','ecosystem','newspaper-01'])
  for(const slug of ['about','ecosystem','newspaper-01']){
    const metadata={id:`demo-page-${slug}`,slug,status:'published',revision:1,publishedRevision:1}
    expect(persisted.pagePublications[slug]).toMatchObject(metadata)
    expect(persisted.pages).toContainEqual(expect.objectContaining(metadata))
    expect(persisted.pageRevisions[slug]).toContainEqual(expect.objectContaining(metadata))
  }
  expect(Object.keys(persisted.newspaperPublications)).toEqual(['demo-original-01'])
  expect(persisted.newspaperPublications['demo-original-01']).toMatchObject({id:'demo-original-01',slug:'01',revision:1,publishedRevision:1,format:'original',pages:36})
  expect(persisted.newspapers).toContainEqual(expect.objectContaining({id:'demo-original-01',slug:'01',status:'published',revision:1,publishedRevision:1}))
  expect(persisted.launchSubmissions).toContainEqual(expect.objectContaining({id:draft.id,ownerId:'demo-reader',revision:1,status:'draft'}))
  await expectSeedPublications(staff)
  await staff.request('/admin/settings', input('PATCH', {digestHour: 12}))
  const updated = await reader<LaunchSubmission>(`${endpoint}/${draft.id}`, input('PATCH', {expectedRevision:draft.revision,name:'Updated demo founder launch'}))
  const submitted = await reader<LaunchSubmission>(`${endpoint}/${draft.id}/submit`, input('POST', {expectedRevision:updated.revision}))
  const restartedStaff = createPipelineDemo(fullContent as unknown as DemoSeed, storage)
  await expectSeedPublications(restartedStaff)
  expect((await createDemoRequest(storage)<List<LaunchSubmission>>(endpoint)).items).toEqual([submitted])
  expect((await restartedStaff.request<List<LaunchSubmission>>(queue)).items).toEqual([submitted])
  expect(await restartedStaff.request('/admin/settings')).toMatchObject({digestHour:12})
})

test('staff-first publication edits and withdrawals survive later reader mutations', async () => {
  const {staff, storage, reader} = setup()
  const about = await staff.request<SitePage>('/admin/pages/about')
  const content = structuredClone(about.content) as AboutContent
  content.en.title = 'Locally published About title'
  const changed = await staff.request<SitePage>('/admin/pages/about',input('PATCH',{expectedRevision:about.revision,content}))
  await staff.request('/admin/pages/about/publish',input('POST',{expectedRevision:changed.revision}))
  const ecosystem = await staff.request<SitePage>('/admin/pages/ecosystem')
  await staff.request('/admin/pages/ecosystem/unpublish',input('POST',{expectedRevision:ecosystem.revision}))
  const originalPage = await staff.request<SitePage>('/admin/pages/newspaper-01')
  await staff.request('/admin/pages/newspaper-01/unpublish',input('POST',{expectedRevision:originalPage.revision}))
  const issue = await staff.request<NewspaperIssue>('/admin/newspapers/demo-original-01')
  await staff.request('/admin/newspapers/demo-original-01/unpublish',input('POST',{expectedRevision:issue.revision}))
  const custom = await staff.request<NewspaperIssue>('/admin/newspapers',input('POST',{slug:'qa-custom-issue',number:'02',title:'Local issue',date:'2026-12',locale:'en',items:[{id:'entry',articleId:fullContent.articles[0]!.id}]}))
  await staff.request(`/admin/newspapers/${custom.id}/publish`,input('POST',{expectedRevision:custom.revision}))
  const draft = await reader<LaunchSubmission>(endpoint,input('POST',fields))
  const submission = await reader<LaunchSubmission>(`${endpoint}/${draft.id}/submit`,input('POST',{expectedRevision:draft.revision}))
  const restarted = createPipelineDemo(fullContent as unknown as DemoSeed,storage)
  expect((await restarted.request<SitePage>('/public/pages/about')).content).toEqual(content)
  for (const slug of ['ecosystem','newspaper-01']) await expect(restarted.request(`/public/pages/${slug}`)).rejects.toMatchObject({status:404})
  await expect(restarted.request('/public/newspapers/01')).rejects.toMatchObject({status:404})
  expect((await restarted.request<List<NewspaperPublication>>('/public/newspapers')).items.map(item=>item.title)).toEqual(['Local issue'])
  expect((await restarted.request<List<LaunchSubmission>>(queue)).items).toEqual([submission])
})

test('a persisted legacy reader-only seed recovers previously unseen public records without discarding its draft', async () => {
  const {staff, storage, reader} = setup()
  const legacy = createPipelineDemo(readerContent as unknown as DemoSeed,storage)
  const draft = await legacy.requestReaderLaunchSubmissions<LaunchSubmission>(endpoint,input('POST',fields))
  expect(legacy.getSnapshot().pagePublications).toEqual({})
  expect(legacy.getSnapshot().newspaperPublications).toEqual({})
  const before = storage.getItem(DEMO_PIPELINE_KEY)
  await expectSeedPublications(staff)
  expect(storage.getItem(DEMO_PIPELINE_KEY)).toBe(before)
  const edited = await reader<LaunchSubmission>(`${endpoint}/${draft.id}`,input('PATCH',{expectedRevision:draft.revision,name:'Recovered draft'}))
  const restarted = createPipelineDemo(fullContent as unknown as DemoSeed,storage)
  await expectSeedPublications(restarted)
  expect((await createDemoRequest(storage)<List<LaunchSubmission>>(endpoint)).items).toEqual([edited])
})

test('a new reader adapter recovers persisted drafts after a transient first storage read failure', async () => {
  const records = new Map<string,string>()
  let failNextRead = false
  const storage = {
    getItem(key:string) {
      if(key===DEMO_PIPELINE_KEY&&failNextRead){failNextRead=false;throw new Error('Transient storage read failure')}
      return records.get(key)??null
    },
    setItem(key:string,value:string) { records.set(key,value) },
  }
  const staff=createPipelineDemo(fullContent as unknown as DemoSeed,storage)
  const original=await staff.requestReaderLaunchSubmissions<LaunchSubmission>(endpoint,input('POST',fields))
  const before=records.get(DEMO_PIPELINE_KEY)
  failNextRead=true
  const degraded=createDemoRequest(storage)
  await degraded('/auth/me')
  expect(failNextRead).toBe(true)
  expect((await degraded<List<LaunchSubmission>>(endpoint)).items).toEqual([])
  expect(failNextRead).toBe(false)
  expect(records.get(DEMO_PIPELINE_KEY)).toBe(before)
  const recovered=createDemoRequest(storage)
  expect((await recovered<List<LaunchSubmission>>(endpoint)).items).toEqual([original])
  const next=await recovered<LaunchSubmission>(endpoint,input('POST',{...fields,name:'Persisted after recovery'}))
  expect(next.id).not.toBe(original.id)
  expect((await staff.requestReaderLaunchSubmissions<List<LaunchSubmission>>(endpoint)).items.map(item=>item.id).sort()).toEqual([original.id,next.id].sort())
  await expectSeedPublications(staff)
})

test('demo founder saves a private draft, receives changes, and publishes only after editorial review', async () => {
  const {staff, storage, reader} = setup()
  const draft = await reader<LaunchSubmission>(endpoint, input('POST', {...fields, ownerId: 'not-me', status: 'published'}))
  expect(draft.status).toBe('draft')
  expect(draft.revision).toBe(1)
  expect(draft).not.toHaveProperty('ownerId')
  const path = `${endpoint}/${draft.id}`
  expect((await staff.request<List<LaunchSubmission>>(endpoint)).items).toEqual([])
  expect((await staff.request<List<LaunchSubmission>>(queue)).items).toEqual([])
  expect((await staff.request<List<Launch>>('/public/launches')).items.some(item => item.id === draft.id)).toBe(false)

  // Reader actions do not impersonate or replace the newsroom session.
  await staff.request('/auth/logout', {method:'POST'})
  const sent = await reader<LaunchSubmission>(`${path}/submit`, input('POST', {expectedRevision: draft.revision}))
  expect(sent.status).toBe('in_review')
  expect((await staff.request<{user: unknown}>('/auth/me')).user).toBeNull()
  await staff.request('/auth/dev-login', input('POST', {role: 'editor'}))
  expect((await staff.request<List<LaunchSubmission>>(queue)).items).toEqual([sent])
  await expect(reader(path, input('PATCH', {expectedRevision: sent.revision, name: 'Too late'}))).rejects.toMatchObject({status:409})
  await expect(reader(`${queue}/${draft.id}/review`, input('POST', {expectedRevision: sent.revision, action:'publish'}))).rejects.toMatchObject({status:404})
  const returned = await staff.request<LaunchSubmission>(`${queue}/${draft.id}/review`, input('POST', {expectedRevision: sent.revision, action:'request_changes', note:'Describe the team.'}))
  expect(returned.status).toBe('changes_requested')
  const restarted = createDemoRequest(storage)
  expect((await restarted<List<LaunchSubmission>>(endpoint)).items).toEqual([returned])
  expect(returned.reviewNote).toBe('Describe the team.')
  const revised = await restarted<LaunchSubmission>(path, input('PATCH', {expectedRevision: returned.revision, team: text('Three founders')}))
  const resubmitted = await restarted<LaunchSubmission>(`${path}/submit`, input('POST', {expectedRevision: revised.revision}))
  const published = await staff.request<LaunchSubmission>(`${queue}/${draft.id}/review`, input('POST', {expectedRevision: resubmitted.revision, action:'publish'}))
  expect(published.status).toBe('published')
  expect(published.reviewNote).toBeUndefined()
  expect((await restarted<List<LaunchSubmission>>(endpoint)).items).toEqual([published])
  expect(await staff.request<Launch>(`/public/launches/${published.launchSlug}`)).toMatchObject({id: draft.id, name: fields.name, team: text('Three founders'), status:'published'})
  const launch = await staff.request<Launch>(`/public/launches/${published.launchSlug}`)
  await staff.request(`/admin/launches/${launch.id}`, input('PATCH', {expectedRevision: launch.revision, status:'archived'}))
  expect((await restarted<List<LaunchSubmission>>(endpoint)).items[0]).toMatchObject({status:'unpublished'})
  expect((await restarted<List<LaunchSubmission>>(endpoint)).items[0].launchSlug).toBeUndefined()
})

test('demo validates drafts, revisions, owner-only changes, and required fields on submission', async () => {
  const {staff, reader} = setup()
  const draft = await reader<LaunchSubmission>(endpoint, input('POST', {name: ''}))
  const path = `${endpoint}/${draft.id}`
  await expect(reader(`${path}/submit`, input('POST', {expectedRevision: 1}))).rejects.toMatchObject({status:400})
  await expect(reader(path, input('PATCH', {expectedRevision: 1, url:'javascript:alert(1)'}))).rejects.toMatchObject({status:400})
  await expect(staff.request(path, input('PATCH', {expectedRevision:1, name:'Not my launch'}))).rejects.toMatchObject({status:404})
  await expect(reader(path, input('PATCH', {expectedRevision:0, ...fields}))).rejects.toMatchObject({status:409})
  const complete = await reader<LaunchSubmission>(path, input('PATCH', {expectedRevision:1, ...fields}))
  await expect(reader(`${path}/submit`, input('POST', {expectedRevision:1}))).rejects.toMatchObject({status:409})
  const sent = await reader<LaunchSubmission>(`${path}/submit`, input('POST', {expectedRevision:complete.revision}))
  await staff.request('/auth/dev-login', input('POST', {role:'author'}))
  await expect(staff.request(queue)).rejects.toMatchObject({status:403})
  await expect(staff.request(`${queue}/${draft.id}/review`, input('POST', {expectedRevision:sent.revision, action:'publish'}))).rejects.toMatchObject({status:403})
  await reader('/auth/logout', {method:'POST'})
  await expect(reader(endpoint)).rejects.toMatchObject({status:401})
})

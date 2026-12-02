import { expect, test } from 'bun:test'
import type { Launch, LaunchSubmission, List } from '@creata/contracts'
import { createPipelineDemo, type DemoSeed } from '@creata/demo-pipeline'
import { createDemoRequest } from './browser'
import source from './reader-data.json'

const endpoint = '/account/launch-submissions'
const queue = '/admin/launch-submissions'
const text = (en: string) => ({ en, ru: '', kk: '' })
const fields = {name: 'Demo founder launch', url: 'https://example.org/product', launchDate: '2026-11-30', tagline: text('A startup product'), description: text('Product details'), team: text('Two founders')}
const input = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) })
function setup() {
  const browser = new Map<string, string>()
  const storage = {getItem: (key: string) => browser.get(key) ?? null, setItem: (key: string, value: string) => { browser.set(key, value) }}
  const staff = createPipelineDemo(source as unknown as DemoSeed, storage)
  return {staff, storage, reader: createDemoRequest(storage)}
}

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

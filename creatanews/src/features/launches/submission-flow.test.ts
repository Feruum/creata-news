import { expect, test } from 'bun:test'
import { ApiError, type LaunchSubmission, type List } from '@creata/contracts'
import { createPipelineDemo } from '@creata/demo-pipeline'
import { canSubmitLaunch, launchSubmissionErrors, LaunchPhotoNotSaved, persistLaunchSubmission } from './submission-flow'

const translation = (ru: string) => ({ru, kk:'', en:''})
const fields = {
  name:'Startup', url:'https://example.org/product', launchDate:'2026-11-30',
  tagline:translation('Short pitch'), description:translation('A useful product'), team:translation('The founders'),
}
const endpoint = '/account/launch-submissions'
const createDemo = () => createPipelineDemo({articles:[], opportunities:[], categories:[]}, new Map())

test('a failed review request keeps the newly saved draft reference; retry edits and submits it instead of recreating it', async () => {
  const demo = createDemo()
  const editing: {current:LaunchSubmission | null} = {current:null}
  const unavailableReview = async <T>(path: string, init?: RequestInit) => {
    if (path.endsWith('/submit')) throw new ApiError(503,'Review temporarily unavailable')
    return demo.request<T>(path, init)
  }
  await expect(persistLaunchSubmission({request: unavailableReview, item: editing.current, fields, submit:true, onSaved: item => { editing.current = item }})).rejects.toMatchObject({status:503})
  const saved = (await demo.request<List<LaunchSubmission>>(endpoint)).items[0]
  expect(saved.status).toBe('draft')
  expect(editing.current).toEqual(saved)
  const sent = await persistLaunchSubmission({request: demo.request, item: editing.current, fields: {...fields, name:'Updated Startup'}, submit:true, onSaved: item => { editing.current = item }})
  expect(sent.id).toBe(saved.id)
  expect(sent.revision).toBe(3)
  expect(sent.name).toBe('Updated Startup')
  expect(sent.status).toBe('in_review')
  expect((await demo.request<List<LaunchSubmission>>(endpoint)).items).toEqual([sent])
})

test('the existing saved draft can be sent without changing its content revision first', async () => {
  const demo = createDemo()
  const saved = await persistLaunchSubmission({request: demo.request, item:null, fields, submit:false})
  expect(saved.status).toBe('draft')
  expect(saved.revision).toBe(1)
  const sent = await persistLaunchSubmission({request: demo.request, item:saved, submit:true})
  expect(sent.status).toBe('in_review')
  expect(sent.revision).toBe(2)
})

test('review validates name, product URL, launch date, and all three text fields in at least one language', () => {
  expect(canSubmitLaunch(fields)).toBe(true)
  expect(canSubmitLaunch({...fields, name:'  '})).toBe(false)
  expect(canSubmitLaunch({...fields, url:'mailto:hello@example.org'})).toBe(false)
  expect(canSubmitLaunch({...fields, launchDate:'2026-02-31'})).toBe(false)
  for (const field of ['tagline','description','team']) expect(canSubmitLaunch({...fields, [field]:translation('  ')})).toBe(false)
  expect(canSubmitLaunch({...fields, team:{ru:'',kk:'Жоба тобы',en:''}})).toBe(true)
})

test('validation identifies the actual invalid and missing fields without requiring a complete draft', () => {
  expect(launchSubmissionErrors({name:'Test',url:'adsdasd',country:'Anywhere'},true)).toEqual({
    url:'invalid-url',launchDate:'required',tagline:'required',description:'required',team:'required',
  })
  expect(launchSubmissionErrors({name:'Test'},false)).toEqual({})
  expect(launchSubmissionErrors({...fields,url:'not-a-url',launchDate:'2026-02-31',photo:'not-an-image-url'},false)).toEqual({
    url:'invalid-url',launchDate:'invalid-date',photo:'invalid-photo',
  })
  expect(launchSubmissionErrors({...fields,team:{ru:'',kk:'Команда',en:''},photo:'/api/creata/v1/launch-media/draft?v=version'},true)).toEqual({})
})

test('an uploaded launch image persists through draft, review and publication in demo', async () => {
  const demo=createDemo()
  const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/alsAAAAASUVORK5CYII='
  const saved=await demo.request<LaunchSubmission>(endpoint,{method:'POST',body:JSON.stringify({...fields,photoUpload:image})})
  expect(saved.photo).toBe(image)
  expect(saved).not.toHaveProperty('photoUpload')
  const reviewed=await persistLaunchSubmission({request:demo.request,item:saved,submit:true})
  const queued=(await demo.request<List<LaunchSubmission>>('/admin/launch-submissions')).items[0]
  expect(queued.photo).toBe(image)
  const published=await demo.request<LaunchSubmission>(`/admin/launch-submissions/${reviewed.id}/review`,{method:'POST',body:JSON.stringify({expectedRevision:reviewed.revision,action:'publish'})})
  expect(demo.getSnapshot().launches.find(item=>item.id===published.id)?.photo).toBe(image)
})

test('a server that saved a draft but omitted the uploaded image cannot silently complete submission', async()=>{
  const demo=createDemo()
  let saved:LaunchSubmission|undefined
  const request=async<T>(path:string,init?:RequestInit)=>{
    const body=JSON.parse(String(init?.body||'{}'))
    delete body.photoUpload
    return demo.request<T>(path,{...init,body:JSON.stringify(body)})
  }
  await expect(persistLaunchSubmission({request,item:null,submit:true,fields:{...fields,photoUpload:'data:image/png;base64,iVBORw0KGgo='},onSaved:item=>{saved=item}})).rejects.toBeInstanceOf(LaunchPhotoNotSaved)
  expect(saved?.status).toBe('draft')
  expect((await demo.request<List<LaunchSubmission>>(endpoint)).items).toHaveLength(1)
})

import type { LaunchSubmission } from '@creata/contracts'
import { expected, fail, find, list, localized, pick, requireRole, validUrl, type Body, type Context } from './model'

type OwnedSubmission = LaunchSubmission & {ownerId: string}
const localizedFields = ['tagline', 'description', 'team'] as const
const fields = ['name', ...localizedFields, 'url', 'launchDate', 'country', 'categoryId', 'photo']
const editable = (item: OwnedSubmission) => item.status === 'draft' || item.status === 'changes_requested'
const count = (value: string) => Array.from(value).length
const invalid = (field: string): never => fail(400, `Invalid launch submission field: ${field}`)

// Demo keeps only the prepared image in browser-local storage. The live API
// stores normalized bytes separately from the submission JSON.
function uploadedPhoto(value: unknown): value is string {
  if(typeof value!=='string'||value.length>1_048_576+32)return false
  const match=value.match(/^data:image\/(jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/)
  if(!match)return false
  try {
    const bytes=atob(match[2])
    return bytes.length>0&&bytes.length<=768*1024&&(match[1]==='jpeg'?bytes.startsWith('\xff\xd8\xff'):bytes.startsWith('\x89PNG\r\n\x1a\n'))
  }catch{return false}
}

function applyFields(item:OwnedSubmission, body:Body) {
  const patch=pick(body,fields)
  if(Object.hasOwn(body,'photoUpload')){
    if(!uploadedPhoto(body.photoUpload))invalid('photo')
    patch.photo=body.photoUpload
  }else if(typeof patch.photo==='string'&&patch.photo.startsWith('data:')&&patch.photo!==item.photo)invalid('photo')
  Object.assign(item,patch)
}

function validate(c: Context, item: OwnedSubmission, complete: boolean) {
  if (typeof item.name !== 'string' || count(item.name) > 200 || (complete && !item.name.trim())) invalid('name')
  for (const field of ['country','categoryId'] as const) {
    if (typeof item[field] !== 'string' || count(item[field]) > 100) invalid(field)
  }
  if (typeof item.url !== 'string') invalid('url')
  if (complete || item.url) validUrl(item.url)
  if (typeof item.launchDate !== 'string') invalid('launchDate')
  if (complete || item.launchDate) {
    const date = new Date(`${item.launchDate}T00:00:00Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(item.launchDate) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== item.launchDate) invalid('launchDate')
  }
  for (const field of localizedFields) {
    const value = item[field]
    if (!value || typeof value !== 'object') invalid(field)
    const translations = [value.ru, value.kk, value.en]
    if (translations.some(text => typeof text !== 'string' || count(text) > 20000) || (complete && translations.every(text => !text.trim()))) invalid(field)
  }
  if (typeof item.photo !== 'string' || /[\\\r\n\0]/.test(item.photo) || item.photo.startsWith('//')) invalid('photo')
  if (item.photo && !item.photo.startsWith('/') && !uploadedPhoto(item.photo)) validUrl(item.photo)
  if (complete && item.categoryId && !c.state.categories.some(itemCategory => itemCategory.id === item.categoryId)) invalid('categoryId')
}

function response(c: Context, submission: OwnedSubmission): LaunchSubmission {
  const {ownerId: _ownerId, ...result} = submission
  if (result.status === 'published' && !c.state.launches.some(launch => launch.id === result.id && launch.status === 'published')) {
    result.status = 'unpublished'
    delete result.launchSlug
  }
  return result
}

function revision(c: Context, item: OwnedSubmission, action: string) {
  item.updatedAt = c.iso
  item.revision++
  c.audit(`launch_submission.${action}`, item.id)
  return response(c, item)
}

export function launchSubmissions(c: Context, method: string, parts: string[], body: Body, readerId?: string) {
  const [scope, resource, id, action] = parts
  if (resource !== 'launch-submissions') return undefined
  const items = c.state.launchSubmissions
  if (scope === 'account') {
    const ownerId = readerId ?? c.state.session.user?.id
    if (!ownerId) fail(401,'Sign in to submit a launch')
    if (method === 'GET') return list(items.filter(item => item.ownerId === ownerId).map(item => response(c, item)))
    if (method === 'POST' && !id) {
      const item: OwnedSubmission = {id:c.id('launch-submission'), ownerId, name:'', tagline:localized(), description:localized(), team:localized(), url:'', launchDate:'', country:'', categoryId:'', photo:'', status:'draft', revision:0, createdAt:c.iso, updatedAt:c.iso}
      applyFields(item,body)
      validate(c, item, false)
      items.unshift(item)
      return revision(c, item, 'save')
    }
    const item = find(items.filter(item => item.ownerId === ownerId), id)
    expected(item, body)
    if (!editable(item)) fail(409,'This launch submission is not editable')
    if (method === 'PATCH') {
      applyFields(item,body)
      validate(c, item, false)
      return revision(c, item, 'save')
    }
    if (action === 'submit') {
      validate(c, item, true)
      item.status = 'in_review'
      return revision(c, item, 'submit')
    }
  }
  if (scope === 'admin') {
    requireRole(c.state, ['editor','chief_editor','admin'])
    if (method === 'GET') return list(items.filter(item => item.status === 'in_review').map(item => response(c, item)))
    if (action === 'review') {
      const item = find(items, id)
      expected(item, body)
      if (item.status !== 'in_review') fail(409,'Refresh the launch review queue')
      if (body.action === 'request_changes') {
        const note = typeof body.note === 'string' ? body.note.trim() : ''
        if (!note || count(note) > 2000) fail(400,'Write a review note of up to 2000 characters')
        item.status = 'changes_requested'
        item.reviewNote = note
      } else if (body.action === 'publish') {
        validate(c, item, true)
        const prefix = item.name.toLowerCase().match(/[a-z0-9]+/g)?.join('-').slice(0, 67).replace(/-+$/, '') || 'launch'
        const slug = `${prefix}-${item.id}`
        const {name, tagline, description, team, url, launchDate, country, categoryId, photo} = item
        c.state.launches.unshift({id:item.id, slug, name, tagline, description, team, url, launchDate, country, categoryId, photo, status:'published', revision:1, createdAt:c.iso, updatedAt:c.iso})
        item.status = 'published'
        item.launchSlug = slug
        delete item.reviewNote
      } else fail(400,'Unknown launch review action')
      return revision(c, item, body.action)
    }
  }
}

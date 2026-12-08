import type { LaunchSubmission, LaunchSubmissionCreate } from '@creata/contracts'
import { isUploadedLaunchPhoto } from './launch-photo'

export const submissionEndpoint = '/account/launch-submissions'
export const launchTextFields = ['tagline', 'description', 'team'] as const
const languages = ['ru','kk','en'] as const

type SubmissionRequest = <T>(path: string, init?: RequestInit) => Promise<T>
export class LaunchPhotoNotSaved extends Error {}

export type LaunchRequiredField = 'name' | 'url' | 'launchDate' | 'photo' | typeof launchTextFields[number]
export type LaunchFieldIssue = 'required' | 'invalid-url' | 'invalid-date' | 'invalid-photo'
export type LaunchSubmissionErrors = Partial<Record<LaunchRequiredField, LaunchFieldIssue>>

function validProductURL(value: string): boolean {
  try {
    const url = new URL(value)
    return /^https?:\/\//i.test(value) && ['http:', 'https:'].includes(url.protocol) && !!url.hostname && !url.username && !url.password
  } catch { return false }
}

export function validLaunchPhoto(value:string):boolean {
  if (!value) return true
  if (/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return true // saved browser-local demo image
  if (value.startsWith('/')) return !value.startsWith('//') && !/[\\\r\n\0]/.test(value)
  return validProductURL(value)
}

export function launchSubmissionErrors(fields: LaunchSubmissionCreate, forSubmit: boolean): LaunchSubmissionErrors {
  const errors: LaunchSubmissionErrors = {}
  if (forSubmit && !fields.name?.trim()) errors.name = 'required'
  const url=fields.url?.trim()||''
  if (!url && forSubmit) errors.url='required'
  else if (url && !validProductURL(url)) errors.url='invalid-url'
  const date=fields.launchDate||''
  if (!date && forSubmit) errors.launchDate='required'
  else if (date) {
    const parsed=new Date(`${date}T00:00:00Z`)
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)errors.launchDate='invalid-date'
  }
  if(!validLaunchPhoto(fields.photo?.trim()||''))errors.photo='invalid-photo'
  if(forSubmit)for(const field of launchTextFields)if(!languages.some(language=>!!fields[field]?.[language]?.trim()))errors[field]='required'
  return errors
}

export function canSubmitLaunch(fields: LaunchSubmissionCreate): boolean {
  return Object.keys(launchSubmissionErrors(fields,true)).length===0
}

// Saving and submitting are intentionally two operations: moderation must use
// the saved draft's current revision, not the stale revision from the form.
// Report a successful save immediately, even if the next request fails.
export async function persistLaunchSubmission({ request, item, fields, submit, onSaved }: {
  request: SubmissionRequest
  item: LaunchSubmission | null
  fields?: LaunchSubmissionCreate
  submit: boolean
  onSaved?: (item: LaunchSubmission) => void
}): Promise<LaunchSubmission> {
  let next = item
  if (fields) {
    const path = item ? `${submissionEndpoint}/${encodeURIComponent(item.id)}` : submissionEndpoint
    next = await request<LaunchSubmission>(path, {
      method: item ? 'PATCH' : 'POST',
      body: JSON.stringify({...fields, ...(item ? {expectedRevision: item.revision} : {})}),
    })
    onSaved?.(next)
    if(fields.photoUpload&&!isUploadedLaunchPhoto(next.photo))throw new LaunchPhotoNotSaved('The saved draft does not contain the uploaded image')
  }
  if (!next) throw new Error('A launch draft must be saved before submission')
  if (!submit) return next
  return request<LaunchSubmission>(`${submissionEndpoint}/${encodeURIComponent(next.id)}/submit`, {
    method: 'POST', body: JSON.stringify({expectedRevision: next.revision}),
  })
}

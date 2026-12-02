import type { LaunchSubmission, LaunchSubmissionCreate } from '@creata/contracts'

export const submissionEndpoint = '/account/launch-submissions'
export const launchTextFields = ['tagline', 'description', 'team'] as const
const languages = ['ru','kk','en'] as const

type SubmissionRequest = <T>(path: string, init?: RequestInit) => Promise<T>

export function canSubmitLaunch(fields: LaunchSubmissionCreate): boolean {
  if (!fields.name?.trim() || !fields.url?.trim() || !fields.launchDate) return false
  try {
    const url = new URL(fields.url.trim())
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return false
    const date = new Date(`${fields.launchDate}T00:00:00Z`)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fields.launchDate) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== fields.launchDate) return false
  } catch { return false }
  return launchTextFields.every(field => languages.some(language => !!fields[field]?.[language]?.trim()))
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
  }
  if (!next) throw new Error('A launch draft must be saved before submission')
  if (!submit) return next
  return request<LaunchSubmission>(`${submissionEndpoint}/${encodeURIComponent(next.id)}/submit`, {
    method: 'POST', body: JSON.stringify({expectedRevision: next.revision}),
  })
}

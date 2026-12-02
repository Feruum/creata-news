import { articleFields } from './domain'
import type { EditableArticle } from './article-workflow'

export const articleAutosaveDelay = 1500

export function canAutosaveDraft(article: EditableArticle, canEdit: boolean, processing: boolean, manualTakeover: boolean): boolean {
  return canEdit && !processing && !manualTakeover && !article.approvedRevision && !article.scheduledAt &&
    ['new', 'writing', 'review', 'rework', 'rejected'].includes(article.status)
}

/** Apply the server's revision and normalization, retaining edits made after the
 * request snapshot. Only editable fields may survive from the local object. */
export function mergeAutosaveArticle(latest: EditableArticle, sent: EditableArticle, saved: EditableArticle): EditableArticle {
  const latestFields = articleFields(latest), sentFields = articleFields(sent)
  const changed = Object.fromEntries(Object.entries(latestFields).filter(([key, value]) =>
    JSON.stringify(value) !== JSON.stringify(sentFields[key as keyof typeof sentFields])))
  return { ...saved, ...changed }
}

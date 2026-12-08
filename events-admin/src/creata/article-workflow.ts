import { allowedArticleActions, articleFields, canApproveArticle } from './domain'
import { locales } from './i18n'
import type { Article, ArticleAction, Job, Locale, User } from './types'

export type WorkspaceAction = ArticleAction | 'save' | 'saveAndSubmit'
export type EditableArticle = Article & { storySlug?: string; activeAIJobId?: string }

export function articleWorkspaceActions(user: User, article: Article, dirty: boolean, processing: boolean, manualTakeover = false,p0=false) {
  const permitted = allowedArticleActions(user, article,p0)
  const canEdit = permitted.includes('submit')
  const publisher = canApproveArticle(user, article,p0)
  let primary: WorkspaceAction | null = null

  if (processing) {
    if (manualTakeover && canEdit && dirty) primary = publisher ? 'save' : 'saveAndSubmit'
    return { primary, secondary: [] as ArticleAction[], canEdit }
  }
  if (canEdit) {
    if (dirty) primary = publisher ? 'save' : 'saveAndSubmit'
    else if (publisher && permitted.includes('publish')) primary = 'publish'
    else if (publisher && (permitted.includes('approve') || article.status === 'writing')) primary = 'approve'
    else if (['new', 'writing', 'rework', 'unpublished', 'rejected'].includes(article.status)
      || (publisher && ['approved', 'scheduled'].includes(article.status) && article.approvedRevision !== article.revision)) primary = 'submit'
  }

  const secondary = permitted.filter(action => action !== primary && (action !== 'submit' || publisher))
  if (publisher && article.status === 'writing' && primary !== 'approve') secondary.push('approve')
  return { primary, secondary, canEdit }
}

export function currentDraftJob(article: EditableArticle, jobs: Job[]): Job | undefined {
  if (article.activeAIJobId) {
    return jobs.find(job => ['draft', 'rework', 'translate'].includes(job.kind) && job.id === article.activeAIJobId)
  }
  if (article.status !== 'writing' && article.status !== 'rework') return undefined
  return jobs.filter(job => ['draft', 'rework'].includes(job.kind) &&
    (job.payload.expectedRevision ?? job.payload.baseRevision) === article.revision)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0]
}

/** Publication requires actual (not fallback) titles and bodies in every locale. */
export function missingArticleTranslations(article: Pick<Article, 'title' | 'body'>) {
  return locales.map(language => ({
    language,
    fields: (['title', 'body'] as const).filter(field => !article[field]?.[language]?.trim()),
  })).filter(item => item.fields.length > 0)
}

const translationFields = ['title', 'lead', 'body', 'summary', 'actions'] as const
export const articleTranslationDelay = 3500

function hasMissingArticleTranslations(article: Article, source: Locale): boolean {
  return translationFields.some(field =>
    !!article[field]?.[source]?.trim() && locales.some(language => language !== source && !article[field]?.[language]?.trim()))
}

export function automaticTranslationSource(article: Article, preferred: Locale): Locale | undefined {
  return [preferred, ...locales.filter(language => language !== preferred)].find(language =>
    !!article.title?.[language]?.trim() && !!article.body?.[language]?.trim() && hasMissingArticleTranslations(article, language))
}

/** Only the known Hermes merge is safe to rebase over local typing. An edit by
 * another staff member must still surface the usual revision conflict. */
export function isTranslationRevision(base: EditableArticle, saved: EditableArticle, job: Job): boolean {
  if (job.kind !== 'translate' || job.status !== 'succeeded' || job.id !== base.activeAIJobId ||
    job.payload.expectedRevision !== base.revision || saved.revision !== base.revision + 1 || saved.activeAIJobId ||
    saved.status !== base.status || saved.publishedRevision !== base.publishedRevision ||
    saved.approvedRevision !== base.approvedRevision || saved.scheduledAt !== base.scheduledAt || !job.result) return false
  const expected = { ...base }
  for (const field of translationFields) {
    const values = job.result[field]
    if (values && typeof values === 'object' && !Array.isArray(values)) expected[field] = { ...base[field], ...values }
  }
  return JSON.stringify(articleFields(expected)) === JSON.stringify(articleFields(saved))
}

export async function saveForReview(save: () => Promise<EditableArticle>, submit: (revision: number) => Promise<EditableArticle>): Promise<{ article: EditableArticle; submitError?: unknown }> {
  const article = await save()
  // A server patch may already transition the saved revision to review. The
  // demo patch does not; only then send the returned revision explicitly.
  if (article.status === 'review') return { article }
  try {
    return { article: await submit(article.revision) }
  } catch (submitError) {
    return { article, submitError }
  }
}

export function serverRevisionChanged(base: EditableArticle, incoming: EditableArticle): boolean {
  return base.revision !== incoming.revision || base.status !== incoming.status ||
    base.approvedRevision !== incoming.approvedRevision || base.publishedRevision !== incoming.publishedRevision ||
    base.scheduledAt !== incoming.scheduledAt || base.activeAIJobId !== incoming.activeAIJobId ||
    base.updatedAt !== incoming.updatedAt
}

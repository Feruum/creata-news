import { allowedArticleActions, canApproveArticle } from './domain'
import type { Article, ArticleAction, Job, User } from './types'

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
  if (article.status !== 'writing' && article.status !== 'rework') return undefined
  return jobs.filter(job => ['draft', 'rework'].includes(job.kind) &&
    (article.activeAIJobId ? job.id === article.activeAIJobId :
      (job.payload.expectedRevision ?? job.payload.baseRevision) === article.revision))
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0]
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

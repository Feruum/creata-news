import { expect, test } from 'bun:test'
import { articleWorkspaceActions, automaticTranslationSource, currentDraftJob, isTranslationRevision, missingArticleTranslations, saveForReview, serverRevisionChanged } from './article-workflow'
import type { Article, Job, User } from './types'

const author = { id: 'owner', roles: ['author'], verticals: [] } as unknown as User
const editor = { ...author, roles: ['editor'], verticals: ['ai'] }
const chief = { ...author, roles: ['admin', 'chief_editor'] }
const article = { id: 'a1', authorId: 'owner', categoryId: 'ai', layer: 'world', status: 'new', revision: 4 } as Article

const actions = (user: User, item: Partial<Article>, dirty = false, processing = false) =>
  articleWorkspaceActions(user, { ...article, ...item }, dirty, processing)

test('the author has one next step for an unsent draft, but never for an already submitted one', () => {
  expect(actions(author, {}).primary).toBe('submit')
  expect(actions(author, {}, true).primary).toBe('saveAndSubmit')
  expect(actions(author, { status: 'review' }).primary).toBeNull()
  expect(actions(author, { status: 'approved', approvedRevision: 4 }).primary).toBeNull()
  expect(actions(author, { status: 'scheduled', approvedRevision: 4 }).primary).toBeNull()
  expect(actions(author, { status: 'published', publishedRevision: 4 }).secondary).not.toContain('publish')
})

test('effective publication rights determine the next step, not role names alone', () => {
  expect(actions(editor, { status: 'review' }).primary).toBe('approve')
  expect(actions(editor, { status: 'review', layer: 'eco' }).primary).toBeNull()
  expect(actions(editor, { layer: 'eco' }).primary).toBe('submit')
  expect(actions({ ...editor, verticals: ['science'] }, { status: 'review' }).primary).toBeNull()
  expect(actions({ ...chief, roles: ['admin'] }, { status: 'review' }).primary).toBeNull()
  expect(actions(chief, { status: 'review', layer: 'eco' }).primary).toBe('approve')
})

test('save, approve and publish remain separate actions, with publication gated on the current revision', () => {
  expect(actions(chief, { status: 'review' }, true).primary).toBe('save')
  expect(actions(chief, { status: 'review' }).primary).toBe('approve')
  expect(actions(chief, { status: 'approved', approvedRevision: 3 }).primary).toBe('submit')
  expect(actions(chief, { status: 'approved', approvedRevision: 4 }).primary).toBe('publish')
  expect(actions(chief, { status: 'approved', approvedRevision: 4 }, true).primary).toBe('save')
  expect(actions(chief, { status: 'approved', approvedRevision: 4 }).secondary).toContain('schedule')
  expect(actions(chief, { status: 'review' }).secondary).toContain('rework')
  expect(actions(chief, { status: 'review' }).secondary).toContain('reject')
  expect(actions(chief, { status: 'published', publishedRevision: 4 }).secondary).toContain('unpublish')
})

test('active processing never recommends a status transition or a save that would supersede it', () => {
  expect(actions(chief, { status: 'rework' }, false, true).primary).toBeNull()
  expect(actions(author, { status: 'writing' }, true, true).primary).toBeNull()
  expect(actions(chief, { status: 'writing' }).primary).toBe('approve')
})

test('explicit manual takeover enables saving only changed content, without permitting editorial transitions', () => {
  const writing = { ...article, status: 'writing' as const }
  expect(articleWorkspaceActions(chief, writing, false, true, true).primary).toBeNull()
  expect(articleWorkspaceActions(chief, writing, true, true, true)).toEqual({ primary: 'save', secondary: [], canEdit: true })
  expect(articleWorkspaceActions(author, writing, true, true, true)).toEqual({ primary: 'saveAndSubmit', secondary: [], canEdit: true })
  expect(articleWorkspaceActions({ ...author, roles: ['admin'] }, writing, true, true, true).primary).toBeNull()
})

test('only a draft or revision job for the current article revision blocks workflow', () => {
  const job: Job = { id: 'job', kind: 'draft', status: 'running', payload: { expectedRevision: 4 }, attempts: 1, createdAt: '2026-11-30T10:00:00Z', updatedAt: '2026-11-30T10:00:01Z' }
  expect(currentDraftJob({ ...article, status: 'writing' }, [job])).toBe(job)
  expect(currentDraftJob({ ...article, status: 'writing' }, [{ ...job, payload: { baseRevision: 3 } }])).toBeUndefined()
  expect(currentDraftJob({ ...article, status: 'review' }, [job])).toBeUndefined()
  expect(currentDraftJob({ ...article, status: 'rework', activeAIJobId: 'different' }, [job])).toBeUndefined()
})

test('translation jobs are tracked on manual drafts while stale jobs stay detached', () => {
  const job: Job = { id: 'translation', kind: 'translate', status: 'running', payload: { expectedRevision: 4 }, attempts: 1, createdAt: '2026-11-30T10:00:00Z', updatedAt: '2026-11-30T10:00:01Z' }
  expect(currentDraftJob({ ...article, activeAIJobId: job.id }, [job])).toBe(job)
  expect(currentDraftJob({ ...article, status: 'review', activeAIJobId: job.id }, [job])).toBe(job)
  expect(currentDraftJob({ ...article, revision: 5, status: 'review' }, [job])).toBeUndefined()
})

test('automatic translation waits for a complete original and finds it even on another language tab', () => {
  const draft = { ...article, title: { ru: '', kk: 'Тақырып', en: '' }, body: { ru: '', kk: '', en: '' } }
  expect(automaticTranslationSource(draft, 'kk')).toBeUndefined()
  expect(automaticTranslationSource({ ...draft, body: { ru: '', kk: 'Мәтін', en: '' } }, 'ru')).toBe('kk')
  expect(automaticTranslationSource({ ...draft, title: { ru: 'Title', kk: 'Title', en: 'Title' }, body: { ru: 'Body', kk: 'Body', en: 'Body' } }, 'kk')).toBeUndefined()
})

test('an automatic translation revision is identifiable without accepting unrelated concurrent edits', () => {
  const base = { ...article, activeAIJobId: 'translation', title: { ru: 'Заголовок', kk: '', en: '' } }
  const job: Job = { id: 'translation', kind: 'translate', status: 'succeeded', payload: { expectedRevision: 4 }, result: { title: { kk: 'Тақырып', en: 'Title' } }, attempts: 1, createdAt: '2026-11-30T10:00:00Z', updatedAt: '2026-11-30T10:00:01Z' }
  const saved = { ...base, revision: 5, activeAIJobId: undefined, title: { ru: 'Заголовок', kk: 'Тақырып', en: 'Title' } }
  expect(isTranslationRevision(base, saved, job)).toBe(true)
  expect(isTranslationRevision(base, { ...saved, title: { ...saved.title, ru: 'Another edit' } }, job)).toBe(false)
  expect(isTranslationRevision(base, { ...saved, revision: 6 }, job)).toBe(false)
})

test('Save and submit sends only the exact revision returned by saving if review has not begun', async () => {
  const saved = { ...article, status: 'writing', revision: 7 } as Article
  const submitted = { ...saved, status: 'review' } as Article
  const revisions: number[] = []
  const result = await saveForReview(async () => saved, async revision => {
    revisions.push(revision)
    return submitted
  })
  expect(revisions).toEqual([7])
  expect(result.article).toEqual(submitted)
})

test('Save and submit does not submit twice when saving already puts the revision in review', async () => {
  const saved = { ...article, status: 'review', revision: 8 } as Article
  const result = await saveForReview(async () => saved, async () => { throw new Error('Must not submit again') })
  expect(result).toEqual({ article: saved })
})

test('Save and submit returns the saved revision together with the submission error', async () => {
  const saved = { ...article, status: 'writing', revision: 7 } as Article
  const failure = new Error('Submission conflict')
  expect(await saveForReview(async () => saved, async () => { throw failure })).toEqual({ article: saved, submitError: failure })
  await expect(saveForReview(async () => { throw failure }, async () => article)).rejects.toBe(failure)
})

test('a changed revision or status is detected without relying on object identity', () => {
  expect(serverRevisionChanged(article, { ...article })).toBe(false)
  expect(serverRevisionChanged(article, { ...article, revision: 5 })).toBe(true)
  expect(serverRevisionChanged(article, { ...article, status: 'review' })).toBe(true)
  expect(serverRevisionChanged(article, { ...article, approvedRevision: 4 })).toBe(true)
})

test('P0 only offers approve and publish to chief editors',()=>{
 const review={...article,status:'review' as const}
 expect(articleWorkspaceActions(editor,review,false,false,false,true).primary).not.toBe('approve')
 expect(articleWorkspaceActions(editor,{...article,status:'approved',approvedRevision:4},false,false,false,true).secondary).not.toContain('publish')
 expect(articleWorkspaceActions(chief,review,false,false,false,true).primary).toBe('approve')
})

test('readiness checks literal title and body for each locale without optional fields or fallbacks', () => {
  const draft = { title: { ru: 'Заголовок', kk: ' ', en: '' }, body: { ru: '', kk: 'Мәтін', en: '\n' } }
  expect(missingArticleTranslations(draft)).toEqual([
    { language: 'ru', fields: ['body'] }, { language: 'kk', fields: ['title'] }, { language: 'en', fields: ['title', 'body'] },
  ])
  expect(missingArticleTranslations({ title: { ru: '', kk: '', en: '' }, body: { ru: '', kk: '', en: '' } })).toHaveLength(3)
  expect(missingArticleTranslations({ title: { ru: 'Title', kk: 'Title', en: 'Title' }, body: { ru: 'Body', kk: 'Body', en: 'Body' } })).toEqual([])
})

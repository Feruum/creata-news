import { expect, test } from 'bun:test'
import { canAutosaveDraft, mergeAutosaveArticle } from './article-autosave'
import type { Article } from './types'
const text = (value: string) => ({ru:value,kk:value,en:value})
const draft = { id:'draft', slug:'draft', revision:1, status:'new', title:text('Title'), body:text('Before'), lead:text('Lead'), summary:text('Summary'), media:{url:'/old.jpg',credit:'Author',caption:'Caption',rights:'Original'} } as Article

test('autosave never clears a publication decision or takes over Hermes', () => {
 for (const status of ['new','writing','review','rework','rejected'] as const) {
  expect(canAutosaveDraft({...draft,status},true,false,false)).toBe(true)
 }
 for (const status of ['approved','scheduled','published','unpublished'] as const) {
  expect(canAutosaveDraft({...draft,status},true,false,false)).toBe(false)
 }
 expect(canAutosaveDraft({...draft,approvedRevision:1},true,false,false)).toBe(false)
 expect(canAutosaveDraft({...draft,scheduledAt:'2026-12-01T00:00:00Z'},true,false,false)).toBe(false)
 expect(canAutosaveDraft(draft,true,true,false)).toBe(false)
 expect(canAutosaveDraft(draft,true,false,true)).toBe(false)
 expect(canAutosaveDraft(draft,false,false,false)).toBe(false)
})

test('an autosave response adopts the returned revision but retains edits made while that request was in flight', () => {
 const sent={...draft,body:text('Sending this first')}
 const saved={...sent,slug:'normalized-slug',revision:2,updatedAt:'2026-11-30T10:00:00Z'}
 const latest={...sent,body:{...sent.body,ru:'Typed after request'},title:{...sent.title,en:'New title'},media:{...sent.media!,caption:'New caption'}}
 const merged=mergeAutosaveArticle(latest,sent,saved)
 expect(merged.revision).toBe(2)
 expect(merged.slug).toBe('normalized-slug')
 expect(merged.body.ru).toBe('Typed after request')
 expect(merged.body.en).toBe('Sending this first')
 expect(merged.title.en).toBe('New title')
 expect(merged.media?.caption).toBe('New caption')
})

test('unchanged fields adopt the server representation so the editor becomes clean after a completed autosave', () => {
 const sent={...draft,slug:'Draft Slug',title:text('Edited title')}
 const saved={...sent,slug:'draft-slug',revision:2}
 expect(mergeAutosaveArticle(sent,sent,saved)).toEqual(saved)
})

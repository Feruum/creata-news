'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, type Category, type LaunchSubmission, type LaunchSubmissionCreate, type List, type Locale } from '@creata/contracts'
import { useAuth } from '@/components/auth-context'
import { copy, localePath, locales, localize } from '@/lib/i18n'
import { submissionCopy } from './copy'
import { canSubmitLaunch, launchTextFields, persistLaunchSubmission, submissionEndpoint } from './submission-flow'
import styles from './launches.module.css'

const emptyText = { ru: '', kk: '', en: '' }

function SubmissionForm({ item, locale, categories, busy, openRequest, onSave, onClose }: {
  item: LaunchSubmission | null
  locale: Locale
  categories: Category[]
  busy: boolean
  openRequest: number
  onSave: (action: 'save' | 'submit', fields: LaunchSubmissionCreate) => void
  onClose: () => void
}) {
  const t = submissionCopy[locale], common = copy[locale]
  const [language, setLanguage] = useState<Locale>(() => {
    if (!item || launchTextFields.some(field => item[field][locale].trim())) return locale
    return locales.find(lang => launchTextFields.some(field => item[field][lang].trim())) ?? locale
  })
  const [fields, setFields] = useState<LaunchSubmissionCreate>(() => item ?? { categoryId: categories.some(category => category.id === 'startups') ? 'startups' : '' })
  const nameRef = useRef<HTMLInputElement>(null)
  useEffect(() => { nameRef.current?.focus() }, [openRequest])
  const update = <Key extends keyof LaunchSubmissionCreate>(key: Key, value: LaunchSubmissionCreate[Key]) => {
    setFields(current => ({ ...current, [key]: value }))
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const submitter = (event.nativeEvent as SubmitEvent).submitter
    const action = submitter instanceof HTMLButtonElement && submitter.value === 'submit' ? 'submit' : 'save'
    const { name, tagline, description, team, url, launchDate, country, categoryId, photo } = fields
    onSave(action, { name: name?.trim(), tagline, description, team, url: url?.trim(), launchDate, country: country?.trim(), categoryId, photo: photo?.trim() })
  }
  return <form className={`profile-form ${styles.submissionForm}`} onSubmit={save} aria-busy={busy}>
    <h3>{item ? t.edit : t.add}</h3>
    {item?.reviewNote && <div className={styles.submissionFeedback}><strong>{t.reviewNote}</strong><p>{item.reviewNote}</p></div>}
    <fieldset className={styles.submissionFields} disabled={busy}>
    <div className="form-grid">
      <label className="field">{t.name}<input ref={nameRef} value={fields.name ?? ''} maxLength={200} onChange={event => update('name', event.target.value)} /></label>
      <label className="field">{t.website}<input type="url" value={fields.url ?? ''} onChange={event => update('url', event.target.value)} /></label>
      <label className="field">{t.date}<input type="date" value={fields.launchDate ?? ''} onChange={event => update('launchDate', event.target.value)} /></label>
      <label className="field">{common.country}<input value={fields.country ?? ''} maxLength={100} onChange={event => update('country', event.target.value)} /></label>
      <label className="field">{common.topics}<select value={fields.categoryId ?? ''} onChange={event => update('categoryId', event.target.value)}>
        <option value="">{common.allTopics}</option>
        {categories.map(category => <option key={category.id} value={category.id}>{localize(category.name, locale)}</option>)}
      </select></label>
      <label className="field">{t.photo}<input type="url" value={fields.photo ?? ''} onChange={event => update('photo', event.target.value)} /></label>
    </div>
    <label className="field">{common.language}<select value={language} onChange={event => setLanguage(event.target.value as Locale)}>
      <option value="ru">Русский</option><option value="kk">Қазақша</option><option value="en">English</option>
    </select></label>
    <p className={styles.submissionHint}>{t.translationHint}</p>
    {launchTextFields.map(key => <label key={key} className="field">{t[key]}
      <textarea rows={key === 'tagline' ? 2 : 4} maxLength={20000} value={fields[key]?.[language] ?? ''}
        onChange={event => update(key, { ...(fields[key] ?? emptyText), [language]: event.target.value })} />
    </label>)}
    </fieldset>
    <div className="form-actions">
      <button type="submit" value="save" className="button button-outline" disabled={busy}>{t.save}</button>
      <button type="submit" value="submit" className="button button-accent" disabled={busy}>{busy ? common.saving : t.submit}</button>
      <button type="button" className="button button-outline" onClick={onClose} disabled={busy}>{common.close}</button>
    </div>
  </form>
}

export function LaunchSubmissions({ locale, categories, openRequest }: { locale: Locale; categories: Category[]; openRequest?: number }) {
  const { request, demo } = useAuth()
  const t = submissionCopy[locale], common = copy[locale]
  const [items, setItems] = useState<LaunchSubmission[]>()
  const [editing, setEditing] = useState<LaunchSubmission | null | undefined>()
  const [busy, setBusy] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState(false)
  const [message, setMessage] = useState('')
  const [hashRequested, setHashRequested] = useState(false)
  const busyRef = useRef(false)
  const handledOpenRequest = useRef(0)
  const load = useCallback(async () => {
    setLoadFailed(false)
    try {
      const { items } = await request<List<LaunchSubmission>>(submissionEndpoint)
      setItems(items)
    } catch {
      setLoadFailed(true)
    }
  }, [request])
  useEffect(() => { void load() }, [load])
  useEffect(() => {
    const refresh = () => { if (!busyRef.current) void load() }
    window.addEventListener('focus', refresh)
    if (demo) {
      window.addEventListener('creata:pipeline-demo:change', refresh)
      window.addEventListener('storage', refresh)
    }
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('creata:pipeline-demo:change', refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [demo, load])
  useEffect(() => {
    const openFromHash = () => {
      if (window.location.hash === '#launch-submissions') setHashRequested(true)
    }
    openFromHash()
    window.addEventListener('hashchange', openFromHash)
    return () => window.removeEventListener('hashchange', openFromHash)
  }, [])

  function clearFeedback() {
    setError('')
    setConflict(false)
    setMessage('')
  }
  useEffect(() => {
    if (!items || busy) return
    const requested = openRequest && openRequest !== handledOpenRequest.current
    if (!hashRequested && !requested) return
    if (requested) handledOpenRequest.current = openRequest
    // The catalog fragment is a one-time create intent, not a persistent form
    // state: reopening the profile to check a review must not create a new form.
    if (hashRequested && window.location.hash === '#launch-submissions') {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    }
    setHashRequested(false)
    setEditing(current => current === undefined ? null : current)
    clearFeedback()
  }, [openRequest, items, busy, hashRequested])

  function remember(next: LaunchSubmission) {
    setItems(previous => {
      const items = previous ?? []
      return items.some(current => current.id === next.id)
        ? items.map(current => current.id === next.id ? next : current)
        : [next, ...items]
    })
  }

  async function mutate(action: 'save' | 'submit', item: LaunchSubmission | null, fields?: LaunchSubmissionCreate) {
    if (busyRef.current) return
    clearFeedback()
    if (action === 'submit' && !canSubmitLaunch(fields ?? item ?? {})) {
      setError(t.incomplete)
      return
    }
    busyRef.current = true
    setBusy(true)
    let saved = false
    try {
      const next = await persistLaunchSubmission({
        request, item, fields, submit: action === 'submit',
        onSaved: draft => {
          saved = true
          remember(draft)
          setEditing(draft)
        },
      })
      remember(next)
      setEditing(undefined)
      setMessage(action === 'submit' ? t.submitted : common.savedChanges)
    } catch (error) {
      const stale = error instanceof ApiError && error.status === 409
      setConflict(stale)
      setError(stale ? t.conflict : saved ? t.submitFailedAfterSave : common.operationFailed)
      if (saved && stale) setMessage(t.draftSaved)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return <section id="launch-submissions" className={styles.submissions} aria-labelledby="launch-submissions-title">
    <div className={styles.submissionHeading}>
      <h2 id="launch-submissions-title">{t.title}</h2>
      {editing === undefined && (openRequest === undefined || !!items?.length) && <button className="button button-accent" onClick={() => { setEditing(null); clearFeedback() }} disabled={!items || busy}>{t.add}</button>}
    </div>
    <p className={styles.submissionHint}>{t.reviewIntro}</p>
    {editing !== undefined && <SubmissionForm item={editing} locale={locale} categories={categories} busy={busy}
      openRequest={openRequest ?? 0}
      onSave={(action, fields) => void mutate(action, editing, fields)} onClose={() => { setEditing(undefined); clearFeedback() }} />}
    {error && <div className="form-actions"><p role="alert" className="inline-message error">{error}</p>
      {conflict && <button className="button button-outline" onClick={() => { setEditing(undefined); clearFeedback(); void load() }}>{t.retry}</button>}
    </div>}
    {message && <p role="status" className="inline-message">{message}</p>}
    {loadFailed ? <div className="form-actions"><p role="alert">{common.operationFailed}</p><button className="button button-outline" onClick={() => void load()}>{t.retry}</button></div>
      : !items ? <p role="status">{common.loading}</p>
        : !items.length && editing === undefined ? <p>{t.empty}</p> : null}
    {items?.map(item => <article className={styles.submission} key={item.id}>
      <div className={styles.submissionHeading}><h3>{item.name || t.unnamed}</h3><span className={styles.submissionStatus} data-status={item.status}>{t[item.status]}</span></div>
      {item.reviewNote && <div><strong>{t.reviewNote}</strong><p className={styles.prose}>{item.reviewNote}</p></div>}
      {(item.status === 'draft' || item.status === 'changes_requested') && <div className="form-actions">
        <button type="button" className="button button-outline" disabled={busy || editing !== undefined} onClick={() => { setEditing(item); clearFeedback() }}>{t.edit}</button>
        <button type="button" className="button button-accent" disabled={busy || editing !== undefined} onClick={() => void mutate('submit', item)}>{t.submit}</button>
      </div>}
      {item.launchSlug && <Link className="button button-outline" href={localePath(locale, `/launches/${item.launchSlug}`)}>{t.open}</Link>}
    </article>)}
  </section>
}

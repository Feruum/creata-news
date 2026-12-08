'use client'

import Link from 'next/link'
import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { ApiError, type Category, type LaunchSubmission, type LaunchSubmissionCreate, type List, type Locale } from '@creata/contracts'
import { useAuth } from '@/components/auth-context'
import { copy, localePath, locales, localize } from '@/lib/i18n'
import { submissionCopy } from './copy'
import { ProfileImageError, profileImageAccept } from '@/components/profile-media'
import { isUploadedLaunchPhoto, prepareLaunchPhoto } from './launch-photo'
import { canSubmitLaunch, launchSubmissionErrors, launchTextFields, LaunchPhotoNotSaved, persistLaunchSubmission, submissionEndpoint, type LaunchFieldIssue, type LaunchRequiredField, type LaunchSubmissionErrors } from './submission-flow'
import styles from './launches.module.css'

const emptyText = { ru: '', kk: '', en: '' }

function SubmissionForm({ item, locale, categories, busy, openRequest, validateOnOpen, onSave, onClose }: {
  item: LaunchSubmission | null
  locale: Locale
  categories: Category[]
  busy: boolean
  openRequest: number
  validateOnOpen: boolean
  onSave: (action: 'save' | 'submit', fields: LaunchSubmissionCreate) => void
  onClose: () => void
}) {
  const t = submissionCopy[locale], common = copy[locale]
  const [language, setLanguage] = useState<Locale>(() => {
    if (!item || launchTextFields.some(field => item[field][locale].trim())) return locale
    return locales.find(lang => launchTextFields.some(field => item[field][lang].trim())) ?? locale
  })
  const [fields, setFields] = useState<LaunchSubmissionCreate>(() => item ?? { categoryId: categories.some(category => category.id === 'startups') ? 'startups' : '' })
  const [attempt,setAttempt]=useState<'save'|'submit'|null>(validateOnOpen?'submit':null)
  const [touched,setTouched]=useState<Set<LaunchRequiredField>>(()=>new Set())
  const [linkOpen,setLinkOpen]=useState(!!item?.photo&&!isUploadedLaunchPhoto(item.photo))
  const [photoBusy,setPhotoBusy]=useState(false),[photoError,setPhotoError]=useState('')
  const formRef=useRef<HTMLFormElement>(null),nameRef=useRef<HTMLInputElement>(null),photoInput=useRef<HTMLInputElement>(null)
  const uploadGeneration=useRef(0),formId=useId()
  const savedPhoto=fields.photo===item?.photo&&isUploadedLaunchPhoto(fields.photo)?fields.photo:undefined,preview=fields.photoUpload||savedPhoto
  const hasPhoto=!!(fields.photoUpload||fields.photo)
  function formErrors(forSubmit:boolean){
    const result=launchSubmissionErrors(fields,forSubmit)
    // Uploaded references come from the server or our local file picker, not
    // from the optional image-link field.
    if(fields.photo!==item?.photo&&isUploadedLaunchPhoto(fields.photo))result.photo='invalid-photo'
    return result
  }
  const errors=formErrors(attempt==='submit')
  const shownErrors=Object.fromEntries(Object.entries(errors).filter(([key])=>attempt||touched.has(key as LaunchRequiredField))) as LaunchSubmissionErrors
  const focusProblem=(issues:LaunchSubmissionErrors)=>{
    const first=Object.keys(issues)[0]
    if(first)formRef.current?.querySelector<HTMLElement>(`[data-launch-field="${first}"]`)?.focus()
  }
  useEffect(() => {
    if(validateOnOpen){setAttempt('submit');focusProblem(launchSubmissionErrors(fields,true))}
    else nameRef.current?.focus()
  }, [openRequest,validateOnOpen])
  useEffect(()=>()=>{uploadGeneration.current++},[])
  // A save can succeed while submission fails. The form stays open for retry;
  // replace the temporary bytes with the confirmed image reference in that case.
  useEffect(()=>{
    if(item&&isUploadedLaunchPhoto(item.photo))setFields(current=>current.photoUpload?{...current,photo:item.photo,photoUpload:undefined}:current)
  },[item?.id,item?.revision,item?.photo])
  const update = <Key extends keyof LaunchSubmissionCreate>(key: Key, value: LaunchSubmissionCreate[Key]) => {
    setFields(current => ({ ...current, [key]: value }))
  }
  function issueText(key:LaunchRequiredField,issue:LaunchFieldIssue){
    if(issue==='invalid-url')return t.invalidUrl
    if(issue==='invalid-date')return t.invalidDate
    if(issue==='invalid-photo')return t.invalidPhoto
    return {name:t.requiredName,url:t.requiredUrl,launchDate:t.requiredDate,tagline:t.requiredTagline,description:t.requiredDescription,team:t.requiredTeam,photo:t.invalidPhoto}[key]
  }
  const errorId=(key:LaunchRequiredField)=>`${formId}-${key}-error`
  const fieldProps=(key:LaunchRequiredField)=>({
    'data-launch-field':key,'aria-invalid':shownErrors[key]?true:undefined,'aria-describedby':shownErrors[key]?errorId(key):undefined,
    onBlur:()=>setTouched(previous=>new Set([...previous,key])),
  })
  const errorFor=(key:LaunchRequiredField)=>shownErrors[key]?<span id={errorId(key)} className={styles.fieldError}>{issueText(key,shownErrors[key]!)}</span>:null
  async function selectPhoto(event:ChangeEvent<HTMLInputElement>){
    const file=event.target.files?.[0];event.target.value=''
    if(!file||busy||photoBusy)return
    const generation=++uploadGeneration.current
    setPhotoBusy(true);setPhotoError('')
    try{
      const photoUpload=await prepareLaunchPhoto(file)
      if(generation!==uploadGeneration.current)return
      setFields(current=>({...current,photo:'',photoUpload}));setLinkOpen(false)
    }catch(error){
      if(generation===uploadGeneration.current)setPhotoError(error instanceof ProfileImageError?(error.issue==='invalid-type'?t.imageTypeError:error.issue==='file-too-large'?t.imageSizeError:t.imageReadError):t.imageReadError)
    }finally{if(generation===uploadGeneration.current)setPhotoBusy(false)}
  }
  function removePhoto(){setFields(current=>({...current,photo:'',photoUpload:undefined}));setPhotoError('')}
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(busy||photoBusy)return
    const submitter = (event.nativeEvent as SubmitEvent).submitter
    const action = submitter instanceof HTMLButtonElement && submitter.value === 'submit' ? 'submit' : 'save'
    setAttempt(action)
    const issues=formErrors(action==='submit')
    if(Object.keys(issues).length){focusProblem(issues);return}
    const { name, tagline, description, team, url, launchDate, country, categoryId, photo, photoUpload } = fields
    onSave(action, { name: name?.trim(), tagline, description, team, url: url?.trim(), launchDate, country: country?.trim(), categoryId, photo: photo?.trim(), ...(photoUpload?{photoUpload}:{}) })
  }
  return <form ref={formRef} className={`profile-form ${styles.submissionForm}`} onSubmit={save} noValidate aria-busy={busy||photoBusy}>
    <h3>{item ? t.edit : t.add}</h3>
    {item?.reviewNote && <div className={styles.submissionFeedback}><strong>{t.reviewNote}</strong><p>{item.reviewNote}</p></div>}
    {attempt&&Object.keys(shownErrors).length>0&&<p role="alert" className={styles.validationMessage}>{t.fixFields}</p>}
    <fieldset className={styles.submissionFields} disabled={busy}>
    <div className="form-grid">
      <label className="field">{t.name}<input ref={nameRef} aria-label={t.name} aria-required="true" {...fieldProps('name')} value={fields.name ?? ''} maxLength={200} onChange={event => update('name', event.target.value)} />{errorFor('name')}</label>
      <label className="field">{t.website}<input aria-label={t.website} aria-required="true" {...fieldProps('url')} type="url" inputMode="url" placeholder="https://" value={fields.url ?? ''} onChange={event => update('url', event.target.value)} />{errorFor('url')}</label>
      <label className="field">{t.date}<input aria-label={t.date} aria-required="true" {...fieldProps('launchDate')} type="date" value={fields.launchDate ?? ''} onChange={event => update('launchDate', event.target.value)} />{errorFor('launchDate')}</label>
      <label className="field">{common.country}<input value={fields.country ?? ''} maxLength={100} onChange={event => update('country', event.target.value)} /></label>
      <label className="field">{common.topics}<select value={fields.categoryId ?? ''} onChange={event => update('categoryId', event.target.value)}>
        <option value="">{common.allTopics}</option>
        {categories.map(category => <option key={category.id} value={category.id}>{localize(category.name, locale)}</option>)}
      </select></label>
      <div className={`field ${styles.launchPhoto}`}>
        <span>{t.image}</span>
        {preview&&<img className={styles.launchPhotoPreview} src={preview} alt={t.image}/>}
        <div className={styles.launchPhotoActions}>
          <button type="button" className="button button-outline" disabled={photoBusy} onClick={()=>photoInput.current?.click()}><ImagePlus size={16} aria-hidden="true"/>{hasPhoto?t.replaceImage:t.chooseImage}</button>
          {hasPhoto&&<button type="button" className="button button-outline" aria-label={t.removeImage} title={t.removeImage} disabled={photoBusy} onClick={removePhoto}><X size={16} aria-hidden="true"/></button>}
        </div>
        <input ref={photoInput} type="file" data-testid="launch-photo-file" aria-label={t.chooseImage} accept={profileImageAccept} onChange={event=>void selectPhoto(event)} hidden disabled={photoBusy}/>
        {photoBusy?<small role="status">{t.imageLoading}</small>:photoError?<small role="alert" className={styles.fieldError}>{photoError}</small>:<small className={styles.photoHint}>{t.imageHint}</small>}
        {!linkOpen?<button type="button" className={styles.photoLinkToggle} onClick={()=>setLinkOpen(true)} disabled={photoBusy}>{t.imageLink}</button>:<label className={styles.photoLinkField}>{t.photo}<input aria-label={t.photo} {...fieldProps('photo')} type="url" inputMode="url" value={preview?'':fields.photo??''} placeholder="https://" onChange={event=>{setFields(current=>({...current,photo:event.target.value,photoUpload:undefined}));setPhotoError('')}}/>{errorFor('photo')}</label>}
      </div>
    </div>
    <label className="field">{common.language}<select value={language} onChange={event => setLanguage(event.target.value as Locale)}>
      <option value="ru">Русский</option><option value="kk">Қазақша</option><option value="en">English</option>
    </select></label>
    <p className={styles.submissionHint}>{t.translationHint}</p>
    {launchTextFields.map(key => <label key={key} className="field">{t[key]}
      <textarea aria-label={t[key]} {...fieldProps(key)} rows={key === 'tagline' ? 2 : 4} maxLength={20000} value={fields[key]?.[language] ?? ''}
        onChange={event => update(key, { ...(fields[key] ?? emptyText), [language]: event.target.value })} />
      {errorFor(key)}
    </label>)}
    </fieldset>
    <div className="form-actions">
      <button type="submit" value="save" className="button button-outline" disabled={busy||photoBusy}>{t.save}</button>
      <button type="submit" value="submit" className="button button-accent" disabled={busy||photoBusy}>{busy ? common.saving : t.submit}</button>
      <button type="button" className="button button-outline" onClick={onClose} disabled={busy}>{common.close}</button>
    </div>
  </form>
}

export function LaunchSubmissions({ locale, categories, openRequest }: { locale: Locale; categories: Category[]; openRequest?: number }) {
  const { request, demo } = useAuth()
  const t = submissionCopy[locale], common = copy[locale]
  const [items, setItems] = useState<LaunchSubmission[]>()
  const [editing, setEditing] = useState<LaunchSubmission | null | undefined>()
  const [validateOnOpen,setValidateOnOpen]=useState(false)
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
    setValidateOnOpen(false)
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
      if(item&&!fields){setValidateOnOpen(true);setEditing(item)}
      else setError(t.incomplete)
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
      setError(error instanceof LaunchPhotoNotSaved?t.imageSaveError:stale ? t.conflict : saved ? t.submitFailedAfterSave : common.operationFailed)
      if (saved && stale) setMessage(t.draftSaved)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return <section id="launch-submissions" className={styles.submissions} aria-labelledby="launch-submissions-title">
    <div className={styles.submissionHeading}>
      <h2 id="launch-submissions-title">{t.title}</h2>
      {editing === undefined && (openRequest === undefined || !!items?.length) && <button className="button button-accent" onClick={() => { setValidateOnOpen(false);setEditing(null); clearFeedback() }} disabled={!items || busy}>{t.add}</button>}
    </div>
    <p className={styles.submissionHint}>{t.reviewIntro}</p>
    {editing !== undefined && <SubmissionForm item={editing} locale={locale} categories={categories} busy={busy}
      openRequest={openRequest ?? 0} validateOnOpen={validateOnOpen}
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
        <button type="button" className="button button-outline" disabled={busy || editing !== undefined} onClick={() => { setValidateOnOpen(false);setEditing(item); clearFeedback() }}>{t.edit}</button>
        <button type="button" className="button button-accent" disabled={busy || editing !== undefined} onClick={() => void mutate('submit', item)}>{t.submit}</button>
      </div>}
      {item.launchSlug && <Link className="button button-outline" href={localePath(locale, `/launches/${item.launchSlug}`)}>{t.open}</Link>}
    </article>)}
  </section>
}

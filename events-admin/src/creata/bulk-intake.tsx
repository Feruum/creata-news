import { CategorySelectOptions } from './category-checks'
import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type ReactNode, type AriaAttributes } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useBlocker } from '@tanstack/react-router'
import { adminDemo } from './demo'
import { ArrowRight, Check, FileText, Image, Link2, Plus, RefreshCw, Trash2, UploadCloud } from 'lucide-react'
import { encodeHtmlArticleBody, htmlArticleSource, type Article, type Locale, type Media } from '@creata/contracts'
import { useAdmin, useCategories } from './hooks'
import { localized } from './domain'
import { Button, ErrorPanel, ExternalLink, Field } from './ui'
import {
  MAX_BATCH_ITEMS, MAX_BATCH_FILE_BYTES, MAX_BODY_BYTES, type BatchItem, type DraftItem, type IntakeNotice,
  classifyBatchFile, documentIssue, executeBatch, normalizePhoto, readBatchDocument, stageIntakeInputs,
} from './bulk-intake-model'
import './bulk-intake.css'

const copy = {
  ru: {
    title: 'Добавить материалы', intro: 'Ссылки — в Hermes, готовые тексты и документы — сразу в черновики.',
    links: 'Ссылки', text: 'Готовый текст', urls: 'Ссылки для Hermes', urlsHint: 'По одной ссылке на строку', paste: 'Вставить текст', pasteHint: 'Первую строку предложим как заголовок; весь текст останется в черновике.',
    addLinks: 'В очередь', addText: 'В очередь', files: 'Выберите или перетащите файлы', formats: 'TXT, MD, DOCX, HTML до 2 МиБ · JPEG, PNG, WebP, GIF до 10 МиБ', demoFormats:'TXT, MD, DOCX, HTML · JPEG, PNG, WebP, GIF до 2 МиБ в демоверсии',
    pick: 'Выбрать файлы', reading: 'Читаем файлы…', lang: 'Язык материала', category: 'Рубрика', defaults: 'Для новых материалов', layer: 'Слой',
    queue: 'Очередь добавления', empty: 'Добавьте ссылку, текст или файл, чтобы собрать пакет.', drafts: 'Готовые тексты', photos: 'Фотографии', sourceUrl: 'Ссылка на первоисточник (необязательно)', cover: 'Обложка', noCover: 'Без обложки', library: 'В медиатеку', assigned: 'Обложка для', editText: 'Посмотреть и изменить текст',
    pending: 'В пакете', running: 'Добавляем…', failed: 'Требует внимания', doneLink: 'Передано Hermes', doneDraft: 'Черновик создан', donePhoto: 'Фото загружено',
    attention: 'Требуют внимания:', reviewIssue: 'К первой проблеме',
    submit: 'Добавить материалы', submitting: 'Добавляем материалы…', clearDone: 'Убрать завершённые', open: 'Открыть черновик', remove: 'Убрать', local: 'Очередь и файлы хранятся только на этой странице до отправки.', discardQueue:'Неотправленные материалы будут потеряны. Выйти со страницы?', waitQueue:'Дождитесь завершения добавления материалов, прежде чем выйти со страницы.',
    attempted:'Запрос уже был отправлен. Повторите его без изменений, чтобы получить тот же черновик.', discardAttempt:'Запрос мог быть выполнен. Убрать его из очереди без повторной проверки?', duplicate: 'Повторяющаяся ссылка уже в очереди.', limit: 'До 20 материалов и файлов, суммарно до 40 МиБ.', plain: 'DOCX — текст. HTML — исходный код с собственным оформлением CSS, без скриптов.',
    issues: { invalidUrl:'Введите корректную HTTP(S) ссылку.', missingTitle:'Укажите заголовок.', missingBody:'Добавьте текст.', missingCategory:'Выберите доступную вам рубрику.', missingRights:'Укажите автора и права на фото.', coverNotReady:'Сначала нужно загрузить назначенную обложку.', textTooLong:'Текст превышает 180 КБ.', unsupportedFile:'Неподдерживаемый формат файла.', fileTooLarge:'Файл превышает допустимый размер.', emptyDocument:'В документе нет текста.', unreadableDocument:'Не удалось прочитать документ. Проверьте кодировку HTML или попробуйте TXT или MD.', tooManyItems:'Лимит очереди — 20 элементов.', totalFileSize:'Общий размер файлов превышает 40 МиБ.' },
  },
  kk: {
    title: 'Материалдар қосу', intro: 'Сілтемелерді, дайын мәтіндер мен фотоларды бір кезекке жинаңыз. Hermes тек сілтемелерді өңдейді; құжаттар қолжазба болып сақталады.',
    links: 'Сілтемелер', text: 'Дайын мәтін', urls: 'Hermes сілтемелері', urlsHint: 'Әр жолға бір сілтеме', paste: 'Мәтін енгізу', pasteHint: 'Бірінші жол тақырып ретінде ұсынылады; толық мәтін қолжазбада қалады.',
    addLinks: 'Кезекке қосу', addText: 'Кезекке қосу', files: 'Файлдарды таңдаңыз немесе сүйреп апарыңыз', formats: 'TXT, MD, DOCX, HTML — 2 МиБ дейін · JPEG, PNG, WebP, GIF — 10 МиБ дейін', demoFormats:'TXT, MD, DOCX, HTML · JPEG, PNG, WebP, GIF — демода 2 МиБ дейін',
    pick: 'Файлдар таңдау', reading: 'Файлдар оқылуда…', lang: 'Материал тілі', category: 'Айдар', defaults: 'Жаңа материалдар үшін', layer: 'Қабат',
    queue: 'Қосу кезегі', empty: 'Топтама жасау үшін сілтеме, мәтін немесе файл қосыңыз.', drafts: 'Дайын мәтіндер', photos: 'Фотолар', sourceUrl: 'Дереккөз сілтемесі (міндетті емес)', cover: 'Мұқаба', noCover: 'Мұқабасыз', library: 'Медиатекаға', assigned: 'Мұқаба:', editText: 'Мәтінді қарау және өзгерту',
    pending: 'Топтамада', running: 'Қосылуда…', failed: 'Назар аудару қажет', doneLink: 'Hermes-ке жіберілді', doneDraft: 'Қолжазба жасалды', donePhoto: 'Фото жүктелді',
    attention: 'Назар аудару қажет:', reviewIssue: 'Алғашқы мәселеге өту',
    submit: 'Топтама қосу', submitting: 'Материалдар қосылуда…', clearDone: 'Аяқталғандарды жою', open: 'Қолжазбаны ашу', remove: 'Алып тастау', local: 'Кезек пен файлдар жіберілгенге дейін тек осы бетте сақталады.', discardQueue:'Жіберілмеген материалдар жоғалады. Беттен шығасыз ба?', waitQueue:'Беттен шықпас бұрын материалдардың қосылуын күтіңіз.',
    attempted:'Сұрау жіберілді. Сол қолжазбаны алу үшін өзгертпей қайталаңыз.', discardAttempt:'Сұрау орындалған болуы мүмкін. Қайта тексермей кезектен алып тастау керек пе?', duplicate: 'Бұл сілтеме кезекте бар.', limit: '20 материал мен файлға дейін, жалпы 40 МиБ дейін.', plain: 'DOCX — мәтін. HTML — CSS стилі бар бастапқы код, скрипттерсіз.',
    issues: { invalidUrl:'Дұрыс HTTP(S) сілтемесін енгізіңіз.', missingTitle:'Тақырып енгізіңіз.', missingBody:'Мәтін қосыңыз.', missingCategory:'Қолжетімді айдарды таңдаңыз.', missingRights:'Фото авторы мен құқықтарын көрсетіңіз.', coverNotReady:'Алдымен тағайындалған мұқабаны жүктеңіз.', textTooLong:'Мәтін 180 КБ-тан асады.', unsupportedFile:'Файл пішімі қолдау көрсетпейді.', fileTooLarge:'Файл рұқсат етілген өлшемнен үлкен.', emptyDocument:'Құжатта мәтін жоқ.', unreadableDocument:'Құжат оқылмады. HTML кодтауын тексеріңіз немесе TXT не MD пайдаланыңыз.', tooManyItems:'Кезекте 20 элементке дейін.', totalFileSize:'Файлдардың жалпы көлемі 40 МиБ-тан асады.' },
  },
  en: {
    title: 'Add materials', intro: 'Collect links, prepared copy and photos in one queue. Hermes processes only links; documents are saved as drafts.',
    links: 'Links', text: 'Prepared copy', urls: 'Links for Hermes', urlsHint: 'One link per line', paste: 'Paste copy', pasteHint: 'The first line becomes the suggested headline; the complete text stays in the draft.',
    addLinks: 'Queue', addText: 'Queue', files: 'Choose or drop files here', formats: 'TXT, MD, DOCX, HTML up to 2 MiB · JPEG, PNG, WebP, GIF up to 10 MiB', demoFormats:'TXT, MD, DOCX, HTML · JPEG, PNG, WebP, GIF up to 2 MiB in demo',
    pick: 'Choose files', reading: 'Reading files…', lang: 'Material language', category: 'Category', defaults: 'For new materials', layer: 'Layer',
    queue: 'Intake queue', empty: 'Add a link, paste copy or choose a file to start a batch.', drafts: 'Prepared copy', photos: 'Photos', sourceUrl: 'Source URL (optional)', cover: 'Cover image', noCover: 'No cover', library: 'Media library only', assigned: 'Cover for', editText: 'Review and edit copy',
    pending: 'Staged', running: 'Adding…', failed: 'Needs attention', doneLink: 'Sent to Hermes', doneDraft: 'Draft created', donePhoto: 'Photo uploaded',
    attention: 'Needs attention:', reviewIssue: 'Go to first issue',
    submit: 'Add materials', submitting: 'Adding materials…', clearDone: 'Clear completed', open: 'Open draft', remove: 'Remove', local: 'The queue and files stay on this page only until submitted.', discardQueue:'Unsubmitted materials will be lost. Leave this page?', waitQueue:'Wait for the batch to finish before leaving this page.',
    attempted:'The request has been sent. Retry it unchanged to retrieve the same draft.', discardAttempt:'The request may have completed. Remove it without checking again?', duplicate: 'That link is already in the queue.', limit: 'Up to 20 materials and files, 40 MiB combined.', plain: 'DOCX imports text. HTML preserves the source and its CSS layout, without scripts.',
    issues: { invalidUrl:'Enter a valid HTTP(S) URL.', missingTitle:'Enter a headline.', missingBody:'Add copy.', missingCategory:'Choose a category you can edit.', missingRights:'Add photo credit and usage rights.', coverNotReady:'Upload the assigned cover first.', textTooLong:'The text exceeds 180 KB.', unsupportedFile:'Unsupported file format.', fileTooLarge:'The file exceeds the size limit.', emptyDocument:'The document contains no text.', unreadableDocument:'Could not read this document. Check the HTML encoding or try TXT or MD.', tooManyItems:'The queue is limited to 20 items.', totalFileSize:'The combined files exceed 40 MiB.' },
  },
} as const
type Notice = IntakeNotice
const uuid = () => crypto.randomUUID()
const locales = ['ru', 'kk', 'en'] as const

function PhotoThumb({file}: {file: File}) {
  const [url,setUrl] = useState('')
  useEffect(()=>{
    const preview=URL.createObjectURL(file)
    setUrl(preview)
    return ()=>URL.revokeObjectURL(preview)
  },[file])
  return url?<img className='bulk-photo-thumb' src={url} alt=''/>:null
}

export function BulkIntake({onOpenArticle,autoOpenSingle=false,onBusyChange,children}: {onOpenArticle: (id: string) => void;autoOpenSingle?:boolean;onBusyChange?:(busy:boolean)=>void;children?:ReactNode}) {
  const { api, locale, session, t } = useAdmin()
  const c = copy[locale]
  const client = useQueryClient()
  const categoriesQuery = useCategories()
  const user = session?.user
  const categories = (categoriesQuery.data?.items ?? []).filter(category => user?.roles.includes('chief_editor') || user?.roles.includes('author') || user?.roles.includes('editor') && user.verticals.includes(category.id))
  const categoryIds = new Set(categories.map(category => category.id))
  const [language, setLanguage] = useState<Locale>(locale)
  const [categoryId, setCategoryId] = useState('')
  const selectedCategory = categoryIds.has(categoryId) ? categoryId : categories.length === 1 ? categories[0].id : ''
  const [layer, setLayer] = useState<Article['layer']>('world')
  const [mode, setMode] = useState<'links'|'text'>('links')
  const [links, setLinks] = useState('')
  const [text, setText] = useState('')
  const [items, setItems] = useState<BatchItem[]>([])
  const [notices, setNotices] = useState<Notice[]>([])
  const [busy, setBusy] = useState(false)
  const [reading, setReading] = useState(false)
  const [over, setOver] = useState(false)
  const lock = useRef(false)
  const picker = useRef<HTMLInputElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const focusProblem = useRef(false)
  const disabled = busy || reading
  useEffect(() => { onBusyChange?.(disabled) }, [disabled, onBusyChange])
  const unfinished = items.filter(item => item.state !== 'done').length
  const completed = items.length - unfinished
  const attentionCount = items.filter(item => item.state === 'failed').length + notices.length
  const photos = items.filter(item => item.kind === 'photo')
  const drafts = items.filter(item => item.kind === 'draft')
  const linkItems = items.filter(item => item.kind === 'link')
  const hasLocal = !!unfinished || !!links.trim() || !!text.trim()
  const goToFirstIssue = () => {
    const row = content.current?.querySelector('[data-state="failed"]')
    const field = row?.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled)')
    // Inline copy and source URL editors live inside a native disclosure.
    const disclosure = field?.closest('details')
    if (disclosure) disclosure.open = true
    const target = field ?? row?.querySelector<HTMLElement>('[data-testid="bulk-retry"]:not(:disabled)') ?? content.current?.querySelector<HTMLElement>('.bulk-notices')
    target?.focus()
  }
  useEffect(() => {
    if (!disabled && focusProblem.current) {
      focusProblem.current = false
      goToFirstIssue()
    }
  }, [disabled, items, notices])
  useBlocker({
    disabled:!hasLocal && !disabled,
    enableBeforeUnload:hasLocal || disabled,
    shouldBlockFn:({current,next})=>{
      if(current.pathname.replace(/\/$/,'')===next.pathname.replace(/\/$/,''))return false
      if(lock.current){window.alert(c.waitQueue);return true}
      return hasLocal&&!window.confirm(c.discardQueue)
    },
  })

  const makeDraft = (label: string, content: { title: string; body: string }, fileBytes?: number): DraftItem => ({
    kind: 'draft', id: uuid(), state: 'pending', label, ...content, locale: language,
    categoryId: selectedCategory, layer, sourceUrl: '', fileBytes,
  })

  const stage = (includeLinks: boolean, includeText: boolean) => {
    const result=stageIntakeInputs(items,includeLinks?links:'',includeText?text:'',{locale:language,categoryId:selectedCategory,layer,textLabel:c.text},uuid)
    setItems(result.items)
    if(includeLinks)setLinks(result.links)
    if(includeText)setText(result.text)
    if(result.notices.length)focusProblem.current = true
    setNotices(result.notices)
    return result.items
  }
  const addLinks=()=>{if(!lock.current)stage(true,false)}
  const addText=()=>{if(!lock.current)stage(false,true)}

  const addFiles = async (files: File[]) => {
    if (lock.current || !files.length) return
    lock.current = true; setReading(true); setOver(false)
    const errors: Notice[] = [], next = [...items]
    let total = items.reduce((sum, item) => sum + (item.kind==='photo'?item.file.size:item.kind==='draft'?item.fileBytes??0:0), 0)
    try {
      for (const file of files) {
        if (next.length >= MAX_BATCH_ITEMS) { errors.push({name:file.name,issue:'tooManyItems'}); continue }
        const kind = classifyBatchFile(file, adminDemo?2*1024*1024:undefined)
        if (kind !== 'document' && kind !== 'photo') { errors.push({name:file.name,issue:kind}); continue }
        if (total + file.size > MAX_BATCH_FILE_BYTES) { errors.push({name:file.name,issue:'totalFileSize'}); continue }
        total += file.size
        if (kind === 'photo') {
          next.push({kind:'photo', id:uuid(), state:'pending', file:normalizePhoto(file), credit:'', rights:'', caption:''})
        } else {
          try {
            const content = await readBatchDocument(file)
            const issue = documentIssue(content.body)
            if (issue) errors.push({name:file.name,issue})
            else next.push(makeDraft(file.name, content, file.size))
          } catch { errors.push({name:file.name,issue:'unreadableDocument'}) }
        }
      }
      if(errors.length)focusProblem.current=true
      setItems(next); setNotices(errors)
    } finally { lock.current=false; setReading(false) }
  }
  const onFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    void addFiles(files)
  }
  const onDrop = (event: DragEvent) => {
    event.preventDefault(); setOver(false)
    void addFiles(Array.from(event.dataTransfer.files))
  }
  const patch = (item: BatchItem, values: object) => {
    if (lock.current || item.state === 'done' || item.kind==='draft' && item.attempted) return
    setItems(previous => previous.map(row => row.id === item.id ? {...row, ...values, state:row.state==='failed'?'failed':'pending', issue:undefined, error:undefined} as BatchItem : row))
  }
  const remove = (id: string) => {
    if (lock.current) return
    const item=items.find(row=>row.id===id)
    if(item?.kind==='draft' && item.attempted && !window.confirm(c.discardAttempt))return
    setItems(previous => previous.filter(item => item.id !== id).map(item => item.kind === 'draft' && item.coverId === id ? {...item, coverId:undefined, state:'pending', issue:undefined, error:undefined} : item))
  }
  const clearDone = () => {
    if (lock.current) return
    setItems(previous => {
      const retainedCovers = new Set(previous.filter((row): row is DraftItem=>row.kind==='draft'&&row.state!=='done').map(row=>row.coverId))
      return previous.filter(row => row.state !== 'done' || row.kind === 'photo' && retainedCovers.has(row.id))
    })
  }
  const submit = async (onlyId?: string) => {
    if (lock.current) return
    const directPaste=autoOpenSingle&&!onlyId&&!!text.trim()&&!links.trim()&&!items.some(item=>item.state!=='done')
    const staged=onlyId?items:stage(true,true)
    const directDraftId=directPaste&&staged.length===items.length+1?staged.at(-1)?.id:undefined
    if(!staged.some(item=>item.state!=='done'))return
    lock.current = true; setBusy(true)
    try {
      const result = await executeBatch(staged, {
        collect: async item => {
          await api('/admin/bank/collect',{method:'POST',body:JSON.stringify({url:item.url,locale:item.locale,topics:[]})})
          void client.invalidateQueries({queryKey:['bank-submissions']})
          void client.invalidateQueries({queryKey:['bank']})
        },
        upload: async item => {
          const body=new FormData()
          body.set('file',item.file); body.set('credit',item.credit.trim()); body.set('rights',item.rights.trim()); body.set('caption',item.caption.trim())
          const media=await api<Media>('/admin/media',{method:'POST',body})
          void client.invalidateQueries({queryKey:['media-library']})
          return media
        },
        create: async payload => {
          const article=await api<Article>('/admin/articles',{method:'POST',body:JSON.stringify(payload)})
          void client.invalidateQueries({queryKey:['articles']})
          return article
        },
      }, categoryIds, setItems, onlyId)
      setItems(result)
      if(result.some(item=>item.state==='failed'))focusProblem.current=true
      void client.invalidateQueries({queryKey:['articles']})
      void client.invalidateQueries({queryKey:['bank-submissions']})
      const directDraft=result.find(item=>item.id===directDraftId&&item.kind==='draft')
      if(directDraft?.kind==='draft'&&directDraft.state==='done'&&directDraft.articleId)onOpenArticle(directDraft.articleId)
    } finally { lock.current=false; setBusy(false) }
  }
  const languageSelect = (value: Locale, onChange: (v: Locale)=>void, disabledSelect: boolean) => <select value={value} disabled={disabledSelect} onChange={e=>onChange(e.target.value as Locale)}>{locales.map(l=><option value={l} key={l}>{l==='kk'?'ҚАЗ':l.toUpperCase()}</option>)}</select>
  const categorySelect = (value: string, onChange: (v:string)=>void, disabledSelect: boolean, errorProps?:AriaAttributes) => <select value={categoryIds.has(value)?value:''} disabled={disabledSelect} {...errorProps} onChange={e=>onChange(e.target.value)}><option value=''>{t('select')}</option><CategorySelectOptions items={categories}/></select>
  const chooseCategory=(value:string)=>{setCategoryId(value);if(categoryIds.has(value))setItems(previous=>previous.map(item=>item.kind==='draft'&&item.state!=='done'&&!item.attempted&&!categoryIds.has(item.categoryId)?{...item,categoryId:value,issue:item.issue==='missingCategory'?undefined:item.issue}:item))}
  const layerSelect = (value: Article['layer'], onChange: (v:Article['layer'])=>void, disabledSelect:boolean) => <select value={value} disabled={disabledSelect} onChange={e=>onChange(e.target.value as Article['layer'])}><option value='world'>{t('world')}</option><option value='eco'>{t('eco')}</option></select>
  const stateLabel = (item:BatchItem) => item.state==='pending'?c.pending:item.state==='running'?c.running:item.state==='failed'?c.failed:item.kind==='link'?c.doneLink:item.kind==='photo'?c.donePhoto:c.doneDraft
  const status = (item:BatchItem) => <span className='bulk-status' data-status={item.state}>{item.state==='done'?<Check size={14} aria-hidden='true'/>:<span className='bulk-status-dot' aria-hidden='true'/>}{stateLabel(item)}</span>
  const actions = (item:BatchItem) => <div className='bulk-item-actions'>
    {item.kind==='draft' && item.articleId && item.state==='done' && <Button type='button' variant='secondary' className='small' data-testid='bulk-open-article' onClick={()=>onOpenArticle(item.articleId!)}>{c.open}<ArrowRight size={14}/></Button>}
    {item.state==='failed' && <Button type='button' variant='secondary' className='small' data-testid='bulk-retry' disabled={disabled} onClick={()=>void submit(item.id)}><RefreshCw size={13}/>{t('retry')}</Button>}
    {item.state!=='done' && <Button type='button' variant='ghost' className='small' aria-label={c.remove} disabled={disabled} onClick={()=>remove(item.id)}><Trash2 size={14}/></Button>}
  </div>
  const issueId = (item:BatchItem) => `bulk-issue-${item.id}`
  const fieldError = (item:BatchItem, invalid:boolean):AriaAttributes => invalid && item.issue ? { 'aria-invalid': true, 'aria-describedby': issueId(item) } : {}
  const errors = (item:BatchItem) => <>{item.issue && <p id={issueId(item)} className='bulk-error' role='alert'>{c.issues[item.issue]}</p>}{item.error!==undefined && <ErrorPanel error={item.error}/>}</>
  return <section className='bulk-intake modal-form' aria-label={c.title} data-testid='bulk-intake'>
    <div ref={content} className='modal-fields bulk-content'>
      <div className='bulk-intake-heading'><p>{c.intro}</p><span className='bulk-limit'>{c.limit}</span></div>
      <div className='bulk-composer'>
        <div className='bulk-paste'>
          <div className='bulk-entry-tabs' role='group' aria-label={c.queue}>
            <button type='button' data-testid='bulk-links-tab' aria-pressed={mode==='links'} disabled={disabled} onClick={()=>setMode('links')}><Link2 size={15}/>{c.links}</button>
            <button type='button' data-testid='bulk-text-tab' aria-pressed={mode==='text'} disabled={disabled} onClick={()=>setMode('text')}><FileText size={15}/>{c.text}</button>
          </div>
          {mode==='links'?<div className='bulk-paste-content'>
            <Field label={c.urls} hint={c.urlsHint}><textarea data-testid='bulk-url-input' value={links} maxLength={40_000} disabled={disabled} rows={4} onChange={e=>setLinks(e.target.value)} placeholder={'https://…\nhttps://…'}/></Field>
            <Button type='button' variant='secondary' data-testid='bulk-add-links' disabled={disabled||!links.trim()} onClick={addLinks}><Plus size={14}/>{c.addLinks}</Button>
          </div>:<div className='bulk-paste-content'>
            <Field label={c.paste} hint={c.pasteHint}><textarea data-testid='bulk-text-input' value={text} maxLength={MAX_BODY_BYTES} disabled={disabled} rows={4} onChange={e=>setText(e.target.value)}/></Field>
            <Button type='button' variant='secondary' data-testid='bulk-add-text' disabled={disabled||!text.trim()} onClick={addText}><Plus size={14}/>{c.addText}</Button>
          </div>}
        </div>
        <div className='bulk-drop' data-over={over} data-testid='bulk-drop' onDragOver={e=>{e.preventDefault();if(!disabled)setOver(true)}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setOver(false)}} onDrop={onDrop}>
          <UploadCloud size={25} aria-hidden='true'/><strong>{c.files}</strong><p>{adminDemo?c.demoFormats:c.formats}</p>
          <input ref={picker} type='file' hidden multiple accept='.txt,.md,.docx,.html,.htm,text/html,image/jpeg,image/png,image/webp,image/gif' data-testid='bulk-files' onChange={onFiles} disabled={disabled}/>
          <Button type='button' variant='secondary' disabled={disabled} onClick={()=>picker.current?.click()}>{reading?c.reading:c.pick}</Button><small>{c.plain}</small>
        </div>
      </div>
      <div className='bulk-defaults' aria-label={c.defaults}>
        <Field label={c.lang}>{languageSelect(language,setLanguage,disabled)}</Field>
        <Field label={c.category}>{categorySelect(selectedCategory,chooseCategory,disabled)}</Field>
        <Field label={c.layer}>{layerSelect(layer,setLayer,disabled)}</Field>
      </div>
      <p className='bulk-local-note'>{c.local}</p>
      {!!notices.length && <ul className='bulk-notices' role='status' tabIndex={-1}>{notices.map((notice,index)=><li key={index}><strong>{notice.name}</strong> — {notice.issue==='duplicate'?c.duplicate:c.issues[notice.issue]}</li>)}</ul>}
      {!!items.length&&<div className='bulk-queue'>
        <div className='bulk-queue-head'><h3>{c.queue} <span className='muted'>{items.length}/{MAX_BATCH_ITEMS}</span></h3>{completed>0&&<Button type='button' variant='ghost' className='small' disabled={disabled} onClick={clearDone}>{c.clearDone}</Button>}</div>
        {!!linkItems.length&&<div className='bulk-group'><h4><Link2 size={15}/>{c.links} <span>{linkItems.length}</span></h4>
          <ul>{linkItems.map(item=><li key={item.id} className='bulk-item bulk-link' data-testid='bulk-item' data-kind='link' data-state={item.state}>
            <div className='bulk-link-line'><ExternalLink href={item.url}>{item.url}</ExternalLink><div className='bulk-link-language'><Field label={c.lang}>{languageSelect(item.locale,value=>patch(item,{locale:value}),disabled||item.state==='done')}</Field></div>{status(item)}{actions(item)}</div>{errors(item)}
          </li>)}</ul>
        </div>}
        {!!drafts.length&&<div className='bulk-group'><h4><FileText size={15}/>{c.drafts} <span>{drafts.length}</span></h4>
          <ul>{drafts.map(item=>{
            const readOnly=disabled||item.state==='done'||!!item.attempted
            const html=htmlArticleSource(item.body)
            const taken=new Set(drafts.filter(row=>row.id!==item.id).map(row=>row.coverId))
            return <li key={item.id} className='bulk-item bulk-draft' data-testid='bulk-item' data-kind='draft' data-state={item.state}>
              <div className='bulk-item-head'><span className='bulk-file-name'>{item.label}</span>{status(item)}{actions(item)}</div>
              {item.state==='done'?<strong className='bulk-draft-title'>{item.title}</strong>:<>
                <div className='bulk-draft-main'>
                  <Field label={t('title')} className='bulk-draft-headline'><input data-testid='bulk-draft-title' value={item.title} maxLength={2000} required disabled={readOnly} {...fieldError(item,item.issue==='missingTitle')} onChange={e=>patch(item,{title:e.target.value})}/></Field>
                  {!categoryIds.has(item.categoryId)&&<Field label={c.category}>{categorySelect(item.categoryId,value=>patch(item,{categoryId:value}),readOnly,fieldError(item,item.issue==='missingCategory'))}</Field>}
                  <Field label={c.cover}><select data-testid='bulk-cover' value={item.coverId??''} disabled={readOnly} {...fieldError(item,item.issue==='coverNotReady')} onChange={e=>patch(item,{coverId:e.target.value||undefined})}><option value=''>{c.noCover}</option>{photos.filter(photo=>!taken.has(photo.id)).map(photo=><option key={photo.id} value={photo.id}>{photo.file.name}</option>)}</select></Field>
                </div>
                <details className='bulk-copy-details'><summary>{c.editText} <span className='bulk-copy-meta'>{item.locale==='kk'?'ҚАЗ':item.locale.toUpperCase()} · {localized(categories.find(category=>category.id===item.categoryId)?.name,locale)||c.category} · {t(item.layer)}</span></summary>
                  <div className='bulk-draft-fields'>
                    <Field label={c.lang}>{languageSelect(item.locale,value=>patch(item,{locale:value}),readOnly)}</Field>
                    {categoryIds.has(item.categoryId)&&<Field label={c.category}>{categorySelect(item.categoryId,value=>patch(item,{categoryId:value}),readOnly)}</Field>}
                    <Field label={c.layer}>{layerSelect(item.layer,value=>patch(item,{layer:value}),readOnly)}</Field>
                    <Field label={c.sourceUrl} className='bulk-source-url'><input type='url' value={item.sourceUrl} disabled={readOnly} placeholder='https://…' {...fieldError(item,item.issue==='invalidUrl')} onChange={e=>patch(item,{sourceUrl:e.target.value})}/></Field>
                  </div>
                  <textarea aria-label={html===null?t('body'):'HTML'} value={html??item.body} maxLength={MAX_BODY_BYTES} disabled={readOnly} {...fieldError(item,item.issue==='missingBody'||item.issue==='textTooLong'||item.issue==='unreadableDocument')} onChange={e=>patch(item,{body:html===null?e.target.value:encodeHtmlArticleBody(e.target.value)})} rows={6} spellCheck={html===null}/>
                </details>
              </>}{item.attempted&&item.state==='failed'&&<p className='bulk-photo-target'>{c.attempted}</p>}{errors(item)}
            </li>
          })}</ul>
        </div>}
        {!!photos.length&&<div className='bulk-group'><h4><Image size={15}/>{c.photos} <span>{photos.length}</span></h4>
          <ul>{photos.map(item=>{
            const readOnly=disabled||item.state==='done'
            const assigned=drafts.find(draft=>draft.coverId===item.id)
            return <li key={item.id} className='bulk-item bulk-photo' data-testid='bulk-item' data-kind='photo' data-state={item.state}>
              <div className='bulk-item-head'><PhotoThumb file={item.file}/><span className='bulk-file-name'>{item.file.name}</span>{status(item)}{actions(item)}</div>
              <p className='bulk-photo-target'>{assigned?c.assigned+' '+assigned.title:c.library}</p>
              {item.state!=='done'&&<div className='bulk-photo-fields'>
                <Field label={t('credit')}><input data-testid='bulk-photo-credit' value={item.credit} disabled={readOnly} {...fieldError(item,item.issue==='missingRights'&&!item.credit.trim())} onChange={e=>patch(item,{credit:e.target.value})}/></Field>
                <Field label={t('rights')}><input data-testid='bulk-photo-rights' value={item.rights} disabled={readOnly} {...fieldError(item,item.issue==='missingRights'&&!item.rights.trim())} onChange={e=>patch(item,{rights:e.target.value})}/></Field>
                <Field label={t('caption')}><input value={item.caption} disabled={readOnly} onChange={e=>patch(item,{caption:e.target.value})}/></Field>
              </div>}{errors(item)}
            </li>
          })}</ul>
        </div>}
      </div>}
      {children}
    </div>
    <div className='bulk-footer'>
      {!disabled&&attentionCount>0&&<div className='bulk-footer-summary'>
        <p role='status'>{c.attention} {attentionCount}</p>
        <button type='button' className='text-button bulk-first-issue' onClick={goToFirstIssue}>{c.reviewIssue}</button>
      </div>}
      <Button type='button' data-testid='bulk-submit' disabled={disabled||(!unfinished&&!links.trim()&&!text.trim())} onClick={()=>void submit()}>{busy?c.submitting:c.submit}{unfinished>0&&!busy&&!links.trim()&&!text.trim()&&<span> ({unfinished})</span>}<ArrowRight size={16}/></Button>
    </div>
  </section>
}

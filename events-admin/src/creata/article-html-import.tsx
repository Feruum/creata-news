import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { Code2, FileUp } from 'lucide-react'
import { encodeHtmlArticleBody, htmlArticleSource, htmlArticleWithinLimit, prepareHtmlArticle, type Locale } from '@creata/contracts'
import { ArticleHtmlFrame } from '@creata/brand/article-html-frame'
import { useAdmin } from './hooks'
import { Button, Modal } from './ui'
import { classifyBatchFile, isHtmlDocument } from './bulk-intake-model'
import { decodeHtmlDocument } from './html-article-import'
import './article-html-editor.css'

const copy = {
  ru: {
    open: 'HTML-код', title: 'HTML-код статьи', source: 'HTML-код', preview: 'Предпросмотр',
    hint: 'Вставьте HTML с CSS или загрузите готовый файл. Скрипты, внешние стили и виджеты не выполняются.',
    replace: 'HTML заменит только текст статьи. Заголовок, обложка и другие поля сохранятся.',
    choose: 'Загрузить HTML', apply: 'Применить HTML', remove: 'Удалить HTML',
    reading: 'Читаем файл…', fileType: 'Выберите файл .html или .htm.', fileSize: 'Размер файла превышает 2 МиБ.',
    tooLong: 'HTML превышает 200 КБ.', invalid: 'Не удалось прочитать HTML. Проверьте код и кодировку файла.',
    empty: 'Добавьте содержимое статьи в HTML.', stale: 'Текст статьи изменился. Закройте окно и откройте его снова.',
  },
  kk: {
    open: 'HTML коды', title: 'Мақаланың HTML коды', source: 'HTML коды', preview: 'Алдын ала қарау',
    hint: 'CSS бар HTML кодын енгізіңіз немесе дайын файлды жүктеңіз. Скрипттер, сыртқы стильдер мен виджеттер орындалмайды.',
    replace: 'HTML тек мақала мәтінін ауыстырады. Тақырып, мұқаба және басқа өрістер сақталады.',
    choose: 'HTML жүктеу', apply: 'HTML қолдану', remove: 'HTML жою',
    reading: 'Файл оқылуда…', fileType: '.html немесе .htm файлын таңдаңыз.', fileSize: 'Файл өлшемі 2 МиБ-тан асады.',
    tooLong: 'HTML 200 КБ-тан асады.', invalid: 'HTML оқылмады. Код пен файл кодтауын тексеріңіз.',
    empty: 'HTML ішіне мақала мазмұнын қосыңыз.', stale: 'Мақала мәтіні өзгерді. Терезені жауып, қайта ашыңыз.',
  },
  en: {
    open: 'HTML code', title: 'Article HTML', source: 'HTML code', preview: 'Preview',
    hint: 'Paste HTML with CSS or upload a file. Scripts, external stylesheets and widgets are not executed.',
    replace: 'HTML replaces only the article body. The headline, cover and other fields stay the same.',
    choose: 'Upload HTML', apply: 'Apply HTML', remove: 'Remove HTML',
    reading: 'Reading file…', fileType: 'Choose an .html or .htm file.', fileSize: 'The file exceeds 2 MiB.',
    tooLong: 'HTML exceeds 200 KB.', invalid: 'Unable to read the HTML. Check the code and file encoding.',
    empty: 'Add article content to the HTML.', stale: 'The article body has changed. Close and reopen this window.',
  },
} as const

function HtmlImportDialog({ body, language, disabled, onClose, onCommit }: {
  body: string; language: Locale; disabled: boolean; onClose: () => void; onCommit: (value: string) => void
}) {
  const { locale, t } = useAdmin(), w = copy[locale]
  const [baseBody] = useState(body)
  const originalHtml = htmlArticleSource(baseBody)
  const [source, setSource] = useState(originalHtml ?? '')
  const [filename, setFilename] = useState('')
  const [reading, setReading] = useState(false)
  const [fileError, setFileError] = useState('')
  const inputId = useId()
  const picker = useRef<HTMLInputElement>(null)
  const readSequence = useRef(0)
  const stale = body !== baseBody
  const blocked = disabled || stale || reading
  const result = useMemo(() => {
    if (!source.trim()) return 'empty'
    if (!htmlArticleWithinLimit(source)) return 'tooLong'
    try { return prepareHtmlArticle(source, language).hasContent ? 'ready' : 'empty' }
    catch { return 'invalid' }
  }, [source, language])
  const removeHtml = originalHtml !== null && !source.trim()
  const validation = source.trim() && result !== 'ready' ? w[result] : ''
  useEffect(() => () => { readSequence.current++ }, [])

  async function read(file: File) {
    if (blocked) return
    const sequence = ++readSequence.current
    setFileError('')
    if (!isHtmlDocument(file.name)) { setFileError(w.fileType); return }
    if (classifyBatchFile(file) === 'fileTooLarge') { setFileError(w.fileSize); return }
    setReading(true)
    try {
      const code = decodeHtmlDocument(await file.arrayBuffer())
      if (sequence !== readSequence.current) return
      setSource(code)
      setFilename(file.name)
    } catch {
      if (sequence === readSequence.current) setFileError(w.invalid)
    } finally {
      if (sequence === readSequence.current) setReading(false)
    }
  }

  function changeFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) void read(file)
  }
  function drop(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    if (event.dataTransfer.files[0]) void read(event.dataTransfer.files[0])
  }
  function apply() {
    if (blocked) return
    if (removeHtml) onCommit('')
    else if (result === 'ready') onCommit(encodeHtmlArticleBody(source))
  }

  return <Modal title={w.title} onClose={onClose} wide disablePointerDismissal>
    <div className='article-html-editor' onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault() }} onDrop={drop}>
      <p className='article-html-hint'>{w.hint}</p>
      {originalHtml === null && body.trim() && <p className='article-html-hint'>{w.replace}</p>}
      <div className='article-html-toolbar'>
        <label htmlFor={inputId} className='visual-article-field-label'>{w.source}</label>
        <input ref={picker} type='file' hidden accept='.html,.htm,text/html' data-testid='article-html-file' disabled={blocked} onChange={changeFile}/>
        <Button type='button' variant='secondary' className='small' disabled={blocked} onClick={() => picker.current?.click()}><FileUp size={15} aria-hidden='true'/>{w.choose}</Button>
      </div>
      {filename && <p className='article-html-filename'>{filename}</p>}
      <textarea id={inputId} data-testid='article-html-code' className='article-html-code' value={source} disabled={blocked}
        dir='ltr' spellCheck={false} autoCapitalize='off' autoCorrect='off' rows={10}
        placeholder={'<article>\n  <h2>...</h2>\n  <p>...</p>\n</article>'}
        onChange={event => { setSource(event.target.value); setFileError('') }}/>
      {reading && <p role='status' className='article-html-hint'>{w.reading}</p>}
      {result === 'ready' && <div className='article-html-preview' data-testid='article-html-preview'>
        <span className='visual-article-field-label'>{w.preview}</span>
        <div className='article-html-preview-content'>
          <ArticleHtmlFrame source={source} title={w.preview} language={language}/>
        </div>
      </div>}
      {(stale || fileError || validation) && <p className='article-html-error' role='alert'>{stale ? w.stale : fileError || validation}</p>}
      <div className='article-html-actions'>
        <Button type='button' variant='ghost' onClick={onClose}>{t('cancel')}</Button>
        <Button type='button' variant={removeHtml ? 'secondary' : 'primary'} disabled={blocked || (!removeHtml && result !== 'ready')} onClick={apply}>{removeHtml ? w.remove : w.apply}</Button>
      </div>
    </div>
  </Modal>
}

export function ArticleHtmlImport({ value, language, disabled, onImport }: { value: string; language: Locale; disabled: boolean; onImport: (value: string) => void }) {
  const { locale } = useAdmin(), w = copy[locale]
  const [open, setOpen] = useState(false)
  return <>
    <Button type='button' variant='secondary' className='small' disabled={disabled} onClick={() => setOpen(true)}>
      <Code2 size={15} aria-hidden='true'/>{w.open}
    </Button>
    {open && <HtmlImportDialog body={value} language={language} disabled={disabled} onClose={() => setOpen(false)} onCommit={body => {
      onImport(body)
      setOpen(false)
    }}/>}
  </>
}

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowRight, RefreshCw } from 'lucide-react'
import type { Article, BankSubmission, BankSubmissions } from '@creata/contracts'
import { useAdmin } from './hooks'
import { Button, ErrorPanel, ExternalLink } from './ui'
import './quick-intake.css'

const copy = {
  ru: {
    receipts: 'Обработка ссылок',
    open: 'Открыть материал', bank: 'Открыть банк', more: 'Показать все', less: 'Свернуть',
    states: {
      queued: ['В очереди', 'Hermes начнёт сбор, когда освободится обработчик.'],
      running: ['Читаем источник', 'Можно добавлять следующий материал.'],
      failed: ['Не удалось собрать', 'Повторите сбор или откройте исходную ссылку.'],
      not_configured: ['Hermes не настроен', 'Повторите после настройки Hermes.'],
      cancelled: ['Сбор отменён', 'Можно вернуть материал в очередь.'],
      classifying: ['Определяем тему', 'Hermes оценивает материал.'],
      selection_failed: ['Не удалось определить тему', 'Проверьте материал в банке.'],
      ready: ['Можно взять в работу', 'Создайте черновик по этому сюжету.'],
      drafting: ['Подготовка черновика', 'Проверьте этапы Hermes в карточке материала.'],
      draft_failed: ['Черновик не готов', 'Откройте материал, чтобы проверить этапы Hermes или продолжить вручную.'],
      article: ['Материал доступен', 'Откройте редактор, чтобы продолжить.'],
      restricted: ['Нет доступа к материалу', 'Обратитесь к ответственному редактору.'],
      no_result: ['Не найден текст', 'Проверьте ссылку или вставьте готовый текст вручную.'],
      multiple: ['Найдено несколько сюжетов', 'Выберите нужный сюжет в банке.'],
    },
  },
  kk: {
    receipts: 'Сілтемелерді өңдеу',
    open: 'Материалды ашу', bank: 'Банкті ашу', more: 'Барлығын көрсету', less: 'Жию',
    states: {
      queued: ['Кезекте', 'Hermes бос болғанда жинауды бастайды.'],
      running: ['Дереккөз оқылуда', 'Келесі материалды қоса аласыз.'],
      failed: ['Жинау сәтсіз', 'Қайталап көріңіз немесе бастапқы сілтемені ашыңыз.'],
      not_configured: ['Hermes бапталмаған', 'Hermes бапталған соң қайталаңыз.'],
      cancelled: ['Жинау тоқтатылды', 'Материалды кезекке қайтара аласыз.'],
      classifying: ['Тақырып анықталуда', 'Hermes материалды бағалап жатыр.'],
      selection_failed: ['Тақырып анықталмады', 'Материалды жаңалықтар банкінен тексеріңіз.'],
      ready: ['Жұмысқа алуға болады', 'Осы оқиға бойынша қолжазба жасаңыз.'],
      drafting: ['Қолжазба дайындалуда', 'Материал карточкасынан Hermes кезеңдерін қараңыз.'],
      draft_failed: ['Қолжазба дайын емес', 'Hermes кезеңдерін тексеру немесе қолмен жалғастыру үшін материалды ашыңыз.'],
      article: ['Материал қолжетімді', 'Жалғастыру үшін редакторды ашыңыз.'],
      restricted: ['Материалға қолжетімділік жоқ', 'Жауапты редакторға хабарласыңыз.'],
      no_result: ['Мәтін табылмады', 'Сілтемені тексеріңіз немесе мәтінді қолмен енгізіңіз.'],
      multiple: ['Бірнеше оқиға табылды', 'Банктен қажетті оқиғаны таңдаңыз.'],
    },
  },
  en: {
    receipts: 'Link processing',
    open: 'Open article', bank: 'Open news bank', more: 'Show all', less: 'Show less',
    states: {
      queued: ['Queued', 'Hermes will collect the source when a worker is available.'],
      running: ['Reading the source', 'You can add another material.'],
      failed: ['Collection failed', 'Retry or open the original link.'],
      not_configured: ['Hermes is not configured', 'Retry after Hermes is configured.'],
      cancelled: ['Collection cancelled', 'You can return the material to the queue.'],
      classifying: ['Choosing a topic', 'Hermes is assessing the material.'],
      selection_failed: ['Topic selection failed', 'Check the material in the news bank.'],
      ready: ['Ready to draft', 'Create a draft from this story.'],
      drafting: ['Draft in preparation', 'Check Hermes progress in the article.'],
      draft_failed: ['Draft not completed', 'Open the article to check Hermes progress or continue manually.'],
      article: ['Article available', 'Open the editor to continue.'],
      restricted: ['No access to this article', 'Contact the responsible editor.'],
      no_result: ['No text found', 'Check the link or paste prepared copy manually.'],
      multiple: ['Multiple stories found', 'Choose the relevant story in the news bank.'],
    },
  },
} as const

const inProgress = new Set<BankSubmission['state']>(['queued', 'running', 'classifying', 'drafting'])

export function QuickIntake({ onOpenArticle }: { onOpenArticle: (id: string) => void }) {
  const { api, locale, session, t, toast } = useAdmin()
  const c = copy[locale]
  const client = useQueryClient()
  const [showAll, setShowAll] = useState(false)
  const queryKey = ['bank-submissions', session?.user?.id] as const
  const submissions = useQuery({
    queryKey,
    queryFn: () => api<BankSubmissions>('/admin/bank/submissions'),
    refetchInterval: query => query.state.data?.items.some(item => inProgress.has(item.state)) ? 5_000 : false,
    refetchOnWindowFocus: true,
  })
  const refresh = () => {
    void client.invalidateQueries({ queryKey })
    void client.invalidateQueries({ queryKey: ['bank'] })
    void client.invalidateQueries({ queryKey: ['articles'] })
  }
  const retry = useMutation({
    mutationFn: (id: string) => api<BankSubmission>(`/admin/bank/submissions/${encodeURIComponent(id)}/retry`, { method: 'POST' }),
    onSuccess: () => { refresh(); toast(t('sourceQueued')) },
  })
  const draft = useMutation({
    mutationFn: (storyId: string) => api<Article>(`/admin/bank/${encodeURIComponent(storyId)}/draft`, { method: 'POST' }),
    onSuccess: article => { refresh(); onOpenArticle(article.id) },
    onError: refresh,
  })
  const items = submissions.data?.items ?? []
  if(!items.length&&!submissions.isPending&&!submissions.error)return null
  return <section className='panel quick-intake' aria-labelledby='quick-intake-receipts-title' data-testid='editorial-quick-intake'>
    <div className='quick-intake-receipts'>
      <div className='quick-intake-receipt-heading'><h3 id='quick-intake-receipts-title'>{c.receipts}{items.length ? <span className='count-inline muted'> {items.length}</span> : null}</h3><Button type='button' variant='ghost' className='small' aria-label={t('refresh')} onClick={() => void submissions.refetch()} disabled={submissions.isFetching}><RefreshCw size={14} aria-hidden='true'/>{t('refresh')}</Button></div>
      {submissions.error ? <ErrorPanel error={submissions.error} retry={() => void submissions.refetch()}/> : submissions.isPending ? <p className='muted' role='status'>{t('loading')}</p> :
        <ul className='quick-intake-list'>{(showAll ? items : items.slice(0, 5)).map(item => {
          const [label, help] = c.states[item.state] ?? [t('status'), t('refresh')]
          return <li key={item.id} data-testid='intake-receipt' className='quick-intake-receipt' data-state={item.state}>
            <div className='quick-intake-receipt-source'>{item.title && <strong>{item.title}</strong>}<ExternalLink href={item.url}>{item.url}</ExternalLink></div>
            <div className='quick-intake-receipt-state'><span className='quick-intake-status'><span aria-hidden='true'/>{label}</span><small>{help}</small></div>
            <div className='quick-intake-receipt-action'>
              {item.canRetry && <Button type='button' variant='secondary' className='small' disabled={retry.isPending} onClick={() => retry.mutate(item.id)}><RefreshCw size={13} aria-hidden='true'/>{t('retry')}</Button>}
              {item.state === 'ready' && item.storyId && <Button type='button' className='small' disabled={draft.isPending} onClick={() => draft.mutate(item.storyId!)}>{t('createDraft')}<ArrowRight size={14} aria-hidden='true'/></Button>}
              {item.articleId && (item.format!=='graphic'?<Button type='button' variant='secondary' className='small' onClick={()=>onOpenArticle(item.articleId!)}>{c.open}<ArrowRight size={14} aria-hidden='true'/></Button>:<Link className='button secondary small' to={`/${item.format === 'graphic' ? 'charts' : 'articles'}/${encodeURIComponent(item.articleId)}`}>{c.open}<ArrowRight size={14} aria-hidden='true'/></Link>)}
              {['multiple', 'selection_failed'].includes(item.state) && <Link className='button secondary small' to='/bank'>{c.bank}<ArrowRight size={14} aria-hidden='true'/></Link>}
            </div>
          </li>
        })}</ul>}
      {retry.error && <ErrorPanel error={retry.error}/>}{draft.error && <ErrorPanel error={draft.error}/>}
      {items.length > 5 && <Button type='button' variant='ghost' className='small' aria-expanded={showAll} onClick={() => setShowAll(value => !value)}>{showAll ? c.less : c.more}</Button>}
    </div>
  </section>
}

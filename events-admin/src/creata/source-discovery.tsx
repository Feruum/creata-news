import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { schemas } from '@creata/contracts'
import { adminDemo } from './demo'
import { useAdmin } from './hooks'
import { formatDate } from './i18n'
import { Badge, Button, ErrorPanel, ExternalLink, Loading } from './ui'
import './source-discovery.css'

const copy = {
  ru: {
    title: 'Найденные источники', waiting: 'Ожидается первый поиск', next: 'Следующий поиск',
    empty: 'Пока нет новых источников с проверенным RSS.', disabled: 'Автопоиск выключен.',
    demo: 'Автопоиск доступен в рабочем пульте Hermes.', accept: 'Подключить RSS', dismiss: 'Отклонить',
    publisher: 'Сайт', feed: 'Лента', sample: 'Пример из ленты', runs: 'Журнал поисков',
  },
  kk: {
    title: 'Табылған дереккөздер', waiting: 'Алғашқы іздеу күтілуде', next: 'Келесі іздеу',
    empty: 'RSS арнасы тексерілген жаңа дереккөздер әзірге жоқ.', disabled: 'Автоіздеу өшірулі.',
    demo: 'Автоіздеу Hermes жұмыс панелінде қолжетімді.', accept: 'RSS қосу', dismiss: 'Қабылдамау',
    publisher: 'Сайт', feed: 'Арна', sample: 'Арнадан мысал', runs: 'Іздеу журналы',
  },
  en: {
    title: 'Discovered sources', waiting: 'Waiting for the first search', next: 'Next search',
    empty: 'No new sources with verified feeds yet.', disabled: 'Automatic discovery is off.',
    demo: 'Automatic discovery is available in the live Hermes console.', accept: 'Connect RSS', dismiss: 'Dismiss',
    publisher: 'Website', feed: 'Feed', sample: 'From the feed', runs: 'Search runs',
  },
} as const

export function SourceDiscovery() {
  const { api, locale, t, toast } = useAdmin()
  const client = useQueryClient()
  const words = copy[locale]
  const query = useQuery({
    queryKey: ['source-discovery'],
    queryFn: () => api<schemas['SourceDiscovery']>('/admin/source-discovery'),
    enabled: !adminDemo,
    refetchInterval: 10_000,
  })
  const choose = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'accept' | 'dismiss' }) =>
      api<schemas['SourceCandidate']>(`/admin/source-discovery/${encodeURIComponent(id)}/${decision}`, { method: 'POST' }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['source-discovery'] }),
        client.invalidateQueries({ queryKey: ['sources'] }),
      ])
      toast(t('saved'))
    },
  })

  const discovery = query.data
  return <section className='panel source-discovery' aria-labelledby='source-discovery-title'>
    <header className='source-discovery-header'>
      <h2 id='source-discovery-title'>{words.title}{discovery?.items.length ? ` (${discovery.items.length})` : ''}</h2>
      {!adminDemo && <Link className='text-button' to='/runs'>{words.runs}</Link>}
    </header>
    {adminDemo && <p className='muted'>{words.demo}</p>}
    {!adminDemo && query.isPending && <Loading/>}
    {query.error && <ErrorPanel error={query.error} retry={() => void query.refetch()}/>}
    {choose.error && <ErrorPanel error={choose.error}/>}
    {discovery && <>
      <div className='source-discovery-status'>
        {discovery.lastRun && <Badge status={discovery.lastRun.status}/>}
        {discovery.enabled
          ? <span>{discovery.nextRunAt ? `${words.next} · ${formatDate(discovery.nextRunAt, locale, true)}` : words.waiting}</span>
          : <span>{words.disabled}</span>}
      </div>
      {discovery.items.length === 0
        ? <p className='muted'>{words.empty}</p>
        : <ul className='source-discovery-list'>
          {discovery.items.map(source => <li key={source.id} className='source-discovery-item'>
            <div>
              <div className='source-discovery-name'>
                <h3>{source.name}</h3>
                <span className='muted'>{source.format.toUpperCase()} · {source.locale === 'kk' ? 'ҚАЗ' : source.locale.toUpperCase()}</span>
              </div>
              <p className='source-discovery-sample'><span className='muted'>{words.sample} · </span>{source.sampleTitle}</p>
              <div className='source-discovery-links'>
                <ExternalLink href={source.publisherUrl}>{words.publisher}</ExternalLink>
                <ExternalLink href={source.feedUrl}>{words.feed}</ExternalLink>
              </div>
            </div>
            <div className='source-actions'>
              <Button className='small' disabled={choose.isPending} onClick={() => choose.mutate({ id: source.id, decision: 'accept' })}>{words.accept}</Button>
              <Button className='small' variant='secondary' disabled={choose.isPending} onClick={() => choose.mutate({ id: source.id, decision: 'dismiss' })}>{words.dismiss}</Button>
            </div>
          </li>)}
        </ul>}
    </>}
  </section>
}

import type { Locale, schemas } from '@creata/contracts'
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/shared/ui/components/table'

const copy={
 ru:{title:'Возвращаемость читателей · WRR',legacy:'Счётчики просмотров и кликов выше относятся к прежней схеме измерения.',notMeasured:'Не измеряется',noSeries:'Период наблюдения ещё не принят. Данных для WRR нет.',week:'Неделя',readers:'Читатели',returning:'Вернувшиеся',rate:'Доля',guest:'Анонимные просмотры',actions:'Действия возможностей'},
 kk:{title:'Оқырмандардың қайтып келуі · WRR',legacy:'Жоғарыдағы қаралым және басу есептегіштері бұрынғы өлшеу схемасына жатады.',notMeasured:'Өлшенбейді',noSeries:'Бақылау кезеңі әлі бекітілмеген. WRR деректері жоқ.',week:'Апта',readers:'Оқырмандар',returning:'Қайтып келгендер',rate:'Үлес',guest:'Анонимді қаралымдар',actions:'Мүмкіндік әрекеттері'},
 en:{title:'Returning readers · WRR',legacy:'The view and click counters above belong to the legacy measurement scheme.',notMeasured:'Not measured',noSeries:'No observation period has been accepted yet. WRR is unavailable.',week:'Week',readers:'Readers',returning:'Returning',rate:'Rate',guest:'Anonymous views',actions:'Opportunity actions'},
} as const
export function ReaderMetricsPanel({value,locale}:{value?:schemas['ReaderMetricsV2'];locale:Locale}){
 if(!value)return null
 const t=copy[locale],display=(number:number|null)=>number===null?t.notMeasured:number.toLocaleString(locale)
 return <section className='panel section-spacing' aria-label={t.title}><h2>{t.title}</h2><p className='panel-description'>{t.legacy}</p>{value.series?<><p className='panel-description'>{value.scopeLabel} · {value.timezone}</p><div className='table-panel'><Table><TableHeader><TableRow>{[t.week,t.readers,t.returning,t.rate,t.guest,t.actions].map(label=><TableHead key={label}>{label}</TableHead>)}</TableRow></TableHeader><TableBody>{value.weeks.map(w=><TableRow key={w.weekStart}><TableCell>{w.weekStart}</TableCell><TableCell>{display(w.uniqueReaders)}</TableCell><TableCell>{display(w.wrrAuth)}</TableCell><TableCell>{w.wrrRate===null?t.notMeasured:new Intl.NumberFormat(locale,{style:'percent',maximumFractionDigits:1}).format(w.wrrRate)}</TableCell><TableCell>{display(w.anonymousViews)}</TableCell><TableCell>{display(w.wauAction)}</TableCell></TableRow>)}</TableBody></Table></div></>:<p className='panel-description'>{t.noSeries}</p>}</section>
}

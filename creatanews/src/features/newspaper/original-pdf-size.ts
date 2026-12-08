import type {Locale} from '@/lib/models'

/** Only HEAD an existing public original location on a known media service. */
export function originalPdfMetadataUrl(href:string|undefined,{apiOrigin,demo=false}:{apiOrigin?:string;demo?:boolean}={}):string|undefined {
  if(!href)return
  if(/^\/newspaper\/issues\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+\.pdf$/i.test(href))return href
  if(demo&&/^\/demo-media\/newspaper\/issues\/[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+\.pdf$/i.test(href))return href
  if(!apiOrigin)return
  try{
    const url=new URL(href)
    if(['http:','https:'].includes(url.protocol)&&url.origin===new URL(apiOrigin).origin&&
      !url.username&&!url.password&&!url.search&&!url.hash&&/^\/media\/imports\/[a-f0-9]{64}\.pdf$/.test(url.pathname))return href
  }catch{}
}

export function originalPdfFilesize(length:string|null,locale:Locale){
  if(!length||!/^\d+$/.test(length))return undefined
  const bytes=Number(length)
  if(!Number.isSafeInteger(bytes)||bytes<=0)return undefined
  const mb=bytes>=1_000_000
  const number=new Intl.NumberFormat(locale,{maximumFractionDigits:1}).format(bytes/(mb?1_000_000:1_000))
  const unit=locale==='en'?(mb?'MB':'KB'):(mb?'МБ':'КБ')
  return `${number}\u00a0${unit}`
}

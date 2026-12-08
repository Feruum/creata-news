'use client'

import {useEffect,useState} from 'react'
import {ArrowUpRight} from 'lucide-react'
import type {Locale} from '@/lib/models'
import {newspaperCopy} from './catalog'
import {originalPdfFilesize} from './original-pdf-size'

export function OriginalPdfLink({href,metadataUrl,locale}:{href:string;metadataUrl?:string;locale:Locale}){
  const [metadata,setMetadata]=useState<{href:string;length:string|null}>()
  useEffect(()=>{
    // Ask only the existing publication-aware public location. Do not fetch
    // arbitrary external or editorial URLs, download the PDF or cache its
    // availability. A failed/hidden HEAD leaves the ordinary link intact.
    if(!metadataUrl)return
    const controller=new AbortController()
    void fetch(metadataUrl,{method:'HEAD',cache:'no-store',credentials:'same-origin',referrerPolicy:'no-referrer',signal:controller.signal})
      .then(response=>{
        if(response.ok&&response.headers.get('content-type')?.toLowerCase().split(';')[0]==='application/pdf'){
          setMetadata({href,length:response.headers.get('content-length')})
        }
      }).catch(()=>{})
    return()=>controller.abort()
  },[href,metadataUrl])
  const size=metadataUrl&&metadata?.href===href?originalPdfFilesize(metadata.length,locale):undefined
  return <a href={href} target='_blank' rel='noopener noreferrer'>{newspaperCopy[locale].pdf}{size&&` · ${size}`}<ArrowUpRight size={16} aria-hidden='true'/></a>
}

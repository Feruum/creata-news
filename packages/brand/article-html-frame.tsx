'use client'

import { useEffect, useMemo, useRef } from 'react'
import { prepareHtmlArticle } from '@creata/contracts'

const unavailable = { ru: 'Не удалось отобразить HTML статьи.', kk: 'Мақаланың HTML коды көрсетілмеді.', en: 'Unable to display the article HTML.' } as const

/** The same independent, script-free document is used in every article view. */
export function ArticleHtmlFrame({ source, title, language }: {
  source: string; title: string; language: 'ru' | 'kk' | 'en'
}) {
  const ref = useRef<HTMLIFrameElement>(null)
  const srcDoc = useMemo(() => {
    try {
      const prepared = prepareHtmlArticle(source, language)
      return prepared.hasContent ? prepared.srcDoc : undefined
    } catch { return undefined }
  }, [source, language])

  useEffect(() => {
    const frame = ref.current
    if (!frame || !srcDoc) return
    let observer: ResizeObserver | undefined
    let animation = 0

    function observeDocument() {
      observer?.disconnect()
      cancelAnimationFrame(animation)
      const doc = frame!.contentDocument
      const body = doc?.body
      if (!doc || !body || doc.URL !== 'about:srcdoc') return
      let lastSize = ''
      const size = () => [frame!.clientWidth, body.offsetHeight, body.scrollHeight, doc.documentElement.scrollHeight].join(':')
      const fit = () => {
        animation = 0
        if (frame!.contentDocument !== doc || size() === lastSize) return
        // Measure at a fixed viewport height to avoid an endless resize loop
        // when the supplied CSS uses viewport-relative heights.
        frame!.style.height = '200px'
        const bounds = body.getBoundingClientRect()
        const height = Math.ceil(Math.max(1, bounds.bottom + (doc.defaultView?.scrollY ?? 0),
          body.scrollHeight + Math.max(0, bounds.top), doc.documentElement.scrollHeight > 200 ? doc.documentElement.scrollHeight : 0))
        frame!.style.height = Math.min(16_000, height + 1) + 'px'
        lastSize = size()
      }
      fit()
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(() => {
          if (!animation) animation = requestAnimationFrame(fit)
        })
        observer.observe(body)
      }
    }

    frame.addEventListener('load', observeDocument)
    observeDocument()
    return () => {
      frame.removeEventListener('load', observeDocument)
      observer?.disconnect()
      cancelAnimationFrame(animation)
    }
  }, [srcDoc])

  if (!srcDoc) return <p role='status'>{unavailable[language]}</p>
  return <iframe ref={ref} title={title} data-testid='article-html-frame'
    sandbox='allow-same-origin allow-popups allow-popups-to-escape-sandbox' referrerPolicy='no-referrer'
    srcDoc={srcDoc} style={{ display: 'block', width: '100%', maxWidth: '100%', border: 0, height: 200 }}/>
}

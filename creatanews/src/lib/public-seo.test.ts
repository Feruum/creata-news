import {expect,test} from 'bun:test'
import type {Article} from './models'
import {translatedArticleLocales,publishedAlternates,newsArticleStructuredData} from './public-seo'
test('only readable translations are SEO alternates; JSON-LD cannot close a script tag',()=>{
 const article={status:'published',slug:'test',title:{ru:'<script>test</script>',kk:'Title only',en:'Story'},body:{ru:'Body',kk:'',en:'Body'},lead:{ru:'Lead',kk:'',en:'Lead'},publishedAt:'2026-12-01T00:00:00Z'} as Article
 const available=translatedArticleLocales(article)
 expect(available).toEqual(['ru','en'])
 expect(publishedAlternates('https://example.org','/articles/test','ru',available).languages).toEqual({ru:'https://example.org/ru/articles/test',en:'https://example.org/en/articles/test'})
 expect(newsArticleStructuredData(article,'ru')).not.toContain('</script>')
 expect(translatedArticleLocales({...article,status:'review'})).toEqual([])
})

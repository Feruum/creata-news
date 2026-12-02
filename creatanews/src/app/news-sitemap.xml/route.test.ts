import {expect,test} from 'bun:test'
import type {Article} from '@/lib/models'
import {newsSitemapXML} from './xml'
test('news sitemap escapes XML, includes readable translations and excludes older and private snapshots',()=>{
 const now=Date.parse('2026-12-01T00:00:00Z')
 const article={id:'a',slug:'current',status:'published',title:{ru:'A & B < C',kk:'Title only',en:''},body:{ru:'Body',kk:'',en:''},publishedAt:'2026-11-29T00:00:00Z'} as Article
 const xml=newsSitemapXML([article,{...article,id:'old',slug:'old',publishedAt:'2026-11-28T23:59:59Z'},{...article,id:'private',slug:'private',status:'review'}],'https://example.org',now)
 expect(xml).toContain('A &amp; B &lt; C')
 expect(xml).toContain('/ru/articles/current')
 expect(xml).not.toContain('/kk/')
 expect(xml).not.toContain('/old')
 expect(xml).not.toContain('/private')
})

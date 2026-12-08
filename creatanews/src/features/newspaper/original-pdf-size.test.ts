import {expect,test} from 'bun:test'
import {originalPdfFilesize,originalPdfMetadataUrl} from './original-pdf-size'

test('original size is based on positive byte metadata and uses local decimal formatting',()=>{
 expect(originalPdfFilesize('63276137','ru')).toBe('63,3\u00a0МБ')
 expect(originalPdfFilesize('63276137','en')).toBe('63.3\u00a0MB')
 for(const value of [null,'','0','-1','unknown','Infinity','0.5','99999999999999999999'])expect(originalPdfFilesize(value,'en')).toBeUndefined()
})
test('metadata probes are restricted to an existing public original location or the configured media origin',()=>{
 const alias='/newspaper/issues/01/creata-news-01.pdf'
 const source='http://127.0.0.1:5556/media/imports/'+'a'.repeat(64)+'.pdf'
 const options={apiOrigin:'http://127.0.0.1:5556'}
 expect(originalPdfMetadataUrl(alias,options)).toBe(alias)
 expect(originalPdfMetadataUrl(source,options)).toBe(source)
 expect(originalPdfMetadataUrl('/demo-media'+alias,{demo:true})).toBe('/demo-media'+alias)
 for(const input of [undefined,'/demo-media'+alias,source+'?v=2','https://example.org/media/imports/'+'a'.repeat(64)+'.pdf','/api/creata/v1/admin/private.pdf','/media/private.pdf'])expect(originalPdfMetadataUrl(input,options)).toBeUndefined()
})

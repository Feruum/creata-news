import {expect,test} from 'bun:test'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import type {Opportunity} from '@/lib/models'
import {OpportunityCatalog} from './catalog-view'

const text={ru:'Fixture',kk:'Fixture',en:'Fixture'}
const approved:Opportunity={
  id:'fixture',status:'approved',title:text,description:text,organization:'Fixture',
  type:'program',country:'KZ',deadline:'2099-01-01T12:00:00Z',url:'https://example.org',
}
test('a populated catalog with unmatched filters offers a reset instead of announcing an empty catalog',()=>{
  const html=renderToStaticMarkup(createElement(OpportunityCatalog,{locale:'ru',data:[approved],filters:{type:'program',country:'Online',q:'a+b'}}))
  expect(html).toContain('По выбранным фильтрам ничего не найдено')
  expect(html).not.toContain('Новые возможности скоро появятся')
  expect(html).toContain('href="/ru/opportunities"')
  expect(html).toContain('name="q"')
  expect(html).toContain('value="a+b"')
  expect(html).toContain('value="KZ">Казахстан')
})
test('an empty public catalog never exposes private or rejected options',()=>{
  const html=renderToStaticMarkup(createElement(OpportunityCatalog,{locale:'en',data:[{...approved,status:'pending',country:'Fixture private country'},{...approved,status:'rejected',type:'Fixture rejected type'}],filters:{country:'Online'}}))
  expect(html).toContain('New opportunities are on the way')
  expect(html).not.toContain('No opportunities match')
  expect(html).not.toContain('Fixture private country')
  expect(html).not.toContain('Fixture rejected type')
})

test('equivalent country names have distinguishable choices without conflating exact filter values',()=>{
  const data=[approved,{...approved,id:'english-alias',country:'Kazakhstan'}]
  const html=renderToStaticMarkup(createElement(OpportunityCatalog,{locale:'ru',data,filters:{country:'Казахстан'}}))
  expect(html).toContain('value="KZ">Казахстан · KZ')
  expect(html).toContain('value="Kazakhstan">Казахстан · Kazakhstan')
  expect(html).toContain('value="Казахстан" selected="">Казахстан · Казахстан')
  expect(html).toContain('По выбранным фильтрам ничего не найдено')
})

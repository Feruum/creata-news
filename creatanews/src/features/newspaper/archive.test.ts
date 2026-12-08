import {expect,test} from 'bun:test'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {NewspaperArchive} from './archive'
import type {NewspaperIssue} from './catalog'

function renderIssue(title:string,number='01',cover='/newspaper/issues/01/cover.png'){
 const issue:NewspaperIssue={id:'01',number,date:'2026-10',pages:36,language:'ru',cover,title,headline:'Issue introduction'}
 return renderToStaticMarkup(createElement(NewspaperArchive,{locale:'ru',issues:[issue]}))
}

test.each([
 ['Creata News №01','01','Creata News №01'],
 ['Field notes','01','Field notes №01'],
 ['№ 01 — Field notes','01','№ 01 — Field notes'],
 ['Dispatch №010','01','Dispatch №010 №01'],
 ['Dispatch №01.2','01','Dispatch №01.2 №01'],
 ['Dispatch №01/02','01','Dispatch №01/02 №01'],
 ['Dispatch №01_2','01','Dispatch №01_2 №01'],
 ['№01. Field notes','01','№01. Field notes'],
 ['Issue №01/02: Field notes','01/02','Issue №01/02: Field notes'],
 ['Issue №A.1: Field notes','A.1','Issue №A.1: Field notes'],
 ['Issue №AB1: Field notes','A.1','Issue №AB1: Field notes №A.1'],
 ['','01','Creata News №01'],
])('archive preserves "%s" with the issue number exactly once',(title,number,expected)=>{
 const markup=renderIssue(title,number)
 const heading=markup.match(/<h2>(.*?)<\/h2>/)?.[1].replace(/<[^>]+>/g,'')
 expect(heading).toBe(expected)
})

test('an absent or whitespace-only cover renders the brand inside the reader link, not an unsourced image',()=>{
 for(const cover of ['','   ']){
  const markup=renderIssue('Field notes','01',cover)
  expect(markup).not.toContain('<img')
  expect(markup).toContain('class="creata-wordmark ')
  expect(markup).toContain('href="/ru/gazeta/01"')
 }
})

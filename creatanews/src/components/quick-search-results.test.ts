import {expect,test} from 'bun:test'
import {quickSearchResults} from './quick-search-results'

const items=[{title:'Материалы',detail:'Раздел',href:'/ru/latest'},{title:'Казахстан: образование',detail:'Популярная история',href:'/ru/articles/story'},{title:'Возможности',detail:'Раздел',href:'/ru/opportunities'}]
test('empty quick search shows curated shortcuts in original order',()=>{
 expect(quickSearchResults(items,'')).toEqual(items)
})
test('quick search matches words across localized labels, ignoring case and whitespace',()=>{
 expect(quickSearchResults(items,'  КАЗАХСТАН   образование ')).toEqual([items[1]])
 expect(quickSearchResults(items,'неизвестно')).toEqual([])
})

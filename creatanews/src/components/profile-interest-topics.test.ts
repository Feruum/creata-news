import {expect,test} from 'bun:test'
import type {Category} from '@/lib/models'
import {groupInterestTopics,selectInterestTopic} from './profile-interest-topics'

const category=(id:string,name:string):Category=>({id,slug:id,name:{ru:name,kk:name,en:name}})

test('legacy aliases share one choice without dropping either category id',()=>{
  const groups=groupInterestTopics([category('science','Наука и STEM'),category('stem','Наука и STEM'),category('ai','AI'),category('food','AgriTech'),category('agri','AgriTech')])
  expect(groups.map(({id})=>id)).toEqual(['ai','stem','agri'])
  expect(groups[1].ids).toEqual(['stem','science'])
  expect(selectInterestTopic(['ai'],groups[1],true)).toEqual(['ai','stem','science'])
  expect(selectInterestTopic(['ai','science'],groups[1],false)).toEqual(['ai'])
})

test('a grouped selection respects the existing stored topic limit',()=>{
  const group=groupInterestTopics([category('stem','Science'),category('science','Science')])[0]
  const prior=Array.from({length:11},(_,i)=>`topic-${i}`)
  expect(selectInterestTopic(prior,group,true)).toEqual(prior)
})

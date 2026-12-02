import {describe,expect,test} from 'bun:test'
import type {User} from '@/lib/models'
import {editProfileDraft,resolveProfileDraft} from './profile-draft'

const user:User={id:'reader',name:'Reader',locale:'en',stage:'exploring',topics:['ai'],frequency:'daily',paused:false,roles:['reader'],verticals:[],telegramLinked:false}

describe('digest preference drafts',()=>{
  test('retains unsaved edits when account media or other fields refresh',()=>{
    let edits=editProfileDraft(null,user,{frequency:'weekly',name:'Edited reader'})
    edits=editProfileDraft(edits,user,{topics:['ai','creative']})
    const refreshed:User={...user,telegramLinked:true,paused:true}
    expect(resolveProfileDraft(refreshed,edits)).toMatchObject({name:'Edited reader',frequency:'weekly',topics:['ai','creative'],paused:true,telegramLinked:true})
    expect(resolveProfileDraft(refreshed,null)).toEqual(refreshed)
  })
  test('does not leak unsaved changes to a different signed-in account',()=>{
    const edits=editProfileDraft(null,user,{name:'Unsaved'})
    const other={...user,id:'another',name:'Another reader'}
    expect(resolveProfileDraft(other,edits)).toEqual(other)
    expect(resolveProfileDraft(null,edits)).toBeNull()
    expect(resolveProfileDraft(other,editProfileDraft(edits,other,{paused:true}))).toEqual({...other,paused:true})
  })
})

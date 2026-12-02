import {expect,test} from 'bun:test'
import {groupUpcomingDeadlines} from './deadline-groups'

const now=Date.parse('2026-12-01T00:00:00Z')
const item=(id:string,deadline:string,deadlineTimezone='UTC',status='approved' as const)=>({id,deadline,deadlineTimezone,status})
test('groups approved future deadlines by source calendar day, not UTC date',()=>{
 const groups=groupUpcomingDeadlines([
  item('later','2026-12-05T12:00:00Z'),
  item('new-york','2026-12-03T02:00:00Z','America/New_York'),
  item('same-day','2026-12-02T17:00:00Z'),
  item('past','2026-11-30T23:59:00Z'),
  {...item('pending','2026-12-02T12:00:00Z'),status:'pending'},
  item('invalid','not-a-date')
 ],now)
 expect(groups.map(group=>[group.key,group.items.map(item=>item.id)])).toEqual([
  ['2026-12-02',['same-day','new-york']],['2026-12-05',['later']]
 ])
})
test('invalid timezone gracefully falls back to the shared editorial timezone',()=>{
 const groups=groupUpcomingDeadlines([item('legacy','2026-12-02T22:00:00Z','Invalid/Zone')],now)
 expect(groups[0]?.key).toBe('2026-12-03')
})
test('a passed verification freshness cutoff does not appear among upcoming deadlines',()=>{
 const stale={...item('stale','2026-12-10T00:00:00Z'),verifiedAt:'2026-11-20T00:00:00Z'}
 expect(groupUpcomingDeadlines([stale],now)).toEqual([])
})

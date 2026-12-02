import {expect,test} from 'bun:test'
import {opportunityDeadline} from './opportunity-deadline'
import {formatDate} from '@/lib/i18n'

test('verified deadlines render identical localized Gregorian text across server and browser ICU',()=>{
 const item={deadline:'2026-12-03T10:24:00Z',deadlineTimezone:'UTC'}
 expect(opportunityDeadline(item,'ru')).toBe('3 декабря 2026 г., 10:24 · UTC')
 expect(opportunityDeadline(item,'kk')).toBe('3 желтоқсан 2026, 10:24 · UTC')
 expect(opportunityDeadline(item,'en')).toBe('3 December 2026, 10:24 · UTC')
})

test('verified timezone controls the date and 24-hour clock, including crossing midnight',()=>{
 const item={deadline:'2026-11-14T02:10:00Z',deadlineTimezone:'America/New_York'}
 expect(opportunityDeadline(item,'kk')).toBe('13 қараша 2026, 21:10 · America/New_York')
 const midnight={deadline:'2026-12-03T00:00:00Z',deadlineTimezone:'UTC'}
 expect(opportunityDeadline(midnight,'en')).toBe('3 December 2026, 00:00 · UTC')
})

test('legacy records keep date-only rendering and invalid metadata falls back without throwing',()=>{
 const deadline='2026-12-03T10:24:00Z'
 expect(opportunityDeadline({deadline},'kk')).toBe(formatDate(deadline,'kk',false,false))
 expect(opportunityDeadline({deadline,deadlineTimezone:'Invalid/Zone'},'kk')).toBe(formatDate(deadline,'kk',false,false))
 expect(opportunityDeadline({deadline:'invalid',deadlineTimezone:'UTC'},'kk')).toBe('')
})

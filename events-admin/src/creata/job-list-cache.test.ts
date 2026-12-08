import { expect, test } from 'bun:test'
import { QueryClient } from '@tanstack/react-query'
import { refreshJobLists } from './job-list-cache'
import type { Job, List } from './types'

const jobsKey = ['jobs', '/admin/jobs']
const runsKey = ['jobs', '/admin/runs']
const timestamp = '2026-12-03T10:00:00.123Z'
const failed: Job = {
  id: 'draft-a', kind: 'draft', status: 'failed', attempts: 1,
  createdAt: timestamp, updatedAt: timestamp, payload: { articleId: 'article-a' },
  error: 'Provider outcome unknown', requiresAIReconciliation: true, aiReservationId: 'reservation-a',
}
const collection: Job = {
  id: 'collect-b', kind: 'collect', status: 'succeeded', attempts: 2,
  createdAt: timestamp, updatedAt: timestamp, payload: { sourceId: 'source-b' }, result: { collected: 1 },
}

test('a reconciliation response updates the matching cached job without letting an earlier poll erase it', async () => {
  const client = new QueryClient()
  client.setQueryData<List<Job>>(jobsKey, { items: [failed, collection] })
  client.setQueryData<List<Job>>(runsKey, { items: [collection] })
  // Model a request that began before the reconciliation was committed.
  let completePoll!: (list: List<Job>) => void
  const stalePoll = new Promise<List<Job>>(resolve => { completePoll = resolve })
  const pending = client.fetchQuery({ queryKey: jobsKey, queryFn: () => stalePoll, staleTime: 0 }).catch(() => undefined)
  const reconciled: Job = { ...failed, updatedAt: '2026-12-03T10:00:01Z', requiresAIReconciliation: false, aiReservationId: undefined }

  await refreshJobLists(client, reconciled)

  expect(client.getQueryData<List<Job>>(jobsKey)?.items).toEqual([reconciled, collection])
  expect(client.getQueryData<List<Job>>(runsKey)?.items).toEqual([collection])
  completePoll({ items: [failed, collection] })
  await pending
  expect(client.getQueryData<List<Job>>(jobsKey)?.items).toEqual([reconciled, collection])
  client.clear()
})

test('a late response for a previous reservation does not replace a newer job already observed by polling', async () => {
  const client = new QueryClient()
  const next: Job = { ...failed, aiReservationId: 'reservation-b', updatedAt: '2026-12-03T10:00:00.1234Z' }
  client.setQueryData<List<Job>>(jobsKey, { items: [next, collection] })
  const older: Job = { ...failed, aiReservationId: undefined, requiresAIReconciliation: false }

  await refreshJobLists(client, older)

  expect(client.getQueryData<List<Job>>(jobsKey)?.items).toEqual([next, collection])
  client.clear()
})

test('successive reservations of the same job replace stale flags while other jobs retain their results', async () => {
  const client = new QueryClient()
  client.setQueryData<List<Job>>(jobsKey, { items: [failed, collection] })
  const next: Job = { ...failed, aiReservationId: 'reservation-b', updatedAt: '2026-12-03T10:00:02Z' }
  await refreshJobLists(client, next)
  expect(client.getQueryData<List<Job>>(jobsKey)?.items).toEqual([next, collection])

  const { requiresAIReconciliation, aiReservationId, ...rest } = next
  const reconciled: Job = { ...rest, updatedAt: '2026-12-03T10:00:03Z' }
  await refreshJobLists(client, reconciled)
  expect(client.getQueryData<List<Job>>(jobsKey)?.items).toEqual([reconciled, collection])
  expect(client.getQueryData<List<Job>>(jobsKey)?.items[0]?.requiresAIReconciliation).toBeUndefined()
  client.clear()
})

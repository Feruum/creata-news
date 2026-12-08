import type { QueryClient } from '@tanstack/react-query'
import type { Job, List } from './types'

function fractionalSecond(timestamp: string) {
  return (timestamp.match(/\.(\d+)(?:Z|[+-]\d{2}:\d{2})$/)?.[1] ?? '').padEnd(9, '0')
}

function wasUpdatedAfter(current: Job, candidate: Job) {
  const currentTime = Date.parse(current.updatedAt), candidateTime = Date.parse(candidate.updatedAt)
  // Go returns RFC3339Nano timestamps, which Date.parse truncates to ms.
  return currentTime > candidateTime || (currentTime === candidateTime && fractionalSecond(current.updatedAt) > fractionalSecond(candidate.updatedAt))
}

export async function refreshJobLists(client: QueryClient, job: Job) {
  const filters = { queryKey: ['jobs'] }
  // The mutation response is authoritative over polls that started before
  // its commit. Update only matching records in existing lists.
  await client.cancelQueries(filters)
  client.setQueriesData<List<Job>>(filters, current => current && ({
    ...current, items: current.items.map(item => item.id === job.id && !wasUpdatedAfter(item, job) ? job : item),
  }))
  void client.invalidateQueries(filters)
}

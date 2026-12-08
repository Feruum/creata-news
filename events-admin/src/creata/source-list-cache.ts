import type { QueryClient } from '@tanstack/react-query'
import type { List, Source } from './types'

export async function refreshSources(client: QueryClient, source: Source) {
  const queryKey = ['sources']
  // The successful mutation response must be visible before the form closes.
  // A list read started before the mutation must not restore old trust.
  await client.cancelQueries({ queryKey, exact: true })
  client.setQueryData<List<Source>>(queryKey, current => {
    if (!current) return { items: [source] }
    if (current.items.some(item => item.id === source.id)) {
      return { ...current, items: current.items.map(item => item.id === source.id ? source : item) }
    }
    return {
      ...current, items: [...current.items, source],
      ...(current.total === undefined ? {} : { total: current.total + 1 }),
    }
  })
  void client.invalidateQueries({ queryKey, exact: true })
}

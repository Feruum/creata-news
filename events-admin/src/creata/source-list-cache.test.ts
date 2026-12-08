import { expect, test } from 'bun:test'
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { refreshSources } from './source-list-cache'
import type { List, Source } from './types'

const sourcesKey = ['sources']
const trusted: Source = {
  id: 'source-a', name: 'Trusted source', url: 'https://example.invalid/a',
  type: 'rss', locale: 'ru', topics: [], intervalMinutes: 30, active: true, trust: 'trusted',
}
const paused: Source = {
  ...trusted, id: 'source-b', name: 'Paused source', url: 'https://example.invalid/b',
  active: false, trust: 'unreviewed',
}
const restricted: Source = { ...trusted, active: false, trust: 'restricted' }

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(finish => { resolve = finish })
  return { promise, resolve }
}

test('a successful trust edit replaces the source immediately despite delayed list refresh and stale read', async () => {
  const client = new QueryClient()
  const stale = deferred<List<Source>>(), fresh = deferred<List<Source>>()
  let reads = 0
  client.setQueryData<List<Source>>(sourcesKey, { items: [trusted, paused], total: 2 })
  const observer = new QueryObserver(client, {
    queryKey: sourcesKey,
    queryFn: () => ++reads === 1 ? stale.promise : fresh.promise,
    staleTime: Infinity,
  })
  const unsubscribe = observer.subscribe(() => {})
  const pending = observer.refetch()
  try {
    expect(reads).toBe(1)
    await refreshSources(client, restricted)
    // The edit modal can close now; the successful response is already
    // visible, even though the replacement list request hasn't resolved.
    expect(client.getQueryData<List<Source>>(sourcesKey)).toEqual({ items: [restricted, paused], total: 2 })
    expect(reads).toBe(2)
    stale.resolve({ items: [trusted, paused], total: 2 })
    await pending
    expect(client.getQueryData<List<Source>>(sourcesKey)).toEqual({ items: [restricted, paused], total: 2 })
  } finally {
    stale.resolve({ items: [trusted, paused], total: 2 })
    fresh.resolve({ items: [restricted, paused], total: 2 })
    unsubscribe()
    client.clear()
  }
})

test('a newly created source appears immediately without replacing existing sources', async () => {
  const client = new QueryClient()
  client.setQueryData<List<Source>>(sourcesKey, { items: [paused], total: 1 })
  try {
    await refreshSources(client, restricted)
    expect(client.getQueryData<List<Source>>(sourcesKey)).toEqual({ items: [paused, restricted], total: 2 })
    // Replacing the same ID, e.g. toggling activity or editing, is not an insert.
    await refreshSources(client, { ...restricted, trust: 'trusted', active: true })
    expect(client.getQueryData<List<Source>>(sourcesKey)).toEqual({
      items: [paused, { ...restricted, trust: 'trusted', active: true }], total: 2,
    })
  } finally { client.clear() }
})

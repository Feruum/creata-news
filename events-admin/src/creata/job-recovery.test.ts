import { expect, test } from 'bun:test'
import { aiReadiness, jobDiagnostics, jobRecoveryMessage, jobRetryDecision } from './job-recovery'
import type { Job, Settings } from './types'

const job: Job = { id: 'j', status: 'not_configured', kind: 'translate', payload: {}, attempts: 1, createdAt: '', updatedAt: '',
  error: 'not configured', errorClass: 'not_configured', checkpoints: { translation: { status: 'failed', error: 'not configured' } },
}
const configured: Settings['ai'] = {
  endpoint: 'https://fixture.invalid', model: 'fixture-model', keyConfigured: true,
  dailyBudgetUsd: 5, inputPricePerMillion: 1, outputPricePerMillion: 1, spentTodayUsd: 0,
}
test('a historical not-configured AI job is retryable when all current prerequisites become available', () => {
  expect(jobRetryDecision(job, aiReadiness({ ...configured, keyConfigured: false }), 'ready')).toBe('ai-missing')
  expect(jobRetryDecision(job, aiReadiness(undefined), 'ready')).toBe('ai-unknown')
  for (const patch of [{ endpoint: '' }, { model: '' }, { inputPricePerMillion: 0 }, { outputPricePerMillion: 0 }, { dailyBudgetUsd: 0 }]) {
    expect(aiReadiness({ ...configured, ...patch })).toBe('missing')
  }
  expect(jobRetryDecision(job, aiReadiness(configured), 'ready')).toBe('allowed')
  expect(jobRecoveryMessage(job, 'allowed')).toBe('jobAIReadyToRetry')
  expect(jobRetryDecision(job, aiReadiness({ ...configured, spentTodayUsd: 5 }), 'ready')).toBe('budget-exhausted')
})
test('retry remains conditional on stopped state, reconciliation and the operation actual prerequisites', () => {
  for (const status of ['queued', 'running', 'succeeded'] as const) {
    expect(jobRetryDecision({ ...job, status }, 'ready', 'ready')).toBe('not-stopped')
  }
  for (const status of ['failed', 'cancelled'] as const) {
    expect(jobRetryDecision({ ...job, status }, 'ready', 'ready')).toBe('allowed')
    expect(jobRetryDecision({ ...job, status, requiresAIReconciliation: true }, 'ready', 'ready')).toBe('reconciliation')
    expect(jobRetryDecision({ ...job, status, kind: 'collect' }, 'missing', 'disabled')).toBe('allowed')
  }
  const discovery = { ...job, kind: 'discover_sources' as const }
  expect(jobRetryDecision(discovery, 'missing', 'disabled')).toBe('discovery-disabled')
  expect(jobRetryDecision(discovery, 'missing', 'ready', true)).toBe('discovery-active')
  expect(jobRetryDecision(discovery, 'missing', 'unknown')).toBe('discovery-unknown')
  expect(jobRetryDecision(discovery, 'missing', 'ready')).toBe('allowed')
  expect(jobRetryDecision({ ...job, status: 'failed', checkpoints: { translation: { status: 'succeeded' } } }, 'missing', 'ready')).toBe('allowed')
})
test('diagnostics deduplicate the raw job and checkpoint error without losing different messages', () => {
  expect(jobDiagnostics(job)).toEqual(['not configured'])
  expect(jobDiagnostics({ ...job, checkpoints: { translation: { status: 'failed', error: 'different reason' } } })).toEqual(['not configured', 'different reason'])
  expect(jobRecoveryMessage({ ...job, kind: 'collect', status: 'failed', errorClass: 'provider' }, 'allowed')).toBe('jobTransportFailure')
})

test('a failed paid checkpoint transport may recover durable output even without AI credentials or budget', () => {
  // The worker can resume from its local paid-output outbox before checking
  // provider configuration, even when the persisted checkpoint is incomplete.
  const interrupted: Job = { ...job, kind: 'classify', status: 'failed', errorClass: 'transport',
    checkpoints: { classification: { status: 'running' } } }
  for (const readiness of ['missing', 'unknown', 'budget-exhausted'] as const) {
    expect(jobRetryDecision(interrupted, readiness, 'ready')).toBe('allowed')
    expect(jobRetryDecision({ ...interrupted, requiresAIReconciliation: true }, readiness, 'ready')).toBe('reconciliation')
  }
})

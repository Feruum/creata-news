import type { CopyKey } from './i18n'
import type { Job, Settings } from './types'

const stoppedStatuses = ['failed', 'not_configured', 'cancelled']
export const isStoppedJob = (job: Job) => stoppedStatuses.includes(job.status)

const usesAI = (job: Job) => ['translate', 'classify', 'draft', 'rework'].includes(job.kind)

export function jobNeedsAISetupCheck(job: Job): boolean {
  // A generic failure can resume a paid result from the worker's durable
  // outbox before asking for model configuration. Incomplete server-side
  // checkpoints alone cannot prove that another paid call is needed.
  if (job.status !== 'not_configured') return false
  const phases = job.kind === 'translate' ? ['translation']
    : job.kind === 'classify' ? ['classification']
      : job.kind === 'draft' || job.kind === 'rework' ? ['research', 'draft', 'review'] : []
  // Hermes reuses completed checkpoints; a stopped job with every required
  // checkpoint complete can still commit its result without a new AI call.
  return phases.some(phase => job.checkpoints?.[phase]?.status !== 'succeeded')
}

export type AIReadiness = 'ready' | 'missing' | 'unknown' | 'budget-exhausted'
export function aiReadiness(ai: Settings['ai'] | undefined): AIReadiness {
  if (!ai) return 'unknown'
  if (!ai.endpoint?.trim() || !ai.model?.trim() || !ai.keyConfigured ||
      !(ai.dailyBudgetUsd > 0) || !(ai.inputPricePerMillion > 0) || !(ai.outputPricePerMillion > 0)) return 'missing'
  if (ai.spentTodayUsd >= ai.dailyBudgetUsd) return 'budget-exhausted'
  return 'ready'
}

type DiscoveryReadiness = 'ready' | 'disabled' | 'unknown'
type RetryDecision = 'allowed' | 'not-stopped' | 'reconciliation' | 'source-changed' |
  'ai-missing' | 'ai-unknown' | 'budget-exhausted' | 'discovery-disabled' | 'discovery-unknown' | 'discovery-active'

export function jobRetryDecision(job: Job, ai: AIReadiness, discovery: DiscoveryReadiness, otherDiscoveryActive = false): RetryDecision {
  if (!isStoppedJob(job)) return 'not-stopped'
  if (job.requiresAIReconciliation) return 'reconciliation'
  if ((job as Job & { sourceConfigurationChanged?: boolean }).sourceConfigurationChanged) return 'source-changed'
  if (job.kind === 'discover_sources') {
    if (discovery === 'disabled') return 'discovery-disabled'
    if (otherDiscoveryActive) return 'discovery-active'
    if (discovery === 'unknown') return 'discovery-unknown'
  }
  if (jobNeedsAISetupCheck(job)) {
    if (ai === 'missing') return 'ai-missing'
    if (ai === 'unknown') return 'ai-unknown'
    if (ai === 'budget-exhausted') return 'budget-exhausted'
  }
  return 'allowed'
}

const decisionMessages: Partial<Record<RetryDecision, CopyKey>> = {
  reconciliation: 'jobReconciliationRequired',
  'source-changed': 'jobSourceChanged',
  'ai-missing': 'jobAISetup',
  'ai-unknown': 'jobAIStatusUnknown',
  'budget-exhausted': 'jobAIBudgetExhausted',
  'discovery-disabled': 'jobDiscoveryDisabled',
  'discovery-unknown': 'jobDiscoveryStatusUnknown',
  'discovery-active': 'jobDiscoveryAlreadyActive',
}

export function jobRecoveryMessage(job: Job, decision: RetryDecision): CopyKey | undefined {
  if (decisionMessages[decision]) return decisionMessages[decision]
  if (job.status === 'not_configured') return usesAI(job)
    ? jobNeedsAISetupCheck(job) ? 'jobAIReadyToRetry' : 'jobCheckpointRetry'
    : 'jobCollectorSetup'
  if (job.status === 'queued' && job.error) return 'jobAutomaticRetry'
  if (job.status !== 'failed') return undefined
  if (job.errorClass === 'budget' && usesAI(job)) return 'jobAIBudgetCheck'
  if (job.errorClass === 'provider') return usesAI(job) ? 'jobProviderFailure' : 'jobTransportFailure'
  if (job.errorClass === 'validation') return 'jobValidationFailure'
  if (job.errorClass === 'transport') return 'jobTransportFailure'
  return 'jobGeneralFailure'
}

export function jobDiagnostics(job: Job): string[] {
  return [...new Set([job.error, ...Object.values(job.checkpoints ?? {}).map(checkpoint => checkpoint.error)]
    .filter((message): message is string => typeof message === 'string' && message.length > 0))]
}

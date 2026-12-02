import type { PetPosition } from './pet-model'

export type HeldFrame = 'still' | 'left' | 'right' | 'dizzy'
export type PetSwing = {
  point: PetPosition
  inputAt: number
  target: number
  angle: number
  angularVelocity: number
  stretch: number
  stretchVelocity: number
  stretchTarget: number
  direction: number
  lastFastAt: number
  lastReversalAt: number
  reversals: number
  shakeUntil: number
  shaken: boolean
}

export function createPetSwing(point: PetPosition, now: number, previous?: PetSwing): PetSwing {
  return {
    point, inputAt: now, target: 0,
    angle: previous?.angle ?? 0, angularVelocity: previous?.angularVelocity ?? 0,
    stretch: previous?.stretch ?? 0, stretchVelocity: previous?.stretchVelocity ?? 0, stretchTarget: 0,
    direction: 0, lastFastAt: -Infinity, lastReversalAt: -Infinity, reversals: 0,
    shakeUntil: -Infinity, shaken: false,
  }
}

export function samplePetSwing(swing: PetSwing, point: PetPosition, now: number): PetSwing {
  const dx = point.x - swing.point.x
  const dy = point.y - swing.point.y
  if (dx === 0 && dy === 0) return swing
  const time = Math.max(8, now - swing.inputAt)
  const vx = dx / time
  const vy = dy / time
  const target = Math.max(-28, Math.min(28, vx * 25))
  const stretchTarget = Math.max(-0.13, Math.min(0.13, -vy * 0.07))
  const next = { ...swing, point, inputAt: now, target, stretchTarget }

  // Two quick, substantial reversals on the dominant axis distinguish a
  // deliberate horizontal or vertical shake from a single turn.
  const horizontal = Math.abs(dx) >= Math.abs(dy)
  const dominant = horizontal ? dx : dy
  if (Math.abs(dominant) >= 4 && Math.abs(dominant / time) >= 0.45) {
    const direction = Math.sign(dominant) * (horizontal ? 1 : 2)
    if (now - swing.lastFastAt > 350 || Math.abs(direction) !== Math.abs(swing.direction)) {
      next.reversals = 0
      next.lastReversalAt = -Infinity
    } else if (direction !== swing.direction) {
      next.reversals = now - swing.lastReversalAt < 500 ? swing.reversals + 1 : 1
      next.lastReversalAt = now
      if (next.reversals >= 2) {
        next.shaken = true
        next.shakeUntil = now + 480
      }
    }
    next.direction = direction
    next.lastFastAt = now
  }
  return next
}

export function advancePetSwing(swing: PetSwing, elapsed: number, now: number, held: boolean): PetSwing {
  // Only the visible sprite is sprung, never its pointer-tracked position.
  // Substeps keep the damped spring stable during slower frames.
  const duration = Math.max(0, Math.min(32, elapsed)) / 1000
  const decay = held ? Math.exp(-Math.max(0, now - swing.inputAt) / 140) : 0
  const target = swing.target * decay
  const stretchTarget = swing.stretchTarget * decay
  let { angle, angularVelocity, stretch, stretchVelocity } = swing
  const step = duration / 2
  for (let i = 0; i < 2; i++) {
    angularVelocity += ((target - angle) * 360 - angularVelocity * 24) * step
    angle += angularVelocity * step
    stretchVelocity += ((stretchTarget - stretch) * 360 - stretchVelocity * 24) * step
    stretch += stretchVelocity * step
  }
  return { ...swing, angle, angularVelocity, stretch, stretchVelocity }
}

export function petHeldFrame(swing: PetSwing, now: number): HeldFrame {
  if (now < swing.shakeUntil && Math.abs(swing.angle) < 8) return 'dizzy'
  if (swing.angle > 5) return 'left'
  if (swing.angle < -5) return 'right'
  return 'still'
}

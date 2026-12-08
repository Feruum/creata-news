export const PET_SIZE = 64
const MARGIN = 12

export const PET_POSES = [
  'neutral', 'happy', 'curious', 'excited',
  'shy', 'surprised', 'grumpy', 'sleepy',
  'walk', 'run', 'groom', 'lie',
  'sleep', 'stretch', 'held', 'reach',
] as const
export type PetPose = typeof PET_POSES[number]
export type PetPosition = { x: number; y: number }
export type PetBounds = { minX: number; maxX: number; minY: number; maxY: number }
export type PetActivity = { kind: 'walk'; target: PetPosition; duration: number } |
  { kind: 'groom' | 'stretch' | 'sleep' | 'curious' | 'play'; duration: number }
export type PetPreferences = { hidden: boolean; paused: boolean }

export function petBounds(width: number, height: number, bottomInset: number, topInset = 0): PetBounds {
  const minX = Math.min(MARGIN, Math.max(0, width - PET_SIZE))
  const minY = Math.min(MARGIN + Math.max(0, topInset), Math.max(0, height - PET_SIZE - bottomInset))
  return {
    minX, minY,
    maxX: Math.max(minX, width - PET_SIZE - MARGIN),
    maxY: Math.max(minY, height - PET_SIZE - MARGIN - bottomInset),
  }
}

export function clampPet(position: PetPosition, bounds: PetBounds): PetPosition {
  return {
    x: Math.max(bounds.minX, Math.min(bounds.maxX, position.x)),
    y: Math.max(bounds.minY, Math.min(bounds.maxY, position.y)),
  }
}

export function startPetPosition(bounds: PetBounds): PetPosition {
  return { x: bounds.maxX, y: bounds.maxY }
}

export function planPetActivity(from: PetPosition, bounds: PetBounds, random = Math.random): PetActivity {
  const roll = random()
  if (roll < 0.48) {
    const direction = random() < 0.5 ? -1 : 1
    const room = (d: number) => d < 0 ? from.x - bounds.minX : bounds.maxX - from.x
    const dx = room(direction) >= 64 ? direction : -direction
    const distance = 96 + random() * 240
    // Most walks stay on their current level; sometimes explore a nearby level.
    const dy = random() < 0.24 ? (random() - 0.5) * 220 : 0
    const target = clampPet({ x: from.x + dx * distance, y: from.y + dy }, bounds)
    const length = Math.hypot(target.x - from.x, target.y - from.y)
    return length < 12 ? { kind: 'stretch', duration: 1300 } :
      { kind: 'walk', target, duration: Math.max(1200, length / 0.06) }
  }
  if (roll < 0.61) return { kind: 'groom', duration: 2300 }
  if (roll < 0.73) return { kind: 'stretch', duration: 1500 }
  if (roll < 0.91) return { kind: 'sleep', duration: 7000 + random() * 6000 }
  if (roll < 0.95) return { kind: 'play', duration: 1500 }
  return { kind: 'curious', duration: 1600 }
}

export function petFrame(activity: PetActivity, elapsed: number): PetPose {
  if (elapsed >= activity.duration) return 'neutral'
  switch (activity.kind) {
    case 'walk': return Math.floor(elapsed / 170) % 2 === 0 ? 'walk' : 'run'
    case 'groom': return Math.floor(elapsed / 420) % 2 === 0 ? 'groom' : 'happy'
    case 'stretch': return 'stretch'
    case 'sleep': return elapsed < 800 ? 'sleepy' : elapsed < 2000 ? 'lie' : 'sleep'
    case 'play': return elapsed < 350 ? 'excited' : elapsed < 700 ? 'run' : 'reach'
    case 'curious': return 'curious'
  }
}

export function readPetPreferences(raw: string | null): PetPreferences {
  try {
    const value = raw ? JSON.parse(raw) : null
    return { hidden: value?.hidden === true, paused: value?.paused === true }
  } catch {
    return { hidden: false, paused: false }
  }
}

import { describe, expect, test } from 'bun:test'
import { clampPet, petBounds, startPetPosition, planPetActivity, petFrame, readPetPreferences } from './pet-model'

describe('Creati pet activity', () => {
  test('starts in the bottom right without covering mobile navigation', () => {
    const bounds = petBounds(390, 844, 88)
    expect(startPetPosition(bounds)).toEqual({ x: 314, y: 680 })
  })

  test('protected play reserves space for the return control and bottom navigation', () => {
    const bounds = petBounds(390, 844, 88, 64)
    expect(bounds.minY).toBe(76)
    expect(clampPet({ x: 150, y: 0 }, bounds).y).toBe(76)
    expect(bounds.maxY + 64).toBeLessThanOrEqual(844 - 88)
  })

  test('clamps a dropped pet to the visible screen even after resizing', () => {
    const bounds = petBounds(320, 500, 88)
    expect(clampPet({ x: 900, y: -20 }, bounds)).toEqual({ x: 244, y: 12 })
    expect(clampPet({ x: -100, y: 900 }, bounds)).toEqual({ x: 12, y: 336 })
  })

  test('a walk starts moving back into the viewport at the right edge', () => {
    const bounds = petBounds(1000, 700, 0)
    const from = startPetPosition(bounds)
    const action = planPetActivity(from, bounds, () => 0.1)
    expect(action.kind).toBe('walk')
    if (action.kind !== 'walk') throw new Error('Expected walk')
    expect(action.target.x).toBeLessThan(from.x)
    expect(action.target.y).toBeGreaterThanOrEqual(bounds.minY)
    expect(action.duration).toBeGreaterThan(1000)
  })

  test('selects distinct quiet activities in addition to walking', () => {
    const bounds = petBounds(1000, 700, 0)
    const from = startPetPosition(bounds)
    expect(planPetActivity(from, bounds, () => 0.53).kind).toBe('groom')
    expect(planPetActivity(from, bounds, () => 0.67).kind).toBe('stretch')
    expect(planPetActivity(from, bounds, () => 0.85).kind).toBe('sleep')
    expect(planPetActivity(from, bounds, () => 0.97).kind).toBe('curious')
  })

  test('walk frames alternate and finish in a neutral stance', () => {
    const sequence = { kind: 'walk', target: { x: 12, y: 12 }, duration: 2000 } as const
    expect(petFrame(sequence, 0)).toBe('walk')
    expect(petFrame(sequence, 200)).toBe('run')
    expect(petFrame(sequence, 2000)).toBe('neutral')
  })

  test('sleep progresses from yawn to a curled up rest', () => {
    const sequence = { kind: 'sleep', duration: 8000 } as const
    expect(petFrame(sequence, 0)).toBe('sleepy')
    expect(petFrame(sequence, 1200)).toBe('lie')
    expect(petFrame(sequence, 3000)).toBe('sleep')
  })

  test('a playful burst includes a little hop before reaching out', () => {
    const sequence = { kind: 'play', duration: 1500 } as const
    expect(petFrame(sequence, 0)).toBe('excited')
    expect(petFrame(sequence, 500)).toBe('run')
    expect(petFrame(sequence, 1000)).toBe('reach')
  })

  test('invalid or missing stored preferences cannot hide the pet', () => {
    expect(readPetPreferences('bad json')).toEqual({ hidden: false, paused: false })
    expect(readPetPreferences('{"hidden":"true","paused":true}')).toEqual({ hidden: false, paused: true })
    expect(readPetPreferences('{"hidden":true,"paused":false}')).toEqual({ hidden: true, paused: false })
  })
})

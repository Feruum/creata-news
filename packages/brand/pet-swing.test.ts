import { describe, expect, test } from 'bun:test'
import { advancePetSwing, createPetSwing, samplePetSwing, petHeldFrame } from './pet-swing'

describe('Creati while being held', () => {
  test('a constant drag tilts the hanging pet without treating it as a shake', () => {
    let swing = createPetSwing({ x: 100, y: 100 }, 0)
    swing = samplePetSwing(swing, { x: 170, y: 100 }, 40)
    swing = advancePetSwing(swing, 16, 56, true)
    expect(swing.angle).toBeGreaterThan(0)
    expect(swing.shaken).toBe(false)
    for (let now = 72; now < 200; now += 16) swing = advancePetSwing(swing, 16, now, true)
    expect(petHeldFrame(swing, 190)).toBe('left')
  })

  test('quick reversals trigger a shake, unlike a single change of direction', () => {
    let swing = createPetSwing({ x: 100, y: 100 }, 0)
    swing = samplePetSwing(swing, { x: 220, y: 100 }, 50)
    swing = samplePetSwing(swing, { x: 100, y: 100 }, 100)
    expect(swing.shaken).toBe(false)
    swing = samplePetSwing(swing, { x: 220, y: 100 }, 150)
    expect(swing.shaken).toBe(true)
    expect(petHeldFrame(swing, 150)).toBe('dizzy')
  })

  test('vertical shaking stretches the pet and also triggers a dizzy reaction', () => {
    let swing = createPetSwing({ x: 100, y: 200 }, 0)
    swing = samplePetSwing(swing, { x: 100, y: 100 }, 40)
    swing = advancePetSwing(swing, 16, 56, true)
    expect(swing.stretch).toBeGreaterThan(0)
    swing = samplePetSwing(swing, { x: 100, y: 200 }, 80)
    swing = samplePetSwing(swing, { x: 100, y: 100 }, 120)
    expect(swing.shaken).toBe(true)
  })

  test('a paused hand does not count old movements as a new shake', () => {
    let swing = createPetSwing({ x: 100, y: 100 }, 0)
    swing = samplePetSwing(swing, { x: 220, y: 100 }, 40)
    swing = samplePetSwing(swing, { x: 100, y: 100 }, 80)
    swing = samplePetSwing(swing, { x: 220, y: 100 }, 900)
    expect(swing.shaken).toBe(false)
  })

  test('the swing reverses naturally and settles after release', () => {
    let swing = createPetSwing({ x: 100, y: 100 }, 0)
    swing = samplePetSwing(swing, { x: 240, y: 100 }, 50)
    for (let now = 66; now <= 146; now += 16) swing = advancePetSwing(swing, 16, now, true)
    expect(swing.angle).toBeGreaterThan(5)
    swing = samplePetSwing(swing, { x: 80, y: 100 }, 150)
    for (let now = 166; now <= 294; now += 16) swing = advancePetSwing(swing, 16, now, true)
    expect(swing.angle).toBeLessThan(-5)
    for (let now = 310; now <= 1100; now += 16) swing = advancePetSwing(swing, 16, now, false)
    expect(Math.abs(swing.angle)).toBeLessThan(0.1)
    expect(Math.abs(swing.angularVelocity)).toBeLessThan(1)
  })
})

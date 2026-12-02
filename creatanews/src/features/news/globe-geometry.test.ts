import {expect, test} from 'bun:test'
import {spreadGlobePins} from './globe-geometry'

test('nearby globe pins have distinct hit areas and preserve the selected anchor', () => {
  const anchors = [{x: 132, y: 94}, {x: 144, y: 88}, {x: 310, y: 220}]
  const pins = spreadGlobePins(anchors, 44, 0)
  expect(pins[0]).toEqual(anchors[0])
  expect(pins[2]).toEqual(anchors[2])
  expect(Math.hypot(pins[1].x - pins[0].x, pins[1].y - pins[0].y)).toBeGreaterThanOrEqual(43.99)
  expect(anchors[1]).toEqual({x: 144, y: 88})
})

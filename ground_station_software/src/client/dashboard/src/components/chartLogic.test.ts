import { describe, expect, it } from 'vitest'
import { PACKET_FIELDS, type PacketData, type ReservedTelemetry } from '../contract'
import { FLAT_PAD, GAP_BREAK_S, isNoFixSample, toXY, trimTrace, visibleYRange } from './chartLogic'

describe('trimTrace', () => {
  it('drops points older than xMin, keeping x and y in step', () => {
    const xs = [0, 1, 1.5, 2, 3]
    const ys = [10, 11, null, 12, 13]
    trimTrace(xs, ys, 1.5, 100)
    expect(xs).toEqual([1.5, 2, 3])
    expect(ys).toEqual([null, 12, 13])
  })

  it('caps the point count even when everything is recent', () => {
    const xs = [0, 1, 2, 3]
    const ys = [0, 1, 2, 3]
    trimTrace(xs, ys, -Infinity, 2)
    expect(xs).toEqual([2, 3])
    expect(ys).toEqual([2, 3])
  })

  it('leaves a trace inside the window alone', () => {
    const xs = [5, 6]
    const ys = [1, 2]
    trimTrace(xs, ys, 0, 10)
    expect(xs).toEqual([5, 6])
  })
})

const FIELD = PACKET_FIELDS[1]

// Reserved messages at the given t_ms values; the charted field's value is 10 * index.
function batch(tMs: number[], seqStart = 0): ReservedTelemetry[] {
  return tMs.map((t_ms, i) => ({
    type: 'telemetry',
    seq: seqStart + i,
    t_ms,
    slot: 'reserved',
    peripheral_id: 0,
    src_seq: seqStart + i,
    data: Object.fromEntries(PACKET_FIELDS.map((f) => [f, f === FIELD ? i * 10 : 0])) as PacketData,
  }))
}

const nulls = (y: (number | null)[]) => y.filter((v) => v === null).length

describe('toXY', () => {
  it('converts a normal batch to seconds and field values', () => {
    expect(toXY(batch([1000, 1100, 1200]), FIELD, null)).toEqual({
      x: [1, 1.1, 1.2],
      y: [0, 10, 20],
      reset: false,
    })
  })

  it('returns empty arrays for an empty batch', () => {
    expect(toXY([], FIELD, 5)).toEqual({ x: [], y: [], reset: false })
  })

  it('keeps only the tail after a backwards step inside the batch', () => {
    const out = toXY(batch([5000, 5100, 0, 100]), FIELD, 4.9)
    expect(out).toEqual({ x: [0, 0.1], y: [20, 30], reset: true })
  })

  it('flags a reset when the batch starts below lastX', () => {
    const out = toXY(batch([0, 100]), FIELD, 42)
    expect(out).toEqual({ x: [0, 0.1], y: [0, 10], reset: true })
  })

  it('inserts one null point at the midpoint of a gap inside the batch', () => {
    const out = toXY(batch([1000, 1500, 3500]), FIELD, null)
    expect(out.x).toEqual([1, 1.5, 2.5, 3.5])
    expect(out.y).toEqual([0, 10, null, 20])
    expect(out.reset).toBe(false)
  })

  it('inserts no break when points are within GAP_BREAK_S', () => {
    const step = GAP_BREAK_S * 1000 // exactly the threshold: not a break
    const out = toXY(batch([0, step, 2 * step]), FIELD, null)
    expect(nulls(out.y)).toBe(0)
  })

  it('inserts a break across batches using lastX', () => {
    const out = toXY(batch([10_000, 10_100]), FIELD, 5)
    expect(out.x).toEqual([7.5, 10, 10.1])
    expect(out.y).toEqual([null, 0, 10])
  })

  it('does not insert a break at a reset', () => {
    // lastX 100 s -> first point 0 s is a reset, not an outage.
    const out = toXY(batch([0, 100, 200]), FIELD, 100)
    expect(out.reset).toBe(true)
    expect(nulls(out.y)).toBe(0)
    expect(out.x).toEqual([0, 0.1, 0.2])
  })
})

describe('visibleYRange', () => {
  it('ignores points outside the x window (bounds inclusive)', () => {
    const xs = [0, 5, 7, 10, 15]
    const ys = [-100, 1, 2, 3, 200]
    expect(visibleYRange(xs, ys, 5, 10, 0)).toEqual([1, 3])
    // padFrac 0.5 of span 2 -> pad 1 each side.
    expect(visibleYRange(xs, ys, 5, 10, 0.5)).toEqual([0, 4])
  })

  it('ignores null break points', () => {
    expect(visibleYRange([1, 2, 3], [1, null, 3], 0, 10, 0)).toEqual([1, 3])
  })

  it('gives a flat signal a nonzero range', () => {
    const range = visibleYRange([1, 2, 3], [5, 5, 5], 0, 10, 0.05)
    expect(range).toEqual([5 - FLAT_PAD, 5 + FLAT_PAD])
    expect(range![1] - range![0]).toBeGreaterThan(0)
  })

  it('returns null when no points are visible', () => {
    expect(visibleYRange([1, 2], [1, 2], 5, 10, 0.05)).toBeNull()
    expect(visibleYRange([6, 7], [null, null], 5, 10, 0.05)).toBeNull()
    expect(visibleYRange([], [], 0, 10, 0.05)).toBeNull()
  })
})

describe('isNoFixSample', () => {
  const msg = (slot: 'reserved' | 'user1', lat: number, lon: number) => ({
    slot,
    t_ms: 0,
    data: { latitude: lat, longitude: lon, altitude: 0, velocity: 0 },
  })

  it('flags Reserved lat/lon/alt samples without a fix', () => {
    expect(isNoFixSample(msg('reserved', 0, 0), 'altitude')).toBe(true)
    expect(isNoFixSample(msg('reserved', 0, 0), 'latitude')).toBe(true)
    expect(isNoFixSample(msg('reserved', 95, 0), 'altitude')).toBe(true)
    expect(isNoFixSample({ slot: 'reserved', t_ms: 0, data: { latitude: 47.6, longitude: -122.3 } }, 'latitude')).toBe(
      true,
    )
  })

  it('keeps other fields, real fixes, and other slots', () => {
    expect(isNoFixSample(msg('reserved', 0, 0), 'velocity')).toBe(false)
    expect(isNoFixSample(msg('reserved', 32.99, -106.97), 'altitude')).toBe(false)
    expect(isNoFixSample(msg('user1', 0, 0), 'altitude')).toBe(false)
  })
})

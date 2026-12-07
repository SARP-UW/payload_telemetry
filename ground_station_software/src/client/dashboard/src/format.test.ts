import { describe, expect, it } from 'vitest'
import { formatValue, humanize } from './format'
import { connectionInfo, LOSS_BAD_PCT, LOSS_WARN_PCT, lossTone } from './health'

describe('humanize', () => {
  it('turns wire names into sentence-case labels with acronyms', () => {
    expect(humanize('packet_id')).toBe('Packet ID')
    expect(humanize('utc_time')).toBe('UTC time')
    expect(humanize('graph_1_type')).toBe('Graph 1 type')
    expect(humanize('latitude')).toBe('Latitude')
    expect(humanize('peripheral_count')).toBe('Peripheral count')
  })

  it('leaves placeholder names untouched', () => {
    expect(humanize('[field_1]')).toBe('[field_1]')
  })
})

describe('formatValue', () => {
  it('formats numbers and shows a dash for missing values', () => {
    expect(formatValue(1.23456, 3)).toBe('1.235')
    expect(formatValue(null)).toBe('—')
    expect(formatValue(undefined)).toBe('—')
    expect(formatValue(Number.NaN)).toBe('—')
  })
})

describe('health', () => {
  it('maps connection status to a label and tone', () => {
    expect(connectionInfo('open')).toEqual({ label: 'Live', tone: 'good' })
    expect(connectionInfo('reconnecting').tone).toBe('bad')
  })

  it('colours loss by threshold', () => {
    expect(lossTone(0)).toBe('good')
    expect(lossTone(LOSS_WARN_PCT)).toBe('warn')
    expect(lossTone(LOSS_BAD_PCT)).toBe('bad')
  })
})

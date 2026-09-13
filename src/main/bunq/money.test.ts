import { describe, expect, it } from 'vitest'
import { parseBunqTimestamp, toCents } from './money'

describe('toCents', () => {
  it('parses positive and negative decimal strings into integer cents', () => {
    expect(toCents('12.30')).toBe(1230)
    expect(toCents('-12.30')).toBe(-1230)
    expect(toCents('0.05')).toBe(5)
    expect(toCents('-0.05')).toBe(-5)
  })

  it('handles missing or short fractions and surrounding whitespace', () => {
    expect(toCents('100')).toBe(10000)
    expect(toCents('7.5')).toBe(750)
    expect(toCents(' -3.10 ')).toBe(-310)
  })

  it('truncates extra fractional digits instead of rounding through floats', () => {
    expect(toCents('1.999')).toBe(199)
    expect(toCents('1234567.89')).toBe(123456789)
  })

  it('rejects garbage', () => {
    expect(() => toCents('abc')).toThrow(/Cannot parse amount/)
  })
})

describe('parseBunqTimestamp', () => {
  it('treats bunq timestamps as UTC', () => {
    expect(parseBunqTimestamp('2025-07-21 09:16:50.008916')).toBe(
      Date.UTC(2025, 6, 21, 9, 16, 50, 8)
    )
    expect(parseBunqTimestamp('2025-01-01 00:00:00')).toBe(Date.UTC(2025, 0, 1))
  })

  it('rejects unparseable input', () => {
    expect(() => parseBunqTimestamp('yesterday')).toThrow(/Cannot parse timestamp/)
  })
})

import { describe, expect, it } from 'vitest'
import { dayDate, lot, pct, price, rupiah, share, shortDate, signedInt } from './format'

describe('IDX formatting', () => {
  it('formats prices with id-ID thousands separators', () => {
    expect(price(1935)).toBe('1.935')
    expect(price(12500)).toBe('12.500')
  })
  it('uses a true minus sign and comma decimals for signed values', () => {
    expect(signedInt(-340)).toBe('−340')
    expect(signedInt(340)).toBe('+340')
    expect(pct(-0.477)).toBe('−47,7%')
    expect(pct(0.245)).toBe('+24,5%')
  })
  it('formats shares unsigned', () => {
    expect(share(0.098)).toBe('9,8%')
  })
  it('compacts Rupiah to T / M / jt', () => {
    expect(rupiah(1.2e12)).toBe('Rp 1,2 T')
    expect(rupiah(850e9)).toBe('Rp 850,0 M')
    expect(rupiah(-12.5e6)).toBe('−Rp 12,5 jt')
  })
  it('converts shares to lot (1 lot = 100 lembar)', () => {
    expect(lot(614_400_000)).toBe('6,1 jt lot')
    expect(lot(5_000)).toBe('50 lot')
  })
  it('formats dates in Bahasa with the right weekday', () => {
    expect(shortDate('2026-11-19')).toBe('19 Nov')
    expect(dayDate('2026-11-12')).toBe('Kam 12 Nov')
  })
})

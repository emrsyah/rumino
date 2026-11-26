// IDX / Bahasa Indonesia formatting. Every number shown in Rumino goes through here,
// so agents and blocks never format numbers by hand.

const id = (opts: Intl.NumberFormatOptions) => new Intl.NumberFormat('id-ID', opts)

const int = id({ maximumFractionDigits: 0 })
const dec1 = id({ minimumFractionDigits: 1, maximumFractionDigits: 1 })
const dec2 = id({ minimumFractionDigits: 0, maximumFractionDigits: 2 })

/** Price in Rupiah without currency sign, IDX style: 1.935 */
export function price(n: number): string {
  return int.format(n)
}

/** Signed integer change: +340 / −340 (true minus sign). */
export function signedInt(n: number): string {
  const s = int.format(Math.abs(n))
  return n > 0 ? `+${s}` : n < 0 ? `−${s}` : s
}

/** Percent from a fraction or a percent value. pct(-0.477) → "−47,7%". */
export function pct(n: number, { fromFraction = true, signed = true } = {}): string {
  const v = fromFraction ? n * 100 : n
  const s = dec1.format(Math.abs(v))
  const sign = !signed || v === 0 ? '' : v > 0 ? '+' : '−'
  return `${sign}${s}%`
}

/** Compact Rupiah: Rp 1,2 T / Rp 850 M / Rp 12,5 jt. */
export function rupiah(n: number): string {
  const a = Math.abs(n)
  const sign = n < 0 ? '−' : ''
  if (a >= 1e12) return `${sign}Rp ${dec1.format(a / 1e12)} T`
  if (a >= 1e9) return `${sign}Rp ${dec1.format(a / 1e9)} M`
  if (a >= 1e6) return `${sign}Rp ${dec1.format(a / 1e6)} jt`
  return `${sign}Rp ${int.format(a)}`
}

/** Volume in lot (1 lot = 100 lembar). Input is shares. */
export function lot(shares: number): string {
  const lots = shares / 100
  if (lots >= 1e9) return `${dec1.format(lots / 1e9)} M lot`
  if (lots >= 1e6) return `${dec1.format(lots / 1e6)} jt lot`
  if (lots >= 1e3) return `${dec1.format(lots / 1e3)} rb lot`
  return `${int.format(lots)} lot`
}

/** A share of a whole, unsigned: share(0.098) → "9,8%". */
export function share(n: number): string {
  return pct(n, { signed: false })
}

export function num(n: number): string {
  return dec2.format(n)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
const DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab']

/** "2026-11-19" → "19 Nov" */
export function shortDate(iso: string): string {
  const [, m, d] = iso.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]}`
}

/** "2026-11-19" → "19 Nov 2026" */
export function longDate(iso: string): string {
  return `${shortDate(iso)} ${iso.slice(0, 4)}`
}

/** "2026-11-19" → "Kam 19 Nov" */
export function dayDate(iso: string): string {
  // Noon UTC is the same calendar day in WIB (UTC+7), so the weekday is stable.
  return `${DAYS[new Date(`${iso}T12:00:00Z`).getUTCDay()]} ${shortDate(iso)}`
}

export const formatters = { price, signedInt, pct, share, rupiah, lot, num } as const
export type FormatterName = keyof typeof formatters

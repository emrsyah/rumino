import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { sectorsKey, settingsFile } from './settings'

// Every IDX ticker with its name, for the "$" ticker search in the prompt. Fetched from Sectors once
// (a few paged calls, largest companies first), kept on disk for a week, and served from memory.
// Without a key, or if the fetch fails, a short built-in list of large caps keeps the search useful.

export interface Ticker {
  symbol: string
  name: string
  sector?: string
}

const WEEK = 7 * 24 * 3600 * 1000

/** Large, liquid names: enough to search when the full list is not available. */
const BUILT_IN: Ticker[] = [
  ['BBCA', 'Bank Central Asia'],
  ['BBRI', 'Bank Rakyat Indonesia'],
  ['BMRI', 'Bank Mandiri'],
  ['BBNI', 'Bank Negara Indonesia'],
  ['BRIS', 'Bank Syariah Indonesia'],
  ['TLKM', 'Telkom Indonesia'],
  ['ASII', 'Astra International'],
  ['BYAN', 'Bayan Resources'],
  ['AMMN', 'Amman Mineral Internasional'],
  ['TPIA', 'Chandra Asri Pacific'],
  ['BREN', 'Barito Renewables Energy'],
  ['DSSA', 'Dian Swastatika Sentosa'],
  ['ICBP', 'Indofood CBP Sukses Makmur'],
  ['INDF', 'Indofood Sukses Makmur'],
  ['UNVR', 'Unilever Indonesia'],
  ['GOTO', 'GoTo Gojek Tokopedia'],
  ['ADRO', 'Alamtri Resources Indonesia'],
  ['PTBA', 'Bukit Asam'],
  ['ANTM', 'Aneka Tambang'],
  ['MDKA', 'Merdeka Copper Gold'],
  ['INCO', 'Vale Indonesia'],
  ['UNTR', 'United Tractors'],
  ['KLBF', 'Kalbe Farma'],
  ['CPIN', 'Charoen Pokphand Indonesia'],
  ['SMGR', 'Semen Indonesia'],
  ['PGAS', 'Perusahaan Gas Negara'],
  ['MEDC', 'Medco Energi Internasional'],
  ['ISAT', 'Indosat'],
  ['EXCL', 'XL Axiata'],
  ['TOWR', 'Sarana Menara Nusantara'],
  ['JSMR', 'Jasa Marga'],
  ['CUAN', 'Petrindo Jaya Kreasi'],
  ['PANI', 'Pantai Indah Kapuk Dua'],
  ['MBMA', 'Merdeka Battery Materials'],
  ['AMRT', 'Sumber Alfaria Trijaya'],
  ['MAPI', 'Mitra Adiperkasa'],
  ['BNGA', 'Bank CIMB Niaga'],
  ['NISP', 'Bank OCBC NISP'],
  ['BDMN', 'Bank Danamon Indonesia'],
  ['ARTO', 'Bank Jago'],
].map(([symbol, name]) => ({ symbol, name }))

const cacheFile = () => join(dirname(settingsFile()), 'tickers.json')

let memory: { at: number; list: Ticker[] } | null = null
let inflight: Promise<Ticker[]> | null = null

function readCache(): { at: number; list: Ticker[] } | null {
  try {
    const c = JSON.parse(readFileSync(cacheFile(), 'utf8')) as { at: number; list: Ticker[] }
    return Array.isArray(c.list) && c.list.length ? c : null
  } catch {
    return null
  }
}

function writeCache(list: Ticker[]) {
  const file = cacheFile()
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(`${file}.tmp`, JSON.stringify({ at: Date.now(), list }))
  renameSync(`${file}.tmp`, file)
}

const clean = (s: string) =>
  s
    .replace(/^PT\.?\s+/i, '')
    .replace(/\s+Tbk\.?$/i, '')
    .replace(/\s+\(Persero\)/i, '')
    .trim()

async function fetchAll(key: string): Promise<Ticker[]> {
  const out: Ticker[] = []
  // at most 1,200 companies (IDX lists ~950), 200 per call
  for (let offset = 0; offset < 1200; offset += 200) {
    const url = `https://api.sectors.app/v2/companies/?order_by=-market_cap&limit=200&offset=${offset}`
    const res = await fetch(url, { headers: { Authorization: key }, signal: AbortSignal.timeout(15_000) })
    if (!res.ok) throw new Error(`Sectors ${res.status}`)
    const body = (await res.json()) as unknown
    const rows = (Array.isArray(body) ? body : ((body as { results?: unknown[] }).results ?? [])) as Array<Record<string, unknown>>
    for (const r of rows) {
      const symbol = String(r.symbol ?? '').replace(/\.JK$/i, '')
      if (/^[A-Z]{4}$/.test(symbol))
        out.push({ symbol, name: clean(String(r.company_name ?? symbol)), sector: r.sector ? String(r.sector) : undefined })
    }
    const more = (body as { pagination?: { has_next?: boolean } }).pagination?.has_next
    if (rows.length < 200 || more === false) break
  }
  return out
}

/** All tickers, largest first. Never throws: falls back to the cache, then the built-in list. */
export async function tickers(): Promise<{ list: Ticker[]; complete: boolean }> {
  if (!memory) memory = readCache()
  const fresh = memory && Date.now() - memory.at < WEEK
  const { key } = sectorsKey()
  if (!fresh && key) {
    inflight ??= fetchAll(key)
      .then((list) => {
        if (list.length) {
          memory = { at: Date.now(), list }
          writeCache(list)
        }
        return list
      })
      .catch(() => memory?.list ?? [])
      .finally(() => {
        inflight = null
      })
    await inflight
  }
  if (memory?.list.length) return { list: memory.list, complete: true }
  return { list: key ? BUILT_IN : [...BUILT_IN, { symbol: 'KRYA', name: 'Karya (fiktif, data contoh)' }], complete: false }
}

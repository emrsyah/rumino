import { useSyncExternalStore } from 'react'

// Playbooks: reusable research questions with a ticker slot. Not code paths: the brain still
// decides how to answer; a playbook only gives it a well-formed question.

export interface Playbook {
  id: string
  name: string
  hint: string
  /** `{T}` is replaced by the ticker, e.g. $KRYA */
  template: string
}

export const PLAYBOOKS: Playbook[] = [
  {
    id: 'arb',
    name: 'ARB / ARA post-mortem',
    hint: 'Harga, berita, kepemilikan, broker',
    template: '{T} ARB beberapa hari berturut-turut, ada apa?',
  },
  {
    id: 'dd',
    name: 'Due diligence emiten',
    hint: 'Kinerja, valuasi, kepemilikan, berita',
    template: 'Due diligence {T}: kinerja keuangan, valuasi, kepemilikan dan berita terbaru',
  },
  {
    id: 'dividen',
    name: 'Pemburu dividen',
    hint: 'Riwayat dividen dan yield',
    template: 'Riwayat dividen {T} 5 tahun terakhir dan yield saat ini',
  },
  {
    id: 'asing',
    name: 'Arus asing & broker',
    hint: 'Net asing, broker akumulasi/distribusi',
    template: 'Arus asing dan broker {T} sebulan terakhir',
  },
  {
    id: 'grup',
    name: 'Peta konglomerasi',
    hint: 'Grup usaha dan kinerja anggotanya',
    template: 'Petakan grup usaha {T} dan kinerja saham anggota grupnya',
  },
  {
    id: 'laporan',
    name: 'Musim laporan keuangan',
    hint: 'Laba, margin, vs kuartal lalu',
    template: 'Laporan keuangan terbaru {T}: laba, margin, dibanding kuartal lalu',
  },
]

export const fill = (p: Playbook, ticker: string) => p.template.replaceAll('{T}', `$${ticker.replace(/^\$/, '').toUpperCase()}`)

// ---- watchlist: per viewer, in this browser (a convenience, not shared state)

const KEY = 'rumino:watchlist'
const DEFAULT = ['KRYA']
let list: string[] = DEFAULT
let loaded = false
const listeners = new Set<() => void>()

function load() {
  if (loaded || typeof window === 'undefined') return
  loaded = true
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (Array.isArray(v)) list = v.filter((t) => typeof t === 'string')
  } catch {}
}

function save(next: string[]) {
  list = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {}
  for (const l of listeners) l()
}

export const TICKER = /^\$?[A-Za-z]{4}$/

export const watchlist = {
  add(t: string) {
    const k = t.replace(/^\$/, '').toUpperCase()
    if (!TICKER.test(k) || list.includes(k)) return false
    save([...list, k])
    return true
  },
  remove(t: string) {
    save(list.filter((x) => x !== t))
  },
}

export function useWatchlist(): string[] {
  return useSyncExternalStore(
    (l) => {
      load()
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => {
      load()
      return list
    },
    () => DEFAULT,
  )
}

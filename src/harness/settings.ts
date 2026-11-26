import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

// Settings set from the web UI, kept on the server in .rumino/settings.json (gitignored).
// A key saved here wins over the matching environment variable.

export interface Settings {
  sectorsApiKey?: string
  permissions?: Partial<Permissions>
}

// ---- what agents may do -----------------------------------------------------
// Each capability is allowed, asked first (an approval card on the board), or denied.
// Drawing on the board (frames, blocks, arrows, derive) is the job itself and always allowed.

export type PermissionMode = 'allow' | 'ask' | 'deny'

export const CAPABILITIES = {
  sectors: {
    tool: 'sectors_call',
    label: 'Ambil data Sectors',
    hint: 'Data pasar; memakai kredit bila kunci aktif',
    modes: ['allow', 'ask', 'deny'],
  },
  spawn: { tool: 'spawn_agent', label: 'Membuat sub-agen', hint: 'Bekerja paralel untuk satu pertanyaan', modes: ['allow', 'ask', 'deny'] },
  ask_user: { tool: 'ask_user', label: 'Bertanya ke kamu', hint: 'Agen menunggu jawabanmu', modes: ['allow', 'deny'] },
  remember: { tool: 'remember', label: 'Menyimpan memori papan', hint: 'Dipakai ulang oleh agen lain', modes: ['allow', 'ask', 'deny'] },
} as const satisfies Record<string, { tool: string; label: string; hint: string; modes: readonly PermissionMode[] }>

export type Capability = keyof typeof CAPABILITIES
export type Permissions = Record<Capability, PermissionMode>

export const DEFAULT_PERMISSIONS: Permissions = { sectors: 'allow', spawn: 'allow', ask_user: 'allow', remember: 'allow' }

export function permissions(): Permissions {
  const saved = readSettings().permissions ?? {}
  const out = { ...DEFAULT_PERMISSIONS }
  for (const cap of Object.keys(CAPABILITIES) as Capability[]) {
    const m = saved[cap]
    if (m && (CAPABILITIES[cap].modes as readonly string[]).includes(m)) out[cap] = m
  }
  return out
}

/** The capability a tool needs, if it is one that can be restricted. */
export function capabilityOf(tool: string): Capability | undefined {
  return (Object.keys(CAPABILITIES) as Capability[]).find((c) => CAPABILITIES[c].tool === tool)
}

export function settingsFile(): string {
  return process.env.RUMINO_SETTINGS_FILE ?? join(process.cwd(), '.rumino', 'settings.json')
}

export function readSettings(): Settings {
  try {
    return JSON.parse(readFileSync(settingsFile(), 'utf8')) as Settings
  } catch {
    return {}
  }
}

export function writeSettings(next: Settings) {
  const file = settingsFile()
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 })
  renameSync(tmp, file)
}

export type KeyOrigin = 'web' | 'env' | 'none'

/** The Sectors key in effect and where it came from. */
export function sectorsKey(): { key?: string; origin: KeyOrigin } {
  const saved = readSettings().sectorsApiKey
  if (saved) return { key: saved, origin: 'web' }
  if (process.env.SECTORS_API_KEY) return { key: process.env.SECTORS_API_KEY, origin: 'env' }
  return { origin: 'none' }
}

/** "sk-…9f3a": enough to recognise a key, not enough to use it. */
export function maskKey(key: string): string {
  return key.length <= 8 ? '••••' : `${key.slice(0, 3)}…${key.slice(-4)}`
}

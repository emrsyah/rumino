import { createFileRoute } from '@tanstack/react-router'
import { checkSectorsKey } from '#/harness/data/sources'
import {
  CAPABILITIES,
  type Capability,
  type PermissionMode,
  type Permissions,
  maskKey,
  permissions,
  readSettings,
  sectorsKey,
  writeSettings,
} from '#/harness/settings'
import { body, json } from '#/server/json'

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/** Keys may only be changed from the machine Rumino runs on, by a page served from it. */
function fromLocalhost(request: Request): boolean {
  if (!LOOPBACK.has(new URL(request.url).hostname)) return false
  const origin = request.headers.get('origin')
  if (!origin) return true
  try {
    return LOOPBACK.has(new URL(origin).hostname)
  } catch {
    return false
  }
}

function current() {
  const { key, origin } = sectorsKey()
  const caps = (Object.keys(CAPABILITIES) as Capability[]).map((id) => ({ id, ...CAPABILITIES[id] }))
  return { sectorsKey: { origin, masked: key ? maskKey(key) : null }, permissions: permissions(), capabilities: caps }
}

/** Keep only known capabilities with a mode that capability supports. */
function cleanPermissions(input: unknown): Partial<Permissions> {
  const out: Partial<Permissions> = {}
  if (!input || typeof input !== 'object') return out
  for (const [cap, mode] of Object.entries(input)) {
    if (cap in CAPABILITIES && (CAPABILITIES[cap as Capability].modes as readonly unknown[]).includes(mode))
      out[cap as Capability] = mode as PermissionMode
  }
  return out
}

export const Route = createFileRoute('/api/settings')({
  server: {
    handlers: {
      GET: async () => json(current()),
      /** { sectorsApiKey: string } saves a key after checking it; { sectorsApiKey: null } removes it. */
      POST: async ({ request }) => {
        if (!fromLocalhost(request)) return json({ error: 'Kunci API hanya bisa diubah dari localhost.' }, 403)
        const req = await body<{ sectorsApiKey?: string | null; permissions?: unknown }>(request)
        const { sectorsApiKey } = req
        const settings = readSettings()
        // permissions only: { permissions: { sectors: 'ask', ... } }
        if (req.permissions !== undefined && sectorsApiKey === undefined) {
          writeSettings({ ...settings, permissions: { ...settings.permissions, ...cleanPermissions(req.permissions) } })
          return json(current())
        }
        if (sectorsApiKey === null) {
          delete settings.sectorsApiKey
          writeSettings(settings)
          return json(current())
        }
        const key = typeof sectorsApiKey === 'string' ? sectorsApiKey.trim() : ''
        if (!key) return json({ error: 'Kunci API kosong.' }, 400)
        try {
          await checkSectorsKey(key)
        } catch (e) {
          return json({ error: `Sectors menolak kunci ini: ${e instanceof Error ? e.message : String(e)}` }, 400)
        }
        writeSettings({ ...settings, sectorsApiKey: key })
        return json(current())
      },
    },
  },
})

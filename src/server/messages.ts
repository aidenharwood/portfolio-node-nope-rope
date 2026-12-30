import { cleanCode } from '../shared/lobbyCode.ts'
import type { ClientMessage } from '../shared/protocol.ts'
import { NAME_LENGTH, PERKS, SHOUTS, SKINS, type PerkKind } from '../shared/rules.ts'

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const whole = (v: unknown): v is number => Number.isSafeInteger(v)

export function cleanName(v: unknown): string {
  const text = typeof v === 'string' ? v.normalize('NFKC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim() : ''
  return [...text].slice(0, NAME_LENGTH).join('') || 'Noodle'
}

/** Whatever arrived, as a message that is safe to act on, or null */
export function parseMessage(text: string): ClientMessage | null {
  let m: Record<string, unknown>
  try { m = JSON.parse(text) } catch { return null }
  if (typeof m !== 'object' || m === null) return null
  const who = () => ({ name: cleanName(m.name), skin: whole(m.skin) ? Math.abs(m.skin) % SKINS.length : 0 })
  switch (m.t) {
    case 'create': return { t: 'create', ...who() }
    case 'join': return typeof m.code === 'string' ? { t: 'join', code: cleanCode(m.code), ...who() } : null
    case 'in': {
      if (!whole(m.s) || !Array.isArray(m.i) || m.i.length > 60) return null
      const inputs: [number, number, number][] = []
      for (const row of m.i) {
        if (!Array.isArray(row) || !whole(row[0]) || !finite(row[1]) || !finite(row[2])) return null
        inputs.push([row[0] & 0x3f, row[1] % (Math.PI * 2), Math.max(-1.55, Math.min(1.55, row[2]))])
      }
      return { t: 'in', s: m.s, i: inputs }
    }
    case 'shout': return whole(m.n) && m.n >= 0 && m.n < SHOUTS.length ? { t: 'shout', n: m.n } : null
    case 'pick': return typeof m.kind === 'string' && Object.hasOwn(PERKS, m.kind) ? { t: 'pick', kind: m.kind as PerkKind } : null
    case 'leave': case 'mouth': case 'tail': case 'gulp': case 'lunge': case 'hiss': case 'start': case 'next': return { t: m.t }
    default: return null
  }
}

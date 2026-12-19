export const fmtTime = (iso: string | Date) =>
  new Date(iso).toLocaleString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, day: 'numeric', month: 'short' })

export const fmtClock = (iso: string | Date) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })

export function fmtDuration(ms: number): string {
  const neg = ms < 0
  const s = Math.abs(Math.round(ms / 1000))
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
  const body = d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m ${String(sec).padStart(2, '0')}s`
  return neg ? `-${body}` : body
}

export const titleCase = (s: string) => s.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

export const CATEGORY_ICON: Record<string, string> = {
  LIFT: '🛗', WATER_SUPPLY: '💧', PLUMBING: '🚰', ELECTRICAL: '⚡', GAS: '🔥', FIRE_SAFETY: '🧯', SECURITY: '🛡️',
  HOUSEKEEPING: '🧹', PEST_CONTROL: '🪳', CIVIL: '🧱', PARKING: '🚗', OTHER: '📋',
}

/** "Meera Pillai (B-1203) + 2 others" — who raised a ticket, for every screen. */
export function reportedBy(reporters: { resident: { name: string; flatId: string } }[] | undefined, count: number) {
  const first = reporters?.[0]?.resident
  if (!first) return null
  const others = count - 1
  return `${first.name} (${first.flatId})${others > 0 ? ` + ${others} other${others === 1 ? '' : 's'}` : ''}`
}

import type { ReactNode } from 'react'
import { useTicket, type TicketDetail } from '../lib/api'
import { CATEGORY_ICON, fmtTime, titleCase } from '../lib/format'
import { StatusTracker } from './StatusTracker'
import { SafetyBadge, StatusPill } from './ui'

/** "T:B" → Tower B, "T:B:F12" → Tower B, floor 12, "F:B-1203" → Flat B-1203, "C:MAIN_GATE" → Main Gate. */
function placeOf(t: TicketDetail): string {
  const [kind, a, b] = t.locationKey.split(':')
  if (kind === 'F') return `Flat ${a}`
  if (kind === 'C') return titleCase(a)
  return b ? `Tower ${a}, floor ${b.slice(1)}` : `Tower ${a}`
}

const ESCALATED_TO: Record<number, string> = { 2: 'the facility manager', 3: 'the society committee' }

export function TicketDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: t } = useTicket(id)
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/30" onClick={onClose}>
      <aside className="scroll-thin h-full w-full max-w-2xl overflow-y-auto bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {!t ? <div className="p-6 text-sm text-slate-400">Loading…</div> : (
          <div className="space-y-6 p-6">
            <div className="flex items-start gap-3">
              <div className="text-3xl">{CATEGORY_ICON[t.category] ?? '📋'}</div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-slate-400">Ticket #{t.number}</span>
                  <StatusPill status={t.status} />
                  {t.safetyRisk && <SafetyBadge />}
                </div>
                <h2 className="mt-1 text-xl font-semibold leading-tight">{t.summary}</h2>
                <div className="mt-1 text-sm text-slate-500">{titleCase(t.category)} · {placeOf(t)}{t.asset ? ` · ${t.asset.name}` : ''}</div>
              </div>
              <button onClick={onClose} className="text-xl text-slate-400 hover:text-slate-700" aria-label="Close">✕</button>
            </div>

            <section className="rounded-xl border border-slate-200 px-2 py-5">
              <StatusTracker t={t} />
            </section>

            {t.escalationLevel >= 2 && t.status !== 'CLOSED' && (
              <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                Taking longer than expected, so it has been escalated to {ESCALATED_TO[Math.min(t.escalationLevel, 3)]}.
              </div>
            )}

            <div className="grid grid-cols-3 gap-3">
              <Info label="Vendor" value={t.vendor?.name ?? 'Not assigned yet'} />
              <Info label="Expected fix" value={t.eta ? fmtTime(t.eta) : '—'} />
              <Info label="Residents affected" value={t.reporterCount} />
            </div>

            <section>
              <h3 className="mb-2 text-sm font-semibold">Reported by</h3>
              <div className="flex flex-wrap gap-1.5">
                {t.reporters.map((r, i) => (
                  <span key={r.id} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700">
                    {i === 0 && '⭐ '}<b>{r.resident.name}</b> · {r.resident.flatId}
                  </span>
                ))}
              </div>
            </section>

            <section>
              <h3 className="mb-2 text-sm font-semibold">Messages from residents</h3>
              <ul className="space-y-1.5">
                {t.messages.map((m) => (
                  <li key={m.id} className="rounded-lg bg-slate-50 px-3 py-2 text-sm">
                    <div className="text-slate-800">{m.text}</div>
                    <div className="mt-0.5 text-xs text-slate-400">{t.reporters.find((r) => r.resident.id === m.residentId)?.resident.name ?? 'Resident'} · Flat {m.residentId.replace('R-', '')} · {fmtTime(m.createdAt)}</div>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}
      </aside>
    </div>
  )
}

function Info({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-200 p-2.5">
      <div className="text-[11px] uppercase tracking-wide text-slate-400">{label}</div>
      <div className="mt-0.5 text-sm font-semibold">{value}</div>
    </div>
  )
}

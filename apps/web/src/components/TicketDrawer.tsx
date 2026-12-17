import type { ReactNode } from 'react'
import { useFastForward, useRuns, useTicket, useTimers } from '../lib/api'
import { CATEGORY_ICON, fmtTime, titleCase } from '../lib/format'
import { RunView } from './TraceView'
import { Button, EscalationBadge, PriorityBadge, SafetyBadge, SlaTimer, StatusPill } from './ui'

const EVENT_ICON: Record<string, string> = {
  CREATED: '🆕', MERGED: '🔗', ASSIGNED: '🔧', NEEDS_TRIAGE: '🗂️', SLA_SCHEDULED: '⏲️', ESCALATED: '🔺', VENDOR_UPDATE: '💬',
  AUTO_CLOSE_SCHEDULED: '⏲️', FEEDBACK: '🗣️', REOPENED: '↩️', CLOSED: '✅', RESOLVED: '🛠️',
}

function eventText(type: string, d: Record<string, any> | null): string {
  if (!d) return ''
  switch (type) {
    case 'CREATED': return `${d.category} · ${d.priority}${d.safetyRisk ? ' · SAFETY' : ''} · ${d.locationKey}${d.containsInstructions ? ' · ⚠ injection attempt ignored' : ''}`
    case 'MERGED': return `report from ${d.residentId} (similarity ${Number(d.similarity).toFixed(3)})${d.newReporter ? '' : ' — same resident again'}`
    case 'ASSIGNED': case 'NEEDS_TRIAGE': return d.reason
    case 'SLA_SCHEDULED': return `escalation timer (level ${d.level}) at ${fmtTime(d.at)}`
    case 'AUTO_CLOSE_SCHEDULED': return `auto-close at ${fmtTime(d.at)}`
    case 'ESCALATED': return `L${d.level} → ${titleCase(d.target)}: ${d.reason}`
    case 'VENDOR_UPDATE': return `"${d.text}" → ${d.parsedStatus}${d.eta ? `, ETA ${fmtTime(d.eta)}` : ''} (${d.source})`
    case 'FEEDBACK': return `"${d.text}" → ${d.verdict}`
    case 'CLOSED': return d.reason
    case 'REOPENED': return d.reason
    default: return ''
  }
}

export function TicketDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: t } = useTicket(id)
  const { data: runs } = useRuns(id, 20)
  const { data: timers } = useTimers(id)
  const ff = useFastForward()
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/30" onClick={onClose}>
      <aside className="scroll-thin h-full w-full max-w-2xl overflow-y-auto bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {!t ? <div className="p-6 text-sm text-slate-400">Loading…</div> : (
          <div className="space-y-5 p-5">
            <div className="flex items-start gap-3">
              <div className="text-3xl">{CATEGORY_ICON[t.category]}</div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-xs text-slate-400">#{t.number}</span>
                  <PriorityBadge priority={t.priority} />
                  {t.safetyRisk && <SafetyBadge />}
                  <StatusPill status={t.status} />
                  <EscalationBadge level={t.escalationLevel} />
                </div>
                <h2 className="mt-1 text-lg font-semibold leading-tight">{t.summary}</h2>
                <div className="mt-1 text-xs text-slate-500">{titleCase(t.category)} · {t.locationKey}{t.asset ? ` · asset ${t.asset.name}` : ''} · created {fmtTime(t.createdAt)}</div>
              </div>
              <button onClick={onClose} className="text-xl text-slate-400 hover:text-slate-700">✕</button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <Stat label="SLA" value={<SlaTimer due={t.slaDueAt} status={t.status} />} />
              <Stat label="Reporters" value={<b>{t.reporterCount}</b>} />
              <Stat label="Vendor" value={t.vendor?.name ?? '—'} />
              <Stat label="ETA" value={t.eta ? fmtTime(t.eta) : '—'} />
            </div>
            {t.routingReason && <div className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">🧭 Routing: {t.routingReason}</div>}

            <section>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-semibold">Pending timers</h3>
                <Button variant="ghost" disabled={!timers?.length || ff.isPending} onClick={() => ff.mutate({ ticketId: t.id })}>⏩ Fast-forward this ticket</Button>
              </div>
              {timers?.length ? (
                <ul className="space-y-1 text-xs">{timers.map((x) => <li key={x.jobId} className="flex justify-between rounded bg-amber-50 px-2 py-1"><span>{x.kind === 'auto_close' ? 'Auto-close' : `SLA escalation (from level ${x.level})`}</span><span className="font-mono">{fmtTime(x.firesAt)}</span></li>)}</ul>
              ) : <div className="text-xs text-slate-400">No pending timers</div>}
            </section>

            <section>
              <h3 className="mb-2 text-sm font-semibold">Timeline</h3>
              <ol className="relative space-y-2 border-l border-slate-200 pl-4">
                {t.events.map((e) => (
                  <li key={e.id} className="text-xs">
                    <span className="absolute -left-2 grid h-4 w-4 place-items-center rounded-full bg-white text-[10px]">{EVENT_ICON[e.type] ?? '•'}</span>
                    <div className="flex gap-2"><b>{titleCase(e.type)}</b><span className="text-slate-400">{fmtTime(e.createdAt)} · {e.actor}</span></div>
                    <div className="text-slate-600">{eventText(e.type, e.data as Record<string, unknown> | null)}</div>
                  </li>
                ))}
              </ol>
            </section>

            <section>
              <h3 className="mb-2 text-sm font-semibold">Reports ({t.messages.length})</h3>
              <ul className="scroll-thin max-h-56 space-y-1 overflow-y-auto text-xs">
                {t.messages.map((m) => (
                  <li key={m.id} className="flex gap-2 rounded bg-slate-50 px-2 py-1">
                    <span className="shrink-0 font-mono text-slate-400">{m.residentId.replace('R-', '')}</span>
                    <span className="flex-1">{m.text}</span>
                    <span className="shrink-0 text-[10px] text-slate-400">{m.parseSource}{m.similarity !== null ? ` · ${m.similarity.toFixed(2)}` : ''}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section>
              <h3 className="mb-2 text-sm font-semibold">Agent trace</h3>
              <div className="space-y-2">{runs?.map((r, i) => <RunView key={r.id} run={r} defaultOpen={i === runs.length - 1 && runs.length === 1} />)}</div>
            </section>
          </div>
        )}
      </aside>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return <div className="rounded-lg border border-slate-200 p-2"><div className="text-[10px] uppercase tracking-wide text-slate-400">{label}</div><div className="mt-0.5 truncate text-sm">{value}</div></div>
}

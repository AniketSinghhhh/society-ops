import type { TicketDetail, TicketEvent } from '../lib/api'
import { cx } from '../lib/cx'
import { fmtTime } from '../lib/format'

interface Step {
  label: string
  at: string | null
  note?: string
}

const STARTED = ['IN_PROGRESS', 'AWAITING_PARTS', 'RESOLVED', 'CLOSED']
const FIXED = ['RESOLVED', 'CLOSED']

const last = (events: TicketEvent[], pred: (e: TicketEvent) => boolean) => [...events].reverse().find(pred) ?? null

/** Five plain-language steps a resident understands, derived from the ticket and its events. */
function stepsFor(t: TicketDetail): { steps: Step[]; done: number } {
  const ev = t.events
  const reopened = last(ev, (e) => e.type === 'REOPENED')
  const since = (e: TicketEvent) => !reopened || e.createdAt >= reopened.createdAt
  const assigned = last(ev, (e) => e.type === 'ASSIGNED')
  const firstUpdate = ev.find((e) => e.type === 'VENDOR_UPDATE' && since(e))
  const fixedUpdate = last(ev, (e) => e.type === 'VENDOR_UPDATE' && e.data?.parsedStatus === 'RESOLVED')

  const steps: Step[] = [
    { label: 'Reported', at: t.createdAt, note: t.reporterCount > 1 ? `${t.reporterCount} residents reported this` : undefined },
    {
      label: 'Assigned',
      at: t.vendorId ? (assigned?.createdAt ?? t.createdAt) : null,
      note: t.vendor?.name ?? (t.status === 'NEEDS_TRIAGE' ? 'Manager is choosing a vendor' : undefined),
    },
    {
      label: 'Work started',
      at: STARTED.includes(t.status) ? (firstUpdate?.createdAt ?? reopened?.createdAt ?? null) : null,
      note:
        t.status === 'AWAITING_PARTS'
          ? `Waiting for parts${t.eta ? ` · ETA ${fmtTime(t.eta)}` : ''}`
          : reopened && !FIXED.includes(t.status)
            ? 'Reopened: the problem came back'
            : t.eta && !FIXED.includes(t.status)
              ? `ETA ${fmtTime(t.eta)}`
              : undefined,
    },
    {
      label: 'Fixed',
      at: FIXED.includes(t.status) ? (t.resolvedAt ?? fixedUpdate?.createdAt ?? null) : null,
      note: t.status === 'RESOLVED' ? 'Waiting for resident confirmation' : undefined,
    },
    {
      label: 'Closed',
      at: t.status === 'CLOSED' ? t.closedAt : null,
      note:
        t.status === 'CLOSED'
          ? t.closeReason === 'RESIDENT_CONFIRMED' ? 'Confirmed by resident' : 'Closed automatically after 48 h'
          : undefined,
    },
  ]

  const reached = t.status === 'CLOSED' ? 5 : FIXED.includes(t.status) ? 4 : STARTED.includes(t.status) ? 3 : t.vendorId ? 2 : 1
  return { steps, done: reached }
}

export function StatusTracker({ t }: { t: TicketDetail }) {
  const { steps, done } = stepsFor(t)
  return (
    <ol className="grid grid-cols-5">
      {steps.map((s, i) => {
        const complete = i < done
        const current = i === done
        return (
          <li key={s.label} className="relative flex flex-col items-center px-1 text-center">
            {i > 0 && <span className={cx('absolute right-1/2 top-3 h-0.5 w-full -translate-y-1/2', i < done ? 'bg-emerald-500' : 'bg-slate-200')} />}
            <span
              className={cx(
                'relative z-10 grid h-6 w-6 place-items-center rounded-full border-2 text-xs font-bold',
                complete ? 'border-emerald-500 bg-emerald-500 text-white' : current ? 'border-emerald-500 bg-white text-emerald-600' : 'border-slate-300 bg-white text-slate-300',
              )}
            >
              {complete ? '✓' : i + 1}
            </span>
            <span className={cx('mt-2 text-sm', complete || current ? 'font-semibold text-slate-900' : 'text-slate-400')}>{s.label}</span>
            {complete && s.at && <span className="text-xs font-bold text-slate-800">{fmtTime(s.at)}</span>}
            {current && !complete && <span className="text-xs font-medium text-emerald-700">Next</span>}
            {s.note && (complete || current) && <span className="mt-0.5 text-[11px] leading-tight text-slate-500">{s.note}</span>}
          </li>
        )
      })}
    </ol>
  )
}

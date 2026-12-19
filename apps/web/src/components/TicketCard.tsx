import type { Ticket } from '../lib/api'
import { CATEGORY_ICON, fmtTime, reportedBy } from '../lib/format'
import { EscalationBadge, PriorityBadge, SafetyBadge, SlaTimer, StatusPill } from './ui'
import { cx } from '../lib/cx'

export function TicketCard({ t, onClick, showVendor = true, selected }: { t: Ticket; onClick?: () => void; showVendor?: boolean; selected?: boolean }) {
  return (
    <button onClick={onClick} className={cx('w-full rounded-lg border bg-white p-3 text-left shadow-sm transition hover:shadow-md', t.safetyRisk ? 'border-red-300' : 'border-slate-200', selected && 'ring-2 ring-brand-500')}>
      <div className="flex items-center gap-1.5">
        <PriorityBadge priority={t.priority} />
        {t.safetyRisk && <SafetyBadge />}
        <span className="text-[11px] font-mono text-slate-400">#{t.number}</span>
        <span className="ml-auto"><StatusPill status={t.status} /></span>
      </div>
      <div className="mt-1.5 flex items-start gap-1.5 text-sm font-medium leading-snug text-slate-800">
        <span>{CATEGORY_ICON[t.category] ?? '📋'}</span>
        <span>{t.summary}</span>
      </div>
      {reportedBy(t.reporters, t.reporterCount) && (
        <div className="mt-1 truncate text-[11px] text-slate-500">🙋 Reported by <span className="font-semibold text-slate-700">{reportedBy(t.reporters, t.reporterCount)}</span></div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
        <span title="residents who reported this" className={cx('font-semibold', t.reporterCount > 1 && 'text-brand-700')}>👥 {t.reporterCount}</span>
        {showVendor && <span className="truncate">🔧 {t.vendor?.name ?? 'unassigned'}</span>}
        {t.eta && t.status !== 'CLOSED' && <span>ETA {fmtTime(t.eta)}</span>}
      </div>
      <div className="mt-1.5 flex items-center gap-2">
        <SlaTimer due={t.slaDueAt} status={t.status} />
        <EscalationBadge level={t.escalationLevel} />
      </div>
    </button>
  )
}

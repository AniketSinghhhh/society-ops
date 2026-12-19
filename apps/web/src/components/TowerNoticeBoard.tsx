import { useJoinTicket, useTowerNotices, type TowerNotice } from '../lib/api'
import { CATEGORY_ICON, fmtTime, reportedBy, titleCase } from '../lib/format'
import { cx } from '../lib/cx'
import { useNow } from '../lib/useNow'
import { Card, SafetyBadge, StatusPill } from './ui'

const NEW_MS = 30 * 60_000

function place(n: TowerNotice) {
  if (n.scope === 'COMMON') return n.commonArea ? titleCase(n.commonArea) : 'Common area'
  if (n.scope === 'FLOOR' && n.floor != null) return `Floor ${n.floor}`
  return 'Whole tower'
}

/**
 * Shared problems in the resident's tower (plus common areas), so people see a
 * ticket already exists before reporting it again. "Me too" adds the resident
 * to that ticket; the confirmation with the ticket number arrives in the chat.
 */
export function TowerNoticeBoard({ towerId, residentId }: { towerId: string; residentId: string }) {
  const { data: notices } = useTowerNotices(towerId, residentId)
  const join = useJoinTicket()
  const now = useNow(30_000)

  return (
    <Card className="mb-4 p-4">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="text-base font-semibold">📢 Tower {towerId} notice board</h2>
        <span className="text-xs text-slate-400">already reported problems</span>
      </div>
      {!notices?.length ? (
        <p className="text-sm text-slate-500">No open problems in Tower {towerId} or the common areas right now.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {notices.map((n) => {
            const isNew = now - new Date(n.createdAt).getTime() < NEW_MS
            const pending = join.isPending && join.variables?.ticketId === n.id
            return (
              <li key={n.id} className={cx('flex items-start gap-3 py-2.5', n.priority === 'P1' && '-mx-2 rounded-lg bg-red-50 px-2 ring-1 ring-red-200')}>
                <span className="mt-0.5 text-lg leading-none">{CATEGORY_ICON[n.category] ?? '📋'}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-mono text-slate-400">#{n.number}</span>
                    {isNew && <span className="rounded bg-brand-100 px-1.5 py-0.5 text-[10px] font-bold text-brand-700">NEW</span>}
                    {n.priority === 'P1' && <span className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">🚨 CRITICAL</span>}
                    {n.safetyRisk && <SafetyBadge />}
                    <StatusPill status={n.status} />
                  </div>
                  <div className="mt-0.5 text-sm font-medium text-slate-800">{n.summary}</div>
                  {n.reporters[0] && <div className="text-[11px] text-slate-500">🙋 Reported by <span className="font-semibold text-slate-700">{reportedBy(n.reporters, n.reporterCount)}</span></div>}
                  <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] text-slate-500">
                    <span>{place(n)}</span>
                    <span className="font-semibold">👥 {n.reporterCount} affected</span>
                    <span>🔧 {n.vendorName ?? 'manager reviewing'}</span>
                    {n.status !== 'RESOLVED' && <span>expected by <b>{fmtTime(n.expectedBy)}</b></span>}
                  </div>
                </div>
                {n.joined ? (
                  <span className="shrink-0 rounded-md bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700">✓ You're on this</span>
                ) : (
                  <button
                    onClick={() => join.mutate({ residentId, ticketId: n.id })}
                    disabled={pending}
                    className={cx('shrink-0 rounded-md border border-brand-600 px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50', pending && 'opacity-50')}
                    title="Add me to this ticket instead of reporting it again"
                  >
                    🙋 Me too
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

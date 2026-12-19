import { useState } from 'react'
import { Chat } from '../components/Chat'
import { Button, Card, Empty, EscalationBadge, PriorityBadge, SafetyBadge, SlaTimer, StatusPill } from '../components/ui'
import { cx } from '../lib/cx'
import { useInbox, useSendVendorMessage, useVendors, http, type Ticket } from '../lib/api'
import { useQuery } from '@tanstack/react-query'
import { CATEGORY_ICON, fmtTime, reportedBy } from '../lib/format'
import { useIdentity } from '../lib/identity-context'

const QUICK = ['On the way, 30 min mein pahunch raha hoon', 'Parts aayenge kal subah', '2 ghante mein ho jayega', 'Ho gaya, fixed ✅', 'Need society approval for the quotation']

function JobCard({ t, vendorId }: { t: Ticket; vendorId: string }) {
  const [text, setText] = useState('')
  const send = useSendVendorMessage()
  const submit = (msg: string) => {
    if (!msg.trim()) return
    send.mutate({ vendorId, ticketId: t.id, text: msg.trim() })
    setText('')
  }
  return (
    <Card className={cx('p-4', t.safetyRisk && 'border-red-300')}>
      <div className="flex items-center gap-1.5">
        <PriorityBadge priority={t.priority} />
        {t.safetyRisk && <SafetyBadge />}
        <span className="font-mono text-xs text-slate-400">#{t.number}</span>
        <EscalationBadge level={t.escalationLevel} />
        <span className="ml-auto"><StatusPill status={t.status} /></span>
      </div>
      <div className="mt-2 text-base font-semibold">{CATEGORY_ICON[t.category]} {t.summary}</div>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
        <span>👥 {t.reporterCount} resident{t.reporterCount === 1 ? '' : 's'} affected</span>
        {t.reporters?.[0] && <span>🙋 Reported by <b className="text-slate-700">{reportedBy(t.reporters, t.reporterCount)}</b></span>}
        {t.flatId && <span>Flat {t.flatId}</span>}
        <span>Due {fmtTime(t.slaDueAt)}</span>
        {t.eta && <span>Your ETA {fmtTime(t.eta)}</span>}
      </div>
      <div className="mt-2"><SlaTimer due={t.slaDueAt} status={t.status} /></div>
      {t.status === 'RESOLVED' ? (
        <div className="mt-3 rounded-md bg-teal-50 px-3 py-2 text-xs text-teal-800">Waiting for residents to confirm the fix (auto-closes after 48h).</div>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {QUICK.map((q) => <button key={q} onClick={() => submit(q)} className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] text-slate-700 hover:bg-slate-200">{q}</button>)}
          </div>
          <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); submit(text) }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder='Status update in your words, e.g. "parts aayenge kal"' className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm outline-none focus:border-brand-500" />
            <Button disabled={send.isPending || !text.trim()}>Send</Button>
          </form>
        </>
      )}
    </Card>
  )
}

export function VendorView() {
  const { data: vendors } = useVendors()
  const { vendorId, setVendorId: choose } = useIdentity()
  const vendor = vendors?.find((v) => v.id === vendorId)
  const { data: jobs } = useQuery({ queryKey: ['tickets', 'vendor-jobs', vendorId], queryFn: () => http.get<Ticket[]>(`/vendors/${vendorId}/jobs`).then((r) => r.data), refetchInterval: 2000 })
  const { data: inbox } = useInbox(`vendor:${vendorId}`)

  return (
    <div className="grid h-[calc(100vh-88px)] min-h-[560px] gap-4 lg:grid-cols-[1fr_minmax(360px,420px)]">
      <div className="scroll-thin min-h-0 space-y-3 overflow-y-auto">
        <Card className="flex flex-wrap items-center gap-3 p-3">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">Vendor</span>
          <select value={vendorId} onChange={(e) => choose(e.target.value)} className="rounded-md border border-slate-300 px-2 py-1 text-sm">
            {vendors?.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
          {vendor && <span className="text-xs text-slate-500">{vendor.categories.join(', ').toLowerCase().replace(/_/g, ' ')} · {vendor.onCall24x7 ? '24×7 on-call' : `${vendor.workStartHour}:00–${vendor.workEndHour}:00 IST`}</span>}
        </Card>
        <h2 className="text-lg font-semibold">Assigned jobs <span className="text-sm font-normal text-slate-400">({jobs?.length ?? 0})</span></h2>
        {jobs?.length ? jobs.map((t) => <JobCard key={t.id} t={t} vendorId={vendorId} />) : <Empty>No open jobs for this vendor.</Empty>}
      </div>
      <div className="min-h-0">
        <Chat title="SocietyOps Dispatch" subtitle={vendor?.name} messages={inbox ?? []} mine="IN" readOnly />
      </div>
    </div>
  )
}

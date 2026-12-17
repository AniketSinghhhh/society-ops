import { useMemo, useState } from 'react'
import { Chat } from '../components/Chat'
import { TicketCard } from '../components/TicketCard'
import { TicketDrawer } from '../components/TicketDrawer'
import { RunView } from '../components/TraceView'
import { Button, Card, Empty, JsonView, Tabs } from '../components/ui'
import { cx } from '../lib/cx'
import {
  useBurst, useFastForward, useGraph, useHealth, useInbox, useInsights, useOutage, useReset, useRunInsights, useRuns, useTickets, useTimers,
  type Ticket,
} from '../lib/api'
import { fmtTime, titleCase } from '../lib/format'
import { useNow } from '../lib/useNow'

type Tab = 'board' | 'escalations' | 'insights' | 'trace' | 'system'

const COLUMNS: { title: string; statuses: string[]; hint: string }[] = [
  { title: 'New / triage', statuses: ['OPEN', 'NEEDS_TRIAGE'], hint: 'not yet with a vendor' },
  { title: 'Assigned', statuses: ['ASSIGNED'], hint: 'vendor notified' },
  { title: 'In progress', statuses: ['IN_PROGRESS', 'AWAITING_PARTS'], hint: 'vendor working' },
  { title: 'Resolved', statuses: ['RESOLVED'], hint: 'awaiting resident confirmation' },
  { title: 'Closed', statuses: ['CLOSED'], hint: 'confirmed or auto-closed' },
]

function DemoBar() {
  const [tower, setTower] = useState('B')
  const burst = useBurst()
  const ff = useFastForward()
  const outage = useOutage()
  const reset = useReset()
  const { data: health } = useHealth()
  const { data: timers } = useTimers()
  const [note, setNote] = useState<string | null>(null)
  return (
    <Card className="flex flex-wrap items-center gap-2 border-dashed bg-amber-50/60 p-2.5">
      <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-900">Demo controls</span>
      <div className="flex items-center gap-1">
        <select value={tower} onChange={(e) => setTower(e.target.value)} className="rounded-md border border-slate-300 bg-white px-1.5 py-1 text-sm">
          {['A', 'B', 'C', 'D', 'E', 'F'].map((t) => <option key={t}>{t}</option>)}
        </select>
        <Button disabled={burst.isPending} onClick={() => burst.mutate({ towerId: tower, count: 30, spreadSeconds: 20 }, { onSuccess: () => setNote(`30 "no water" messages from Tower ${tower} arriving over 20s…`) })}>
          💥 Simulate burst (30)
        </Button>
      </div>
      <Button variant="ghost" disabled={ff.isPending || !timers?.length} onClick={() => ff.mutate({}, { onSuccess: (r: any) => setNote(`Fired ${r.data.promoted.length} pending timer(s)`) })} title="Fire every pending SLA / auto-close timer now">
        ⏩ Fast-forward SLA timers ({timers?.length ?? 0})
      </Button>
      <label className="flex items-center gap-1 text-sm">
        <span className="text-slate-600">LLM:</span>
        <select value={health?.llm.outage ?? 'none'} onChange={(e) => outage.mutate({ mode: e.target.value })} className={cx('rounded-md border px-1.5 py-1 text-sm', health?.llm.outage !== 'none' ? 'border-red-400 bg-red-50 text-red-700' : 'border-slate-300 bg-white')}>
          <option value="none">healthy</option>
          <option value="rate_limit">primary rate-limited (429)</option>
          <option value="primary">primary down → fallback model</option>
          <option value="all">all models down → rules</option>
        </select>
      </label>
      <Button variant="subtle" className="ml-auto" disabled={reset.isPending} onClick={() => { if (confirm('Clear all live tickets, messages and timers? (seed history is kept)')) reset.mutate(undefined, { onSuccess: () => setNote('Demo reset') }) }}>
        ↺ Reset demo
      </Button>
      {note && <div className="w-full text-xs text-amber-900">{note}</div>}
    </Card>
  )
}

function Board({ tickets, onOpen }: { tickets: Ticket[]; onOpen: (id: string) => void }) {
  const now = useNow(5000)
  const stats = useMemo(() => {
    const open = tickets.filter((t) => t.status !== 'CLOSED')
    return {
      open: open.length,
      breached: open.filter((t) => t.status !== 'RESOLVED' && new Date(t.slaDueAt).getTime() < now).length,
      safety: open.filter((t) => t.safetyRisk).length,
      reports: tickets.reduce((a, t) => a + t.reporterCount, 0),
      merged: tickets.reduce((a, t) => a + t.reporterCount - 1, 0),
    }
  }, [tickets, now])
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Kpi label="Open tickets" value={stats.open} />
        <Kpi label="SLA breached" value={stats.breached} tone={stats.breached ? 'bad' : undefined} />
        <Kpi label="Safety open" value={stats.safety} tone={stats.safety ? 'bad' : undefined} />
        <Kpi label="Resident reports" value={stats.reports} />
        <Kpi label="Duplicates merged" value={stats.merged} tone="good" />
      </div>
      <div className="grid gap-3 lg:grid-cols-5">
        {COLUMNS.map((c) => {
          const items = tickets.filter((t) => c.statuses.includes(t.status)).sort((a, b) => Number(b.safetyRisk) - Number(a.safetyRisk) || a.priority.localeCompare(b.priority) || a.slaDueAt.localeCompare(b.slaDueAt))
          const shown = c.title === 'Closed' ? items.slice(0, 8) : items
          return (
            <div key={c.title} className="flex min-h-[200px] flex-col rounded-xl bg-slate-100/80 p-2">
              <div className="mb-2 flex items-baseline justify-between px-1">
                <span className="text-sm font-semibold">{c.title}</span>
                <span className="text-xs text-slate-400">{items.length} · {c.hint}</span>
              </div>
              <div className="space-y-2">{shown.length ? shown.map((t) => <TicketCard key={t.id} t={t} onClick={() => onOpen(t.id)} />) : <div className="p-3 text-center text-xs text-slate-400">—</div>}</div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Kpi({ label, value, tone }: { label: string; value: number; tone?: 'bad' | 'good' }) {
  return (
    <Card className="px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-slate-400">{label}</div>
      <div className={cx('text-2xl font-bold tabular-nums', tone === 'bad' ? 'text-red-600' : tone === 'good' ? 'text-brand-700' : 'text-slate-800')}>{value}</div>
    </Card>
  )
}

function Escalations() {
  const { data: mgr } = useInbox('manager')
  const { data: com } = useInbox('committee')
  return (
    <div className="grid h-[calc(100vh-250px)] min-h-[480px] gap-4 lg:grid-cols-2">
      <Chat title="Facility Manager inbox" subtitle="safety alerts · level-2 escalations · triage" messages={mgr ?? []} mine="IN" readOnly />
      <Chat title="RWA Committee inbox" subtitle="level-3 escalations · weekly insights" messages={com ?? []} mine="IN" readOnly />
    </div>
  )
}

function Insights() {
  const { data: report } = useInsights()
  const run = useRunInsights()
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Button disabled={run.isPending} onClick={() => run.mutate()}>{run.isPending ? 'Computing…' : '📊 Run insights now'}</Button>
        <span className="text-xs text-slate-500">Scheduled weekly (Mon 09:00 IST). Numbers are computed in SQL; the LLM only writes the summary.</span>
        {report && <span className="ml-auto text-xs text-slate-400">last run {fmtTime(report.createdAt)} · summary by {report.summarySource}</span>}
      </div>
      {!report ? <Empty>No report yet — run it now.</Empty> : (
        <>
          <Card className="border-brand-200 bg-brand-50/50 p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-brand-700">Committee summary</div>
            <div className="mt-1 text-lg font-semibold">{report.summary.headline}</div>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{report.summary.bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>
            {report.summary.recommendations.length > 0 && (
              <div className="mt-3 text-sm"><b>Recommended:</b><ul className="mt-1 list-decimal space-y-1 pl-5">{report.summary.recommendations.map((r, i) => <li key={i}>{r}</li>)}</ul></div>
            )}
          </Card>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-4">
              <h3 className="font-semibold">🔁 Recurring failures <span className="text-xs font-normal text-slate-400">(≥{report.data.minFailures} in {report.data.windowDays} days)</span></h3>
              {report.data.recurring.length ? (
                <table className="mt-2 w-full text-sm">
                  <thead><tr className="text-left text-xs text-slate-400"><th>Asset</th><th>Failures</th><th>Last</th><th>Avg fix</th></tr></thead>
                  <tbody>{report.data.recurring.map((r) => (
                    <tr key={r.assetId} className="border-t border-slate-100"><td className="py-1.5 font-medium">{r.assetName}</td><td><span className="rounded bg-red-100 px-1.5 font-bold text-red-700">{r.failures}×</span></td><td className="text-xs">{fmtTime(r.lastAt)}</td><td className="text-xs">{r.avgHoursToFix ?? '—'}h</td></tr>
                  ))}</tbody>
                </table>
              ) : <div className="mt-2 text-sm text-slate-400">None</div>}
              {report.data.hotspots.length > 0 && (
                <div className="mt-4">
                  <div className="text-xs font-semibold uppercase text-slate-400">Hotspots (tower × category)</div>
                  <div className="mt-1 flex flex-wrap gap-1.5">{report.data.hotspots.map((h, i) => <span key={i} className="rounded-full bg-slate-100 px-2 py-0.5 text-xs">{h.towerId ? `Tower ${h.towerId}` : 'Common'} · {titleCase(h.category)} · {h.tickets}</span>)}</div>
                </div>
              )}
            </Card>
            <Card className="p-4">
              <h3 className="font-semibold">🧾 Vendor SLA performance <span className="text-xs font-normal text-slate-400">({report.data.windowDays} days)</span></h3>
              <div className="mt-2 space-y-2">
                {report.data.vendors.filter((v) => v.tickets > 0).map((v) => {
                  const pct = v.pctWithinSla ?? 0
                  return (
                    <div key={v.vendorId}>
                      <div className="flex justify-between text-xs"><span className="font-medium">{v.vendorName}</span><span className="text-slate-500">{v.pctWithinSla ?? '—'}% on time · {v.breached} breached · median {v.medianHoursToResolve ?? '—'}h · {v.tickets} jobs</span></div>
                      <div className="mt-1 h-2 rounded-full bg-slate-100"><div className={cx('h-2 rounded-full', pct >= 80 ? 'bg-emerald-500' : pct >= 60 ? 'bg-amber-500' : 'bg-red-500')} style={{ width: `${pct}%` }} /></div>
                    </div>
                  )
                })}
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  )
}

function Trace() {
  const { data: runs } = useRuns(null, 40)
  const { data: graph } = useGraph()
  const [filter, setFilter] = useState('all')
  const shown = runs?.filter((r) => filter === 'all' || r.trigger === filter) ?? []
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <h3 className="font-semibold">Agent runs</h3>
          <select value={filter} onChange={(e) => setFilter(e.target.value)} className="rounded-md border border-slate-300 px-1.5 py-1 text-xs">
            {['all', 'inbound_message', 'vendor_update', 'sla_breach', 'resident_feedback', 'auto_close'].map((f) => <option key={f}>{f}</option>)}
          </select>
          <span className="text-xs text-slate-400">every node, tool call and LLM call, with inputs and outputs — click to expand</span>
        </div>
        {shown.length ? shown.map((r) => <RunView key={r.id} run={r} />) : <Empty>No agent runs yet.</Empty>}
      </div>
      <Card className="h-fit p-3">
        <div className="mb-2 text-sm font-semibold">LangGraph structure</div>
        <div className="text-xs text-slate-500">One graph; every event (message, vendor update, SLA breach, feedback, auto-close) re-enters it. The LLM only produces typed data; tools are invoked by nodes.</div>
        <pre className="scroll-thin mt-2 max-h-[480px] overflow-auto rounded bg-slate-50 p-2 text-[10px] leading-snug">{graph?.mermaid ?? '…'}</pre>
      </Card>
    </div>
  )
}

function System() {
  const { data } = useHealth()
  if (!data) return null
  const s = data.llm.stats
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="p-4">
        <h3 className="font-semibold">LLM</h3>
        <dl className="mt-2 space-y-1 text-sm">
          <Row k="provider" v={data.llm.provider} /><Row k="primary model" v={data.llm.primaryModel ?? '—'} /><Row k="fallback model" v={data.llm.fallbackModel ?? '—'} />
          <Row k="queue limiter" v={`${data.llm.maxRps} calls/s`} /><Row k="simulated outage" v={data.llm.outage} />
        </dl>
        <h4 className="mt-4 text-xs font-semibold uppercase text-slate-400">Calls (since Redis start)</h4>
        <dl className="mt-1 space-y-1 text-sm">
          <Row k="primary model ok" v={s.primary_ok ?? 0} /><Row k="fallback model ok" v={s.fallback_model_ok ?? 0} /><Row k="rule-based fallback" v={s.rule_fallback ?? 0} />
          <Row k="skipped (dedupe fast path)" v={s.skipped_fastpath ?? 0} /><Row k="failed after retries" v={s.failed ?? 0} />
        </dl>
      </Card>
      <Card className="p-4">
        <h3 className="font-semibold">Embeddings (local)</h3>
        <dl className="mt-2 space-y-1 text-sm"><Row k="model" v={data.embeddings.model} /><Row k="cache hits" v={data.embeddings.hits} /><Row k="computed" v={data.embeddings.misses} /><Row k="in-memory cache" v={data.embeddings.lruSize} /></dl>
      </Card>
      <Card className="p-4">
        <h3 className="font-semibold">Queues (BullMQ)</h3>
        <JsonView value={data.queues} />
      </Card>
    </div>
  )
}

function Row({ k, v }: { k: string; v: string | number }) {
  return <div className="flex justify-between gap-3"><dt className="text-slate-500">{k}</dt><dd className="truncate font-mono text-xs">{v}</dd></div>
}

export function ManagerView() {
  const [tab, setTab] = useState<Tab>('board')
  const [openId, setOpenId] = useState<string | null>(null)
  const { data: tickets } = useTickets({ includeClosed: true })
  const { data: mgr } = useInbox('manager')
  return (
    <div className="space-y-3">
      <DemoBar />
      <div className="flex items-center gap-3">
        <Tabs<Tab>
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'board', label: 'Ticket board' },
            { id: 'escalations', label: <>Escalations {mgr?.length ? <span className="ml-1 rounded-full bg-orange-500 px-1.5 text-[10px] text-white">{mgr.length}</span> : null}</> },
            { id: 'insights', label: 'Insights' },
            { id: 'trace', label: 'Agent trace' },
            { id: 'system', label: 'System' },
          ]}
        />
      </div>
      {tab === 'board' && <Board tickets={tickets ?? []} onOpen={setOpenId} />}
      {tab === 'escalations' && <Escalations />}
      {tab === 'insights' && <Insights />}
      {tab === 'trace' && <Trace />}
      {tab === 'system' && <System />}
      {openId && <TicketDrawer id={openId} onClose={() => setOpenId(null)} />}
    </div>
  )
}

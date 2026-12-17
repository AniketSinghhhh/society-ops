import { useState } from 'react'
import type { AgentRun, AuditLog } from '../lib/api'
import { fmtClock } from '../lib/format'
import { JsonView } from './ui'
import { cx } from '../lib/cx'

const KIND_STYLE: Record<AuditLog['kind'], string> = {
  NODE: 'bg-slate-800 text-white',
  TOOL: 'bg-brand-600 text-white',
  LLM: 'bg-violet-600 text-white',
  DECISION: 'bg-amber-500 text-white',
}

function LogRow({ log }: { log: AuditLog }) {
  const [open, setOpen] = useState(false)
  return (
    <div className={cx('rounded-md border', log.error ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white')}>
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs">
        <span className={cx('w-16 rounded px-1 py-0.5 text-center text-[10px] font-bold', KIND_STYLE[log.kind])}>{log.kind}</span>
        <span className="font-mono font-semibold">{log.name}</span>
        {log.error && <span className="truncate text-red-600">✖ {log.error}</span>}
        <span className="ml-auto text-[10px] text-slate-400">{log.durationMs !== null ? `${log.durationMs} ms` : ''}</span>
        <span className="text-slate-400">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="grid gap-2 border-t border-slate-100 p-2 md:grid-cols-2">
          <div><div className="mb-1 text-[10px] font-semibold uppercase text-slate-400">input</div><JsonView value={log.input} /></div>
          <div><div className="mb-1 text-[10px] font-semibold uppercase text-slate-400">output</div><JsonView value={log.output} /></div>
        </div>
      )}
    </div>
  )
}

export function RunView({ run, defaultOpen }: { run: AgentRun; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(Boolean(defaultOpen))
  const path = run.logs.filter((l) => l.kind === 'NODE').map((l) => l.name)
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50">
      <button onClick={() => setOpen(!open)} className="flex w-full flex-col gap-1 px-3 py-2 text-left">
        <div className="flex items-center gap-2 text-xs">
          <span className={cx('rounded px-1.5 py-0.5 font-mono text-[10px] font-bold', run.status === 'FAILED' ? 'bg-red-100 text-red-700' : run.status === 'RUNNING' ? 'bg-sky-100 text-sky-700' : 'bg-emerald-100 text-emerald-700')}>{run.trigger}</span>
          <span className="truncate font-medium text-slate-700">{run.outcome ?? '…'}</span>
          <span className="ml-auto shrink-0 text-[10px] text-slate-400">{fmtClock(run.startedAt)}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1 text-[10px] text-slate-500">
          {path.map((n, i) => (
            <span key={i} className="flex items-center gap-1">
              {i > 0 && <span className="text-slate-300">→</span>}
              <span className="rounded bg-white px-1 py-0.5 font-mono ring-1 ring-slate-200">{n}</span>
            </span>
          ))}
        </div>
      </button>
      {open && <div className="space-y-1 border-t border-slate-200 p-2">{run.logs.map((l) => <LogRow key={l.id} log={l} />)}</div>}
    </div>
  )
}

import type { ReactNode } from 'react'
import { fmtDuration, titleCase } from '../lib/format'
import { cx } from '../lib/cx'
import { PRIORITY_LABEL } from '../lib/priority'
import { useNow } from '../lib/useNow'

// cx re-exported for convenience

const STATUS_STYLE: Record<string, string> = {
  OPEN: 'bg-sky-100 text-sky-800',
  NEEDS_TRIAGE: 'bg-amber-100 text-amber-800',
  ASSIGNED: 'bg-indigo-100 text-indigo-800',
  IN_PROGRESS: 'bg-violet-100 text-violet-800',
  AWAITING_PARTS: 'bg-orange-100 text-orange-800',
  RESOLVED: 'bg-teal-100 text-teal-800',
  CLOSED: 'bg-slate-200 text-slate-600',
}

export function StatusPill({ status }: { status: string }) {
  return <span className={cx('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold', STATUS_STYLE[status] ?? 'bg-slate-100')}>{titleCase(status)}</span>
}

const PRIORITY_STYLE: Record<string, string> = {
  P1: 'bg-red-600 text-white',
  P2: 'bg-orange-500 text-white',
  P3: 'bg-amber-200 text-amber-900',
  P4: 'bg-slate-200 text-slate-700',
}

export function PriorityBadge({ priority }: { priority: string }) {
  return <span className={cx('rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide', PRIORITY_STYLE[priority])}>{PRIORITY_LABEL[priority] ?? priority}</span>
}


export function SafetyBadge() {
  return <span className="animate-pulse rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700 ring-1 ring-red-300">SAFETY</span>
}

export function EscalationBadge({ level }: { level: number }) {
  if (!level) return null
  const label = ['', 'Vendor reminded', 'Escalated to manager', 'Escalated to committee'][level]
  const style = ['', 'bg-yellow-100 text-yellow-800', 'bg-orange-100 text-orange-800', 'bg-red-100 text-red-800'][level]
  return <span className={cx('rounded px-1.5 py-0.5 text-[10px] font-semibold', style)}>▲ {label}</span>
}

/** Live countdown to the SLA target; red once breached. */
export function SlaTimer({ due, status, compact }: { due: string; status: string; compact?: boolean }) {
  const now = useNow()
  if (status === 'CLOSED' || status === 'RESOLVED') return null
  const left = new Date(due).getTime() - now
  const breached = left < 0
  const warn = !breached && left < 30 * 60_000
  return (
    <span className={cx('inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums', breached ? 'text-red-600' : warn ? 'text-amber-600' : 'text-slate-600')}>
      ⏱ {breached ? `overdue by ${fmtDuration(-left)}` : compact ? fmtDuration(left) : `fix due in ${fmtDuration(left)}`}
    </span>
  )
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('rounded-xl border border-slate-200 bg-white shadow-sm', className)}>{children}</div>
}

export function Button({ children, onClick, variant = 'primary', disabled, className, title }: { children: ReactNode; onClick?: () => void; variant?: 'primary' | 'ghost' | 'danger' | 'subtle'; disabled?: boolean; className?: string; title?: string }) {
  const v = {
    primary: 'bg-brand-600 text-white hover:bg-brand-700',
    ghost: 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
    danger: 'bg-red-600 text-white hover:bg-red-700',
    subtle: 'bg-slate-100 text-slate-700 hover:bg-slate-200',
  }[variant]
  return (
    <button title={title} disabled={disabled} onClick={onClick} className={cx('inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50', v, className)}>
      {children}
    </button>
  )
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
      {tabs.map((t) => (
        <button key={t.id} onClick={() => onChange(t.id)} className={cx('rounded-md px-3 py-1.5 text-sm font-medium transition', value === t.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800')}>
          {t.label}
        </button>
      ))}
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-400">{children}</div>
}

export function JsonView({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <span className="text-slate-400">—</span>
  return <pre className="scroll-thin max-h-72 overflow-auto rounded-md bg-slate-900 p-2.5 text-[11px] leading-relaxed text-emerald-100">{JSON.stringify(value, null, 2)}</pre>
}

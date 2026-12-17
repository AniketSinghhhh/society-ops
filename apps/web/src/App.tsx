import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { ResidentView } from './views/ResidentView'
import { ManagerView } from './views/ManagerView'
import { VendorView } from './views/VendorView'
import { useHealth } from './lib/api'
import { cx } from './lib/cx'

const ROLES = [
  { to: '/resident', label: 'Resident', icon: '🏠' },
  { to: '/manager', label: 'Facility Manager', icon: '🧑‍💼' },
  { to: '/vendor', label: 'Vendor', icon: '🔧' },
]

function LlmStatus() {
  const { data } = useHealth()
  if (!data) return null
  const outage = data.llm.outage !== 'none'
  return (
    <span title={`primary ${data.llm.primaryModel ?? '—'} · fallback ${data.llm.fallbackModel ?? '—'} · ${data.llm.maxRps} req/s`} className={cx('hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium md:inline-flex', outage ? 'bg-red-100 text-red-700' : data.llm.configured ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-100 text-amber-800')}>
      <span className={cx('h-2 w-2 rounded-full', outage ? 'bg-red-500' : data.llm.configured ? 'bg-emerald-500' : 'bg-amber-500')} />
      {outage ? `LLM outage simulated (${data.llm.outage})` : data.llm.configured ? `LLM: ${data.llm.provider}` : 'LLM not configured — rules only'}
    </span>
  )
}

export default function App() {
  return (
    <div className="flex h-full flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1500px] items-center gap-4 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <div className="grid h-8 w-8 place-items-center rounded-lg bg-brand-600 text-white">⚙</div>
            <div className="leading-tight">
              <div className="text-sm font-bold tracking-tight">SocietyOps</div>
              <div className="text-[11px] text-slate-500">Green Meadows Residency · 6 towers · 600 flats</div>
            </div>
          </div>
          <nav className="mx-auto flex gap-1 rounded-xl bg-slate-100 p-1">
            {ROLES.map((r) => (
              <NavLink key={r.to} to={r.to} className={({ isActive }) => cx('rounded-lg px-3 py-1.5 text-sm font-medium transition', isActive ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800')}>
                <span className="mr-1">{r.icon}</span>{r.label}
              </NavLink>
            ))}
          </nav>
          <LlmStatus />
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1500px] flex-1 min-h-0 px-4 py-4">
        <Routes>
          <Route path="/" element={<Navigate to="/resident" replace />} />
          <Route path="/resident" element={<ResidentView />} />
          <Route path="/manager" element={<ManagerView />} />
          <Route path="/vendor" element={<VendorView />} />
        </Routes>
      </main>
    </div>
  )
}

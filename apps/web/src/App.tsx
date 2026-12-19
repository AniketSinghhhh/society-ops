import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { ResidentView } from './views/ResidentView'
import { ManagerView } from './views/ManagerView'
import { VendorView } from './views/VendorView'
import { cx } from './lib/cx'
import { telHref, useContacts } from './lib/api'

const ROLES = [
  { to: '/resident', label: 'Resident', icon: '🏠' },
  { to: '/manager', label: 'Facility Manager', icon: '🧑‍💼' },
  { to: '/vendor', label: 'Vendor', icon: '🔧' },
]

export default function App() {
  return (
    <div className="flex h-full flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1500px] items-center gap-4 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <div className="grid h-8 w-8 place-items-center rounded-lg bg-brand-600 text-white">⚙</div>
            <div className="leading-tight">
              <div className="text-sm font-bold tracking-tight">SocietyOps</div>
              <div className="text-[11px] text-slate-500">Green Meadows Residency · Towers A–D</div>
            </div>
          </div>
          <nav className="mx-auto flex gap-1 rounded-xl bg-slate-100 p-1">
            {ROLES.map((r) => (
              <NavLink key={r.to} to={r.to} className={({ isActive }) => cx('rounded-lg px-3 py-1.5 text-sm font-medium transition', isActive ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800')}>
                <span className="mr-1">{r.icon}</span>{r.label}
              </NavLink>
            ))}
          </nav>
          <HelpdeskButton />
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

function HelpdeskButton() {
  const { data: c } = useContacts()
  if (!c) return null
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <a href={telHref(c.helpdesk.phone)} title={c.helpdesk.label} className="rounded-lg border border-brand-600 px-2.5 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50">
        📞 Help desk {c.helpdesk.phone}
      </a>
      <a href={telHref(c.emergency.phone)} title={c.emergency.label} className="rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-red-700">
        🚑 {c.emergency.phone}
      </a>
    </div>
  )
}

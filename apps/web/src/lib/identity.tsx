import { useState, type ReactNode } from 'react'
import { IdentityContext } from './identity-context'

// No real auth: the role switcher just picks who you are acting as.
function usePersisted(key: string, initial: string): [string, (v: string) => void] {
  const [v, setV] = useState(() => localStorage.getItem(key) ?? initial)
  return [v, (x: string) => { localStorage.setItem(key, x); setV(x) }]
}

export function IdentityProvider({ children }: { children: ReactNode }) {
  const [residentId, setResidentId] = usePersisted('so.residentId', 'R-B-1203')
  const [vendorId, setVendorId] = usePersisted('so.vendorId', 'V-AQUA')
  return <IdentityContext.Provider value={{ residentId, vendorId, setResidentId, setVendorId }}>{children}</IdentityContext.Provider>
}

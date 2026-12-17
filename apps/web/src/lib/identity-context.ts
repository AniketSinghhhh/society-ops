import { createContext, useContext } from 'react'

export interface Identity {
  residentId: string
  vendorId: string
  setResidentId: (id: string) => void
  setVendorId: (id: string) => void
}

export const IdentityContext = createContext<Identity | null>(null)

export function useIdentity() {
  const c = useContext(IdentityContext)
  if (!c) throw new Error('IdentityProvider missing')
  return c
}

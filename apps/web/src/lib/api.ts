import axios from 'axios'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export const http = axios.create({ baseURL: '/api' })

// ── types (mirror the API responses the UI uses) ──
export interface Vendor { id: string; name: string; phone: string; categories: string[]; workStartHour: number; workEndHour: number; onCall24x7: boolean }
export interface Resident { id: string; name: string; flatId: string; flat: { towerId: string; floor: number } }
export interface ReporterPreview { resident: { id: string; name: string; flatId: string } }
export interface Ticket {
  id: string; number: number; category: string; issue: string; summary: string
  towerId: string | null; flatId: string | null; commonArea: string | null; scope: string; locationKey: string; assetId: string | null
  urgency: string; priority: string; safetyRisk: boolean; status: string
  vendorId: string | null; vendor?: { id: string; name: string; phone?: string } | null; routingReason: string | null
  escalationLevel: number; slaDueAt: string; slaBreachedAt: string | null; eta: string | null
  reporterCount: number; lastReportedAt: string; resolvedAt: string | null; closedAt: string | null; closeReason: string | null
  createdAt: string; updatedAt: string
  reporters?: ReporterPreview[]
}
export interface TicketEvent { id: string; type: string; actor: string; data: Record<string, unknown> | null; createdAt: string }
export interface TicketDetail extends Ticket {
  asset: { id: string; name: string } | null
  reporters: { id: string; isOriginal: boolean; createdAt: string; resident: { id: string; name: string; flatId: string } }[]
  events: TicketEvent[]
  messages: { id: string; text: string; createdAt: string; residentId: string; status: string; similarity: number | null; parseSource: string | null }[]
}
export interface TowerNotice {
  id: string; number: number; summary: string; category: string; scope: string; floor: number | null; commonArea: string | null
  status: string; safetyRisk: boolean; priority: string; reporterCount: number; vendorName: string | null; expectedBy: string
  createdAt: string; lastReportedAt: string; joined: boolean; reporters: ReporterPreview[]
}
export interface CallButton { label: string; tel: string }
export interface ChatMessage { id: string; participant: string; direction: 'IN' | 'OUT'; text: string; ticketId: string | null; meta: { kind?: string; quickReplies?: string[]; call?: CallButton[] } | null; createdAt: string }
export interface Contacts { helpdesk: { label: string; phone: string }; emergency: { label: string; phone: string } }
export interface AuditLog { id: string; kind: 'NODE' | 'TOOL' | 'LLM' | 'DECISION'; name: string; input: unknown; output: unknown; error: string | null; durationMs: number | null; createdAt: string; ticketId: string | null }
export interface AgentRun { id: string; trigger: string; ticketId: string | null; messageId: string | null; status: string; outcome: string | null; startedAt: string; finishedAt: string | null; logs: AuditLog[] }
export interface Timer { jobId: string; ticketId: string; kind: string; level?: number; firesAt: string }
export interface Health {
  llm: { provider: string; primaryModel: string | null; fallbackModel: string | null; maxRps: number; configured: boolean; outage: string; stats: Record<string, number> }
  embeddings: { model: string; hits: number; misses: number; lruSize: number }
  queues: Record<string, Record<string, number>>
}
export interface InsightReport {
  id: string; createdAt: string; summarySource: string
  summary: { headline: string; bullets: string[]; recommendations: string[] }
  data: {
    windowDays: number; minFailures: number
    recurring: { assetId: string; assetName: string; assetType: string; towerId: string | null; failures: number; firstAt: string; lastAt: string; avgHoursToFix: number | null }[]
    hotspots: { towerId: string | null; category: string; tickets: number; reporters: number }[]
    vendors: { vendorId: string; vendorName: string; tickets: number; resolved: number; withinSla: number; breached: number; pctWithinSla: number | null; avgHoursToResolve: number | null; medianHoursToResolve: number | null; openNow: number; overdueNow: number }[]
    volume: { last7: number; prev7: number; reportsLast7: number; duplicatesMergedLast7: number; safetyLast7: number; byCategoryLast7: { category: string; tickets: number }[] }
  }
}

const LIVE = 2000
const get = <T,>(url: string, params?: Record<string, unknown>) => http.get<T>(url, { params }).then((r) => r.data)

// ── queries ──
export const useResidents = () => useQuery({ queryKey: ['residents'], queryFn: () => get<Resident[]>('/directory/residents'), staleTime: 30_000 })
export const useVendors = () => useQuery({ queryKey: ['vendors'], queryFn: () => get<Vendor[]>('/directory/vendors'), staleTime: Infinity })
export const useTickets = (params: { residentId?: string; vendorId?: string; includeClosed?: boolean } = {}) =>
  useQuery({ queryKey: ['tickets', params], queryFn: () => get<Ticket[]>('/tickets', params), refetchInterval: LIVE })
export const useTicket = (id: string | null) =>
  useQuery({ queryKey: ['ticket', id], queryFn: () => get<TicketDetail>(`/tickets/${id}`), enabled: Boolean(id), refetchInterval: LIVE })
export const useInbox = (participant: string | null) =>
  useQuery({ queryKey: ['inbox', participant], queryFn: () => get<ChatMessage[]>('/inbox', { participant }), enabled: Boolean(participant), refetchInterval: LIVE })
export const useTowerNotices = (towerId: string, residentId: string) =>
  useQuery({ queryKey: ['notices', towerId, residentId], queryFn: () => get<TowerNotice[]>(`/towers/${towerId}/notices`, { residentId }), refetchInterval: LIVE })
export const useContacts = () => useQuery({ queryKey: ['contacts'], queryFn: () => get<Contacts>('/system/contacts'), staleTime: 5 * 60_000 })
export const telHref = (phone: string) => `tel:${phone.replace(/[^\d+]/g, '')}`
export const useRuns = (ticketId?: string | null, limit = 40) =>
  useQuery({ queryKey: ['runs', ticketId, limit], queryFn: () => get<AgentRun[]>('/agent/runs', { ticketId: ticketId ?? undefined, limit }), refetchInterval: LIVE })
export const useTimers = (ticketId?: string | null) =>
  useQuery({ queryKey: ['timers', ticketId], queryFn: () => get<Timer[]>('/demo/timers', { ticketId: ticketId ?? undefined }), refetchInterval: LIVE })
export const useHealth = () => useQuery({ queryKey: ['health'], queryFn: () => get<Health>('/system/health'), refetchInterval: LIVE })
export const useInsights = () => useQuery({ queryKey: ['insights'], queryFn: () => get<InsightReport | null>('/insights/latest') })
export const useGraph = () => useQuery({ queryKey: ['graph'], queryFn: () => get<{ mermaid: string }>('/agent/graph'), staleTime: Infinity })

// ── mutations ──
function useAction<A>(fn: (a: A) => Promise<unknown>, invalidate: string[][] = [['tickets'], ['inbox']]) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: fn, onSettled: () => invalidate.forEach((k) => qc.invalidateQueries({ queryKey: k })) })
}
export const useSendResidentMessage = () =>
  useAction((a: { residentId: string; text: string; replyToTicketId?: string }) => http.post('/intake/messages', a))
export const useSendVendorMessage = () =>
  useAction((a: { vendorId: string; text: string; ticketId?: string }) => http.post(`/vendors/${a.vendorId}/messages`, { text: a.text, ticketId: a.ticketId }))
export const useJoinTicket = () =>
  useAction((a: { residentId: string; ticketId: string }) => http.post('/intake/join', a), [['notices'], ['tickets'], ['inbox']])
export const useBurst = () => useAction((a: { towerId: string; count: number; spreadSeconds: number }) => http.post('/demo/burst', a))
export const useFastForward = () => useAction((a: { ticketId?: string }) => http.post('/demo/fast-forward', a), [['timers'], ['tickets']])
export const useOutage = () => useAction((a: { mode: string }) => http.post('/demo/llm-outage', a), [['health']])
export const useReset = () => useAction(() => http.post('/demo/reset', {}), [['tickets'], ['inbox'], ['runs'], ['timers'], ['insights'], ['notices']])
export const useRunInsights = () => useAction(() => http.post('/insights/run', {}), [['insights']])

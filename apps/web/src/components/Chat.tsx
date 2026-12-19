import { useEffect, useRef, useState } from 'react'
import type { ChatMessage } from '../lib/api'
import { fmtClock } from '../lib/format'
import { cx } from '../lib/cx'

interface Props {
  title: string
  subtitle?: string
  messages: ChatMessage[]
  /** Which direction is "me" (rendered right, green). Residents/vendors send IN messages. */
  mine?: 'IN' | 'OUT'
  onSend?: (text: string, replyTo?: { ticketId: string | null }) => unknown
  sending?: boolean
  /** Shown above the input when the last send failed; the typed text is kept. */
  error?: string | null
  suggestions?: { label: string; text: string }[]
  placeholder?: string
  readOnly?: boolean
}

/** WhatsApp-like thread over the simulated in-app channel. */
export function Chat({ title, subtitle, messages, mine = 'IN', onSend, sending, error, suggestions, placeholder, readOnly }: Props) {
  const [text, setText] = useState('')
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length])
  const last = messages[messages.length - 1]
  const quick = last && last.direction === 'OUT' ? last.meta?.quickReplies : undefined

  const send = async (t: string, replyTo?: { ticketId: string | null }) => {
    if (!t.trim() || !onSend) return
    const typed = text
    setText('')
    try {
      await onSend(t.trim(), replyTo)
    } catch {
      setText(typed || t) // keep what they wrote so they can resend
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200 shadow-sm">
      <div className="flex items-center gap-3 bg-[#075e54] px-4 py-2.5 text-white">
        <div className="grid h-9 w-9 place-items-center rounded-full bg-white/20 text-lg">🏢</div>
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{title}</div>
          {subtitle && <div className="truncate text-[11px] text-white/75">{subtitle}</div>}
        </div>
      </div>
      <div className="scroll-thin flex-1 space-y-1.5 overflow-y-auto bg-chat-bg px-3 py-3">
        {messages.length === 0 && <div className="mx-auto mt-6 w-fit rounded-lg bg-[#fff5c4] px-3 py-1.5 text-center text-xs text-slate-600">No messages yet</div>}
        {messages.map((m) => {
          const isMine = m.direction === mine
          return (
            <div key={m.id} className={cx('flex', isMine ? 'justify-end' : 'justify-start')}>
              <div className={cx('max-w-[85%] rounded-lg px-2.5 py-1.5 text-[13px] leading-snug shadow-sm', isMine ? 'rounded-tr-none bg-chat-out' : 'rounded-tl-none bg-white', m.meta?.kind === 'escalation' && 'ring-1 ring-orange-300', (m.meta?.kind === 'emergency' || m.meta?.kind === 'tower_alert') && 'bg-red-50 ring-2 ring-red-300')}>
                <div className="whitespace-pre-wrap break-words">{m.text}</div>
                {m.meta?.call && m.meta.call.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {m.meta.call.map((c) => (
                      <a key={c.tel} href={c.tel} className="rounded-full bg-red-600 px-3 py-1 text-xs font-semibold text-white hover:bg-red-700">
                        {c.label}
                      </a>
                    ))}
                  </div>
                )}
                <div className="mt-0.5 text-right text-[10px] text-slate-400">{fmtClock(m.createdAt)}{isMine && ' ✓✓'}</div>
              </div>
            </div>
          )
        })}
        <div ref={end} />
      </div>
      {!readOnly && (
        <div className="border-t border-slate-200 bg-[#f0f2f5] p-2">
          {quick && quick.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {quick.map((q) => (
                <button key={q} onClick={() => send(q, { ticketId: last.ticketId })} className="rounded-full border border-[#25d366] bg-white px-3 py-1 text-xs font-medium text-[#128c7e] hover:bg-emerald-50">
                  {q}
                </button>
              ))}
            </div>
          )}
          {suggestions && suggestions.length > 0 && (
            <div className="scroll-thin mb-2 flex gap-1.5 overflow-x-auto pb-1">
              {suggestions.map((s) => (
                <button key={s.label} onClick={() => setText(s.text)} title={s.text} className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[11px] text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50">
                  {s.label}
                </button>
              ))}
            </div>
          )}
          {error && <div className="mb-2 rounded-md bg-red-50 px-3 py-1.5 text-xs text-red-700">⚠️ {error}</div>}
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void send(text) }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder ?? 'Type a message'} className="flex-1 rounded-full border-0 bg-white px-4 py-2 text-sm shadow-sm outline-none ring-1 ring-slate-200 focus:ring-[#25d366]" />
            <button disabled={sending || !text.trim()} className="grid h-9 w-9 place-items-center rounded-full bg-[#00a884] text-white disabled:opacity-40" aria-label="Send">➤</button>
          </form>
        </div>
      )}
    </div>
  )
}

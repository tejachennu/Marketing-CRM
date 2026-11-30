'use client'

/**
 * Under a quote (/q/<token>): the customer accepts or declines it, with an optional message. The business hears at
 * once (the deal's history and a phone pop-up). Expired, withdrawn or answered quotes show what to do next.
 */

import { useEffect, useState } from 'react'
import { CheckCircle2, Loader2, MessageCircle, Phone, XCircle } from 'lucide-react'
import type { QuoteStatus } from '@/lib/pipeline/extras-rules'

const button = 'inline-flex items-center justify-center gap-2 h-12 px-5 rounded-xl text-[15px] font-semibold cursor-pointer transition-colors disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#008069]'
const primary = `${button} bg-[#008069] hover:bg-[#006d5b] text-white`
const secondary = `${button} border border-[#d5ddeb] bg-white text-[#0E1B3D] hover:bg-[#f4f6fa]`

export function QuoteAnswer({ token, state, answeredAt, business, phone, number, total }: {
  token: string
  state: QuoteStatus | 'expired'
  answeredAt: string | null
  business: string
  phone: string | null
  number: string
  total: string
}) {
  const [now, setNow] = useState<QuoteStatus | 'expired'>(state)
  const [declining, setDeclining] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<'' | 'accept' | 'decline'>('')
  const [error, setError] = useState('')

  // Opened in a browser: the business sees "The customer opened quote …" (link previews never run this)
  useEffect(() => {
    if (state !== 'sent') return
    fetch(`/api/public/quote/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seen: true }) }).catch(() => {})
  }, [state, token])

  const digits = String(phone || '').replace(/\D/g, '')
  const whatsapp = digits.length >= 10 ? `https://wa.me/${digits}?text=${encodeURIComponent(`Hello, about quote ${number} (${total}):`)}` : null
  const contact = (whatsapp || digits) && (
    <div className="grid grid-cols-2 gap-2 sm:flex">
      {whatsapp && <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={secondary}><MessageCircle size={18} aria-hidden /> WhatsApp</a>}
      {digits && <a href={`tel:+${digits}`} className={secondary}><Phone size={18} aria-hidden /> Call</a>}
    </div>
  )

  const answer = async (choice: 'accept' | 'decline') => {
    setBusy(choice); setError('')
    try {
      const response = await fetch(`/api/public/quote/${token}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answer: choice, note }) })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || 'Your answer could not be sent. Please try again.')
      setNow(data.status)
      window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })
    } catch (err: any) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  const box = 'rounded-2xl border border-[#e3e8f2] bg-white p-4 sm:p-6 text-[#0E1B3D] shadow-[0_1px_2px_rgba(14,27,61,0.05)]'

  if (now === 'accepted' || now === 'declined') {
    const accepted = now === 'accepted'
    return (
      <section className={box} aria-live="polite">
        <div className="flex items-start gap-3">
          <span className={`h-11 w-11 shrink-0 rounded-full flex items-center justify-center ${accepted ? 'bg-[#e7f5f0] text-[#008069]' : 'bg-[#f4f6fa] text-[#4a5672]'}`}>{accepted ? <CheckCircle2 size={24} /> : <XCircle size={24} />}</span>
          <div className="min-w-0">
            <h2 className="text-[18px] font-bold">{accepted ? 'You accepted this quote' : 'You declined this quote'}</h2>
            <p className="mt-0.5 text-[14.5px] text-[#4a5672]">
              {accepted ? `Thank you! ${business} has been told and will contact you about the next steps.` : `${business} has been told. If you change your mind, message them.`}
              {state === now && answeredAt ? ` (${new Date(answeredAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })})` : ''}
            </p>
          </div>
        </div>
        {contact && <div className="mt-4">{contact}</div>}
      </section>
    )
  }

  if (now === 'expired' || now === 'cancelled') {
    return (
      <section className={box}>
        <h2 className="text-[18px] font-bold">{now === 'expired' ? 'This quote has expired' : 'This quote was withdrawn'}</h2>
        <p className="mt-0.5 text-[14.5px] text-[#4a5672]">Ask {business} for a new quote.</p>
        {contact && <div className="mt-4">{contact}</div>}
      </section>
    )
  }

  return (
    <section id="answer" className={box}>
      <h2 className="text-[18px] font-bold">{declining ? 'Decline this quote?' : 'Happy with this quote?'}</h2>
      <p className="mt-0.5 text-[14.5px] text-[#4a5672]">{declining ? `Tell ${business} why, so they can help (optional).` : `Accept it and ${business} will contact you about the next steps.`}</p>
      <label className="block mt-3">
        <span className="sr-only">A message for {business}</span>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2}
          placeholder={declining ? 'For example: the price is a little high' : 'A message (optional)'}
          className="w-full rounded-xl border border-[#d5ddeb] bg-white px-3.5 py-2.5 text-[16px] sm:text-[15px] text-[#0E1B3D] placeholder:text-[#8a94a8] focus:outline-none focus:border-[#008069] focus:ring-2 focus:ring-[#008069]/15 resize-y" />
      </label>
      {error && <p role="alert" className="mt-2 text-[14px] font-medium text-[#b91c1c]">{error}</p>}
      <div className="mt-3 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
        {declining ? (
          <>
            <button type="button" onClick={() => { setDeclining(false); setError('') }} className={secondary}>Go back</button>
            <button type="button" onClick={() => answer('decline')} disabled={!!busy} className={`${button} border border-[#b91c1c] bg-white text-[#b91c1c] hover:bg-[#fdf0f0]`}>{busy === 'decline' && <Loader2 size={18} className="animate-spin" />}Decline the quote</button>
          </>
        ) : (
          <>
            <button type="button" onClick={() => { setDeclining(true); setError('') }} className={secondary}>Decline</button>
            <button type="button" onClick={() => answer('accept')} disabled={!!busy} className={primary}>{busy === 'accept' ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle2 size={18} />}Accept the quote</button>
          </>
        )}
      </div>
      {contact && (
        <div className="mt-4 pt-4 border-t border-[#eef1f6]">
          <p className="mb-2 text-[13.5px] text-[#6B7894]">Questions first? Talk to {business}:</p>
          {contact}
        </div>
      )}
    </section>
  )
}

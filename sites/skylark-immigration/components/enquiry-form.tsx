'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { CheckCircle2, Loader2, Phone } from 'lucide-react'
import { checkEnquiry, isTopicMessage, MAX_MESSAGE, topicMessage, type Enquiry } from '@/lib/enquiry'
import { SITE } from '@/lib/site'

type Status = 'idle' | 'sending' | 'sent' | 'error'
const EMPTY: Enquiry = { name: '', phone: '', email: '', message: '' }

const inputClass =
  'w-full rounded-xl border border-line bg-cream px-4 py-3 text-base text-ink placeholder:text-body/70 transition outline-none focus:border-sky focus:bg-white focus:ring-4 focus:ring-sky/15 aria-[invalid=true]:border-[#b91c1c] aria-[invalid=true]:ring-[#b91c1c]/10'

export function EnquiryForm() {
  const id = useId()
  const [form, setForm] = useState<Enquiry>(EMPTY)
  const [status, setStatus] = useState<Status>('idle')
  const [problem, setProblem] = useState<{ field?: keyof Enquiry; message: string } | null>(null)
  const [sentTo, setSentTo] = useState('')
  const messageRef = useRef(form.message)
  messageRef.current = form.message

  // Buttons such as "IELTS Enquiry" or a country card fill in what the person is asking about,
  // unless they have already written their own message.
  useEffect(() => {
    const fill = (key: string | null | undefined) => {
      const text = topicMessage(key)
      if (text && isTopicMessage(messageRef.current)) setForm((f) => ({ ...f, message: text }))
    }
    fill(new URLSearchParams(window.location.search).get('enquiry'))
    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.('a[data-enquiry]')
      if (link) fill(link.getAttribute('data-enquiry'))
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [])

  const set = (field: keyof Enquiry) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm((f) => ({ ...f, [field]: e.target.value }))
    if (problem?.field === field) setProblem(null)
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (status === 'sending') return
    const checked = checkEnquiry(form)
    if (!checked.ok) {
      setProblem(checked.problem)
      document.getElementById(`${id}-${checked.problem.field}`)?.focus()
      return
    }
    setStatus('sending')
    setProblem(null)
    try {
      const company = (e.currentTarget.elements.namedItem('company') as HTMLInputElement | null)?.value ?? ''
      const res = await fetch('/api/enquiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...checked.enquiry, company }),
      })
      const answer = (await res.json().catch(() => null)) as { error?: { message?: string; field?: keyof Enquiry } } | null
      if (!res.ok) {
        setStatus('error')
        setProblem({
          field: answer?.error?.field,
          message: answer?.error?.message ?? `Your message could not be sent. Please call us on ${SITE.phones[0].label}.`,
        })
        return
      }
      setSentTo(checked.enquiry.name.split(' ')[0])
      setForm(EMPTY)
      setStatus('sent')
    } catch {
      setStatus('error')
      setProblem({ message: `No internet connection? Please try again, or call us on ${SITE.phones[0].label}.` })
    }
  }

  if (status === 'sent') {
    return (
      <div className="flex flex-col items-start" role="status">
        <CheckCircle2 className="size-12 text-[#0f7a55]" aria-hidden="true" />
        <h3 className="mt-5 font-serif text-[1.7rem] font-bold text-ink">Thank you, {sentTo}!</h3>
        <p className="mt-3 text-[15.5px] leading-relaxed text-body">
          We have your message. Our representative will call you soon. If it is urgent, call us now.
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <a href={SITE.phones[0].href} className="btn-amber">
            <Phone className="size-4" aria-hidden="true" />
            Call {SITE.phones[0].label}
          </a>
          <button
            type="button"
            onClick={() => setStatus('idle')}
            className="inline-flex min-h-12 items-center rounded-full border border-line px-6 font-bold text-ink hover:border-ink/40"
          >
            Send another message
          </button>
        </div>
      </div>
    )
  }

  const fieldProps = (field: keyof Enquiry) => ({
    id: `${id}-${field}`,
    name: field,
    value: form[field],
    onChange: set(field),
    'aria-invalid': problem?.field === field ? true : undefined,
    'aria-describedby': problem?.field === field ? `${id}-problem` : undefined,
  })

  const fieldProblem = (field: keyof Enquiry) =>
    problem?.field === field ? (
      <p id={`${id}-problem`} className="mt-2 text-sm font-semibold text-[#b91c1c]">
        {problem.message}
      </p>
    ) : null

  return (
    <form onSubmit={submit} noValidate aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="font-serif text-[1.7rem] font-bold text-ink">
        Send Message
      </h3>

      <div className="mt-6 space-y-5">
        <div>
          <label htmlFor={`${id}-name`} className="mb-2 block text-sm font-semibold text-ink">
            Full name
          </label>
          <input {...fieldProps('name')} autoComplete="name" placeholder="Your name" maxLength={80} className={inputClass} />
          {fieldProblem('name')}
        </div>

        <div>
          <label htmlFor={`${id}-phone`} className="mb-2 block text-sm font-semibold text-ink">
            Mobile number
          </label>
          <div className="relative">
            <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-base font-semibold text-ink/70">
              +91
            </span>
            <input
              {...fieldProps('phone')}
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              placeholder="98765 43210"
              maxLength={16}
              className={`${inputClass} pl-14`}
            />
          </div>
          {fieldProblem('phone')}
        </div>

        <div>
          <label htmlFor={`${id}-email`} className="mb-2 block text-sm font-semibold text-ink">
            Email <span className="font-normal text-body">(if you have one)</span>
          </label>
          <input
            {...fieldProps('email')}
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="you@example.com"
            maxLength={120}
            className={inputClass}
          />
          {fieldProblem('email')}
        </div>

        <div>
          <label htmlFor={`${id}-message`} className="mb-2 block text-sm font-semibold text-ink">
            Message
          </label>
          <textarea
            {...fieldProps('message')}
            rows={4}
            maxLength={MAX_MESSAGE}
            placeholder="Which country / visa are you interested in?"
            className={`${inputClass} resize-y`}
          />
          {fieldProblem('message')}
        </div>

        {/* Left empty by people; robots that fill every box get a quiet thank-you and nothing is sent. */}
        <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
          <label>
            Company
            <input name="company" tabIndex={-1} autoComplete="off" defaultValue="" />
          </label>
        </div>
      </div>

      {problem && !problem.field && (
        <p role="alert" className="mt-5 rounded-xl bg-[#fdf0f0] px-4 py-3 text-sm font-semibold text-[#b91c1c]">
          {problem.message}
        </p>
      )}

      <button type="submit" disabled={status === 'sending'} className="btn-amber mt-7 w-full disabled:opacity-70">
        {status === 'sending' ? (
          <>
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Sending…
          </>
        ) : (
          'Send Message'
        )}
      </button>
      <p className="mt-3 text-center text-[13px] text-body">We only use your number to call you about your enquiry.</p>
    </form>
  )
}

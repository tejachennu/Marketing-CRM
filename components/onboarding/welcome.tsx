'use client'

/**
 * The welcome for new sign-ups (owner, 30 Nov 2026: "for new users who signup ask them for connect sales they will
 * contact you for the setup and for them explain about our project features after login").
 *
 * 1. Owners and admins of a new workspace: "Our team will set it up for you" (free call: number, best time, language,
 *    what to help with) or "I'll set it up myself". A yes reaches our sales team as a deal (lib/onboarding.ts).
 * 2. Everyone new: a short tour of what the product does for this plan and connector (lib/onboarding-tour.ts), ending
 *    with the first steps.
 * Opened again from the profile menu (window event WELCOME_EVENT with 'call' or 'tour').
 */

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ArrowRight, Bot, CalendarCheck, Check, CircleCheckBig, Globe, Headset, Loader2, Megaphone, MessageCircle, ReceiptText, ShoppingBag, Sparkles, Ticket, TrendingUp, Users, X } from 'lucide-react'
import { PhoneField } from '@/components/phone-field'
import { SETUP_LANGUAGES, SETUP_TIMES, SETUP_TOPICS, type SetupLanguage, type SetupTime, type SetupTopic } from '@/lib/onboarding-rules'
import { firstSteps, tourSlides, type TourIcon } from '@/lib/onboarding-tour'
import { BRAND, whatsappUs } from '@/lib/brand'
import { api, input, primaryButton, secondaryButton } from '../salon/ui'

export const WELCOME_EVENT = 'wama-welcome-open'

interface WelcomeData {
  show: { setupCall: boolean; tour: boolean }
  business: string
  person: string
  phone: string | null
  canManage: boolean
  setupCall: { sentence: string } | null
  setupCallSkipped: boolean
  plan: { id: string; name: string; ownWhatsApp: boolean; website: boolean; instagram: boolean }
  connector: 'salon' | 'ecommerce' | 'pipeline' | null
  pipeline?: boolean
  whatsappConnected: boolean
}

type Step = 'call' | 'called' | 'tour'

const ICONS: Record<TourIcon, React.ComponentType<{ size?: number; className?: string }>> = {
  hello: Sparkles, chats: MessageCircle, ai: Bot, desk: CalendarCheck, shop: ShoppingBag, pipeline: TrendingUp,
  campaigns: Megaphone, tickets: Ticket, team: Users, website: Globe, bills: ReceiptText,
}

const chip = (on: boolean) => `inline-flex items-center gap-1.5 min-h-10 px-3.5 py-2 rounded-xl border text-[14px] font-semibold cursor-pointer transition-colors text-left ${on ? 'border-[#008069] bg-[#e7f5f0] text-[#006d5b] dark:bg-emerald-950/40 dark:text-emerald-300' : 'border-[#d5ddeb] dark:border-slate-700 text-[#4a5672] dark:text-slate-300 hover:border-[#8fcfbf]'}`

export function Welcome({ orgId }: { orgId: string }) {
  const router = useRouter()
  const [data, setData] = useState<WelcomeData | null>(null)
  const [step, setStep] = useState<Step | null>(null)
  const [slide, setSlide] = useState(0)
  const [form, setForm] = useState<{ phone: string; time: SetupTime; language: SetupLanguage; topics: SetupTopic[]; note: string }>({ phone: '', time: 'any', language: 'en', topics: ['whatsapp'], note: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [tourOpened, setTourOpened] = useState(false)

  const load = useCallback(async () => {
    const result: WelcomeData = await api(`/api/onboarding?organizationId=${orgId}`)
    setData(result)
    setForm((f) => ({ ...f, phone: f.phone || result.phone || '', topics: result.plan.ownWhatsApp ? f.topics : f.topics.filter((t) => t !== 'whatsapp') }))
    return result
  }, [orgId])

  // New people: the setup call first (owners), then the tour
  useEffect(() => {
    let stop = false
    load().then((result) => {
      if (stop) return
      if (result.show.setupCall || result.show.tour) {
        // The tour's "first steps" (or our team) replace the older "Configure your workspace" checklist for new people
        try { localStorage.setItem('onboarding_dismissed', 'true') } catch {}
        window.dispatchEvent(new Event('organization-features-changed'))
      }
      if (result.show.setupCall) setStep('call')
      else if (result.show.tour) { setStep('tour'); setTourOpened(true) }
    }).catch(() => null)
    return () => { stop = true }
  }, [load])

  // The profile menu opens it again
  useEffect(() => {
    const open = (event: Event) => {
      const wanted = (event as CustomEvent).detail === 'call' ? 'call' : 'tour'
      const go = (result: WelcomeData | null) => {
        setError('')
        setSlide(0)
        if (wanted === 'tour') setTourOpened(true)
        setStep(wanted === 'call' && result?.setupCall ? 'called' : wanted)
      }
      if (data) go(data)
      else load().then(go).catch(() => go(null))
    }
    window.addEventListener(WELCOME_EVENT, open)
    return () => window.removeEventListener(WELCOME_EVENT, open)
  }, [data, load])

  const tour = useMemo(() => (data ? tourSlides({ connector: data.connector, pipeline: data.pipeline === true, ownWhatsApp: data.plan.ownWhatsApp, website: data.plan.website, canManage: data.canManage }) : []), [data])
  const steps = useMemo(() => (data ? firstSteps({ connector: data.connector, ownWhatsApp: data.plan.ownWhatsApp, website: data.plan.website, canManage: data.canManage, whatsappConnected: data.whatsappConnected }) : []), [data])
  const lastSlide = tour.length // the "first steps" page comes after the slides

  const post = (body: Record<string, unknown>) => api('/api/onboarding', { method: 'POST', body: JSON.stringify({ organizationId: orgId, ...body }) })

  const close = () => {
    if (tourOpened) post({ action: 'tour_seen' }).catch(() => null)
    setStep(null)
  }

  const skipCall = async () => {
    post({ action: 'skip_call' }).catch(() => null)
    setData((d) => (d ? { ...d, setupCallSkipped: true, show: { ...d.show, setupCall: false } } : d))
    setSlide(0)
    setTourOpened(true)
    setStep('tour')
  }

  const askCall = async () => {
    setBusy(true)
    setError('')
    try {
      const result = await post({ action: 'setup_call', ...form })
      setData((d) => (d ? { ...d, setupCall: result.setupCall, show: { ...d.show, setupCall: false } } : d))
      setStep('called')
    } catch (err: any) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const go = (href: string) => {
    close()
    router.push(href)
  }

  if (!step || !data) return null
  const first = (data.person || '').split(' ')[0]

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-[#0E1B3D]/50 sm:p-4" role="dialog" aria-modal="true" aria-label="Welcome">
      <div className="relative w-full sm:max-w-[560px] max-h-[100dvh] sm:max-h-[92dvh] bg-white dark:bg-[#111b21] rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden">
        <button type="button" onClick={step === 'call' ? skipCall : close} aria-label="Close" className="absolute right-3 top-3 z-10 h-10 w-10 rounded-xl flex items-center justify-center text-[#4a5672] hover:bg-white/70 dark:hover:bg-slate-800 cursor-pointer"><X size={20} /></button>

        {step === 'call' && (
          <>
            <div className="bg-[#e7f5f0] dark:bg-emerald-950/40 px-5 sm:px-7 pt-7 pb-5">
              <span className="h-12 w-12 rounded-2xl bg-white dark:bg-[#111b21] text-[#008069] flex items-center justify-center shadow-[0_1px_2px_rgba(14,27,61,0.08)]"><Headset size={24} /></span>
              <p className="mt-4 text-[14px] font-semibold text-[#006d5b] dark:text-emerald-300">Welcome{first ? `, ${first}` : ''}!</p>
              <h2 className="mt-0.5 text-[23px] sm:text-[26px] font-extrabold tracking-tight text-[#0E1B3D] dark:text-white leading-tight">Our team will set it up for you</h2>
              <p className="mt-2 text-[14.5px] text-[#4a5672] dark:text-slate-300">Free. In one call of about 20 minutes we {data.plan.ownWhatsApp ? 'connect your WhatsApp number, ' : ''}add your {data.connector === 'ecommerce' ? 'products' : data.connector === 'salon' ? 'services and team' : 'details'}, {data.plan.ownWhatsApp ? 'teach the AI about your business ' : ''}and show you around.</p>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain px-5 sm:px-7 py-5 space-y-5">
              <label className="block">
                <span className="block text-[14.5px] font-bold text-[#0E1B3D] dark:text-white mb-1.5">Number we should call</span>
                <PhoneField value={form.phone} onChange={(phone) => setForm({ ...form, phone })} inputClassName={input} ariaLabel="Number we should call" />
              </label>
              <fieldset>
                <legend className="text-[14.5px] font-bold text-[#0E1B3D] dark:text-white mb-1.5">Best time to call</legend>
                <div className="grid grid-cols-2 gap-2">
                  {SETUP_TIMES.map((t) => (
                    <button key={t.id} type="button" aria-pressed={form.time === t.id} onClick={() => setForm({ ...form, time: t.id })} className={`${chip(form.time === t.id)} flex-col !items-start !gap-0`}>
                      <span>{t.label}</span>{t.hint && <span className="text-[12.5px] font-normal opacity-80">{t.hint}</span>}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend className="text-[14.5px] font-bold text-[#0E1B3D] dark:text-white mb-1.5">Language</legend>
                <div className="flex flex-wrap gap-2">
                  {SETUP_LANGUAGES.map((l) => <button key={l.id} type="button" aria-pressed={form.language === l.id} onClick={() => setForm({ ...form, language: l.id })} className={chip(form.language === l.id)}>{l.label}</button>)}
                </div>
              </fieldset>
              <fieldset>
                <legend className="text-[14.5px] font-bold text-[#0E1B3D] dark:text-white mb-1.5">What should we help with? <span className="font-normal text-[#6B7894]">(pick any)</span></legend>
                <div className="flex flex-wrap gap-2">
                  {SETUP_TOPICS.filter((t) => data.plan.ownWhatsApp || t.id !== 'whatsapp').map((t) => {
                    const on = form.topics.includes(t.id)
                    return (
                      <button key={t.id} type="button" aria-pressed={on} onClick={() => setForm({ ...form, topics: on ? form.topics.filter((x) => x !== t.id) : [...form.topics, t.id] })} className={chip(on)}>
                        {on && <Check size={15} className="shrink-0" />}{t.label}
                      </button>
                    )
                  })}
                </div>
              </fieldset>
              <label className="block">
                <span className="block text-[14.5px] font-bold text-[#0E1B3D] dark:text-white mb-1.5">Anything else? <span className="font-normal text-[#6B7894]">(not a must)</span></span>
                <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={300} placeholder="Like: we have 3 branches" className={input} />
              </label>
              {error && <p className="rounded-xl bg-[#fdf0f0] text-[#b91c1c] px-3.5 py-2.5 text-[14px] font-semibold">{error}</p>}
            </div>
            <div className="border-t border-[#eef1f6] dark:border-slate-800 px-5 sm:px-7 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-2">
              <button type="button" onClick={askCall} disabled={busy} className={`${primaryButton} w-full h-12 text-[16px]`}>{busy ? <Loader2 size={18} className="animate-spin" /> : <Headset size={18} />} Yes, call me</button>
              <div className="flex flex-col min-[400px]:flex-row min-[400px]:justify-between gap-1 text-[14px]">
                <button type="button" onClick={skipCall} className="h-10 font-semibold text-[#4a5672] dark:text-slate-300 hover:text-[#0E1B3D] cursor-pointer">I&apos;ll set it up myself</button>
                <a href={whatsappUs(`Hi, I just signed up for ${BRAND.name} (${data.business}). Please help me set it up.`)} target="_blank" rel="noreferrer" className="h-10 inline-flex items-center justify-center font-semibold text-[#008069] hover:underline">Or WhatsApp us now</a>
              </div>
            </div>
          </>
        )}

        {step === 'called' && (
          <div className="px-5 sm:px-7 pt-10 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-center">
            <span className="mx-auto h-16 w-16 rounded-full bg-[#e7f5f0] dark:bg-emerald-950/40 text-[#008069] flex items-center justify-center"><CircleCheckBig size={32} /></span>
            <h2 className="mt-4 text-[22px] font-extrabold text-[#0E1B3D] dark:text-white">Thank you{first ? `, ${first}` : ''}!</h2>
            <p className="mt-2 text-[15.5px] text-[#4a5672] dark:text-slate-300 max-w-sm mx-auto">{data.setupCall?.sentence || 'Our team will call you soon.'}</p>
            <p className="mt-1 text-[14px] text-[#6B7894]">Meanwhile, here is a quick look at what you can do.</p>
            <div className="mt-6 grid grid-cols-1 min-[400px]:grid-cols-2 gap-2">
              <button type="button" onClick={close} className={secondaryButton}>Later</button>
              <button type="button" onClick={() => { setSlide(0); setTourOpened(true); setStep('tour') }} className={primaryButton}>Show me around <ArrowRight size={16} /></button>
            </div>
          </div>
        )}

        {step === 'tour' && (
          <>
            {/* How far along */}
            <div className="pl-5 sm:pl-7 pr-16 pt-5 flex gap-1.5" aria-hidden>
              {[...tour, null].map((_, i) => <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= slide ? 'bg-[#008069]' : 'bg-[#e3e8f2] dark:bg-slate-700'}`} />)}
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain px-5 sm:px-7 pt-6 pb-4 min-h-[340px]">
              {slide < lastSlide ? (() => {
                const s = tour[slide]
                const Icon = ICONS[s.icon]
                return (
                  <div key={s.id}>
                    <span className="h-14 w-14 rounded-2xl bg-[#e7f5f0] dark:bg-emerald-950/40 text-[#008069] flex items-center justify-center"><Icon size={28} /></span>
                    {slide === 0 && <p className="mt-4 text-[14px] font-semibold text-[#006d5b] dark:text-emerald-300">Welcome to {BRAND.name}{first ? `, ${first}` : ''}</p>}
                    <h2 className={`${slide === 0 ? 'mt-1' : 'mt-4'} text-[22px] sm:text-[24px] font-extrabold tracking-tight text-[#0E1B3D] dark:text-white leading-tight`}>{s.title}</h2>
                    <p className="mt-2 text-[15.5px] text-[#4a5672] dark:text-slate-300">{s.text}</p>
                    {slide === 0 && (
                      <ul className="mt-5 grid grid-cols-1 min-[420px]:grid-cols-2 gap-2">
                        {tour.slice(1).map((t) => {
                          const SmallIcon = ICONS[t.icon]
                          return <li key={t.id} className="flex items-center gap-2.5 rounded-xl bg-[#f4f6fa] dark:bg-slate-800/60 px-3 py-2.5 text-[14px] font-semibold text-[#0E1B3D] dark:text-slate-100"><SmallIcon size={17} className="shrink-0 text-[#008069]" />{t.title.split(':')[0]}</li>
                        })}
                      </ul>
                    )}
                    {s.points.length > 0 && (
                      <ul className="mt-5 space-y-2.5">
                        {s.points.map((p) => <li key={p} className="flex gap-2.5 text-[15px] text-[#0E1B3D] dark:text-slate-100"><span className="mt-0.5 h-5 w-5 shrink-0 rounded-full bg-[#e7f5f0] dark:bg-emerald-950/40 text-[#008069] flex items-center justify-center"><Check size={13} /></span>{p}</li>)}
                      </ul>
                    )}
                    {s.link && <button type="button" onClick={() => go(s.link!.href)} className="mt-5 inline-flex items-center gap-1.5 text-[15px] font-bold text-[#008069] hover:underline cursor-pointer">{s.link.label} <ArrowRight size={16} /></button>}
                  </div>
                )
              })() : (
                <div>
                  <span className="h-14 w-14 rounded-2xl bg-[#e7f5f0] dark:bg-emerald-950/40 text-[#008069] flex items-center justify-center"><CircleCheckBig size={28} /></span>
                  <h2 className="mt-4 text-[22px] sm:text-[24px] font-extrabold tracking-tight text-[#0E1B3D] dark:text-white">You are ready</h2>
                  {steps.length > 0 ? (
                    <>
                      <p className="mt-2 text-[15.5px] text-[#4a5672] dark:text-slate-300">Your first steps:</p>
                      <ol className="mt-3 space-y-2">
                        {steps.map((st, i) => (
                          <li key={st.id}>
                            <button type="button" onClick={() => go(st.href)} className="w-full flex items-center gap-3 rounded-xl border border-[#e3e8f2] dark:border-slate-700 px-3.5 py-3 text-left hover:border-[#8fcfbf] cursor-pointer">
                              <span className="h-7 w-7 shrink-0 rounded-full bg-[#0E1B3D] dark:bg-slate-700 text-white text-[13px] font-bold flex items-center justify-center">{i + 1}</span>
                              <span className="flex-1 text-[15px] font-semibold text-[#0E1B3D] dark:text-white">{st.label}</span>
                              <ArrowRight size={16} className="text-[#8a94a8]" />
                            </button>
                          </li>
                        ))}
                      </ol>
                    </>
                  ) : <p className="mt-2 text-[15.5px] text-[#4a5672] dark:text-slate-300">Ask your admin if you need anything set up.</p>}
                  {data.canManage && (data.setupCall ? (
                    <p className="mt-5 flex gap-2.5 rounded-xl bg-[#e7f5f0] dark:bg-emerald-950/40 px-3.5 py-3 text-[14.5px] text-[#0E1B3D] dark:text-slate-100"><Headset size={18} className="shrink-0 mt-0.5 text-[#008069]" />{data.setupCall.sentence}</p>
                  ) : (
                    <button type="button" onClick={() => { setError(''); setStep('call') }} className="mt-5 w-full flex items-center gap-3 rounded-xl bg-[#e7f5f0] dark:bg-emerald-950/40 px-3.5 py-3 text-left cursor-pointer hover:bg-[#d5efe6]">
                      <Headset size={20} className="shrink-0 text-[#008069]" />
                      <span className="flex-1 text-[14.5px] text-[#0E1B3D] dark:text-slate-100"><span className="font-bold">Rather have us set it up?</span> Our team will call you, free.</span>
                      <ArrowRight size={16} className="text-[#008069]" />
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="border-t border-[#eef1f6] dark:border-slate-800 px-5 sm:px-7 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] flex items-center gap-2">
              {slide > 0
                ? <button type="button" onClick={() => setSlide(slide - 1)} aria-label="Back" className={`${secondaryButton} w-12 !px-0`}><ArrowLeft size={18} /></button>
                : <button type="button" onClick={close} className="h-11 px-2 text-[14.5px] font-semibold text-[#4a5672] dark:text-slate-300 hover:text-[#0E1B3D] cursor-pointer">Skip</button>}
              <span className="flex-1 text-center text-[13px] text-[#8a94a8] tabular-nums">{Math.min(slide + 1, lastSlide + 1)} of {lastSlide + 1}</span>
              {slide < lastSlide
                ? <button type="button" onClick={() => setSlide(slide + 1)} className={primaryButton}>Next <ArrowRight size={16} /></button>
                : <button type="button" onClick={close} className={primaryButton}>Start using it</button>}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

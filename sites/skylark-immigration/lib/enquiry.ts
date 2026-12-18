// Rules for the "Send Message" form. No imports: used by the browser, the server route and the tests.

export type Enquiry = { name: string; phone: string; email: string; message: string }
export type EnquiryProblem = { field: keyof Enquiry; message: string }

export const MAX_MESSAGE = 1000

/** What a button or link was about → the words put in the Message box for the person. */
const TOPICS: Record<string, string> = {
  visa: 'I would like a free visa consultation.',
  coaching: 'I would like to know about IELTS / PTE coaching.',
  ielts: 'I would like to join IELTS coaching.',
  pte: 'I would like to join PTE coaching.',
  toefl: 'I would like to join TOEFL coaching.',
  duolingo: 'I would like to prepare for the Duolingo English Test.',
  study: 'I would like help with a study visa.',
  work: 'I would like help with a work visa.',
  tourist: 'I would like help with a tourist visa.',
  spouse: 'I would like help with a spouse visa.',
  pr: 'I would like help with permanent residency (PR) or LMIA.',
  canada: 'I would like to know about visas for Canada.',
  uae: 'I would like to know about visas for the UAE.',
  australia: 'I would like to know about visas for Australia.',
  germany: 'I would like to know about visas for Germany.',
  uk: 'I would like to know about visas for the United Kingdom.',
  usa: 'I would like to know about visas for the USA.',
  europe: 'I would like to know about visas for European countries.',
}

export function topicMessage(key: string | null | undefined): string | null {
  if (!key) return null
  return TOPICS[key.trim().toLowerCase()] ?? null
}

/** Every message a link can put in the box, so a typed message is never overwritten by a click. */
export function isTopicMessage(text: string): boolean {
  const t = text.trim()
  return t === '' || Object.values(TOPICS).includes(t)
}

/** An Indian mobile number as 10 digits (drops +91, 0, spaces and dashes), or null. */
export function indianMobile(raw: string): string | null {
  let digits = String(raw ?? '').replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2)
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  return /^[6-9]\d{9}$/.test(digits) ? digits : null
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** Cleans what was typed; returns the clean enquiry or the first problem, in plain words. */
export function checkEnquiry(input: Partial<Record<keyof Enquiry, unknown>>):
  | { ok: true; enquiry: Enquiry }
  | { ok: false; problem: EnquiryProblem } {
  const text = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')
  const name = text(input.name)
  const email = text(input.email).toLowerCase()
  const message = typeof input.message === 'string' ? input.message.trim().replace(/\n{3,}/g, '\n\n') : ''
  const phone = indianMobile(text(input.phone))

  if (name.length < 2) return { ok: false, problem: { field: 'name', message: 'Please write your name.' } }
  if (name.length > 80) return { ok: false, problem: { field: 'name', message: 'Please write a shorter name.' } }
  if (!phone) {
    return { ok: false, problem: { field: 'phone', message: 'Please write a 10-digit mobile number, like 98765 43210.' } }
  }
  if (email && (email.length > 120 || !EMAIL.test(email))) {
    return { ok: false, problem: { field: 'email', message: 'This email does not look right.' } }
  }
  if (message.length > MAX_MESSAGE) {
    return { ok: false, problem: { field: 'message', message: `Please keep the message under ${MAX_MESSAGE} letters.` } }
  }
  return { ok: true, enquiry: { name, phone, email, message } }
}

/** "98765 43210" → "+91 98765 43210". */
export function showPhone(tenDigits: string): string {
  return `+91 ${tenDigits.slice(0, 5)} ${tenDigits.slice(5)}`
}

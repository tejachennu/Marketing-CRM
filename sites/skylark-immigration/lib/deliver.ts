import 'server-only'
import nodemailer from 'nodemailer'
import { showPhone, type Enquiry } from './enquiry'
import { SITE } from './site'

// Where an enquiry goes: a deal in WAMA CRM, an email, or both (whichever is set up in the
// environment). It counts as delivered when at least one of them took it.

type Channel = { name: string; send: (e: Enquiry, page: string) => Promise<void> }

function wamaChannel(): Channel | null {
  const key = process.env.WAMA_API_KEY?.trim()
  if (!key) return null
  const base = (process.env.WAMA_API_URL?.trim() || 'https://wamacrm.magnetora.in').replace(/\/+$/, '')
  return {
    name: 'WAMA CRM',
    async send(e, page) {
      const res = await fetch(`${base}/api/v1/leads`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `Website enquiry: ${e.name}`,
          contact: { name: e.name, phone: showPhone(e.phone), ...(e.email ? { email: e.email } : {}) },
          source: 'website',
          priority: 'warm',
          description: [e.message || '(No message)', `Sent from ${page}`].join('\n\n'),
        }),
        signal: AbortSignal.timeout(10_000),
      })
      if (!res.ok) throw new Error(`WAMA CRM answered ${res.status}`)
    },
  }
}

function emailChannel(): Channel | null {
  const host = process.env.SMTP_HOST?.trim()
  const user = process.env.SMTP_USER?.trim()
  const pass = process.env.SMTP_PASS
  const to = process.env.ENQUIRY_EMAIL_TO?.trim()
  if (!host || !user || !pass || !to) return null
  const port = Number(process.env.SMTP_PORT) || 465
  const transport = nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } })
  return {
    name: 'email',
    async send(e, page) {
      const lines = [
        `Name: ${e.name}`,
        `Mobile: ${showPhone(e.phone)}`,
        `Email: ${e.email || '(not given)'}`,
        '',
        e.message || '(No message)',
        '',
        `Sent from ${page}`,
      ]
      await transport.sendMail({
        from: { name: `${SITE.shortName} website`, address: process.env.SMTP_FROM?.trim() || user },
        to,
        ...(e.email ? { replyTo: { name: e.name, address: e.email } } : {}),
        subject: `New enquiry: ${e.name} (${showPhone(e.phone)})`,
        text: lines.join('\n'),
      })
    },
  }
}

export type DeliveryResult = 'sent' | 'not_set_up' | 'failed'

export async function deliverEnquiry(e: Enquiry, page: string): Promise<DeliveryResult> {
  const channels = [wamaChannel(), emailChannel()].filter((c): c is Channel => c !== null)
  if (channels.length === 0) return 'not_set_up'
  const results = await Promise.allSettled(channels.map((c) => c.send(e, page)))
  results.forEach((r, i) => {
    if (r.status === 'rejected') console.error(`Enquiry not sent by ${channels[i].name}:`, r.reason)
  })
  return results.some((r) => r.status === 'fulfilled') ? 'sent' : 'failed'
}

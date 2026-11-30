/**
 * The tour new people see after signing up (owner, 30 Nov 2026: "explain about our project features after login").
 * Plain words a shopkeeper understands, picked for the plan (own WhatsApp or not, website) and the connector in use.
 * Browser-safe, no imports.
 */

export type TourIcon = 'hello' | 'chats' | 'ai' | 'desk' | 'shop' | 'pipeline' | 'campaigns' | 'tickets' | 'team' | 'website' | 'bills'

export interface TourSlide {
  id: string
  icon: TourIcon
  title: string
  text: string
  points: string[]
  link?: { href: string; label: string }
}

export interface TourInput {
  connector: 'salon' | 'ecommerce' | 'pipeline' | null
  /** The Sales Pipeline add-on is on next to Front Desk / E-commerce */
  pipeline?: boolean
  ownWhatsApp: boolean
  website: boolean
  canManage: boolean
}

export function tourSlides(input: TourInput): TourSlide[] {
  const slides: TourSlide[] = []
  slides.push({
    id: 'hello', icon: 'hello', title: 'Your business, in one place',
    text: input.ownWhatsApp
      ? 'Customers write to you on WhatsApp. Here your whole team answers them, the AI helps day and night, and every sale, booking and bill is kept.'
      : 'Bills, customers and reports in one place. Customers get their messages on WhatsApp from our number.',
    points: [],
  })
  if (input.ownWhatsApp) {
    slides.push({
      id: 'chats', icon: 'chats', title: 'One WhatsApp inbox for your team',
      text: 'Every customer chat on your number, on the computer and in the phone app.',
      points: ['Your whole team replies from one number', 'Give a chat to a teammate in one tap', 'See who replied and what is still waiting'],
      link: { href: '/dashboard', label: 'Open the chats' },
    })
    slides.push({
      id: 'ai', icon: 'ai', title: 'AI replies, day and night',
      text: 'The AI answers customers from your business details, in English, Telugu or Hindi.',
      points: ['Prices, timings and questions answered at once', 'When it is not sure, it hands the chat to your team', 'You teach it once: your services, prices and rules'],
      link: input.canManage ? { href: '/dashboard/settings?tab=knowledge', label: 'Teach the AI' } : undefined,
    })
  }
  if (input.connector === 'salon') {
    slides.push({
      id: 'desk', icon: 'desk', title: 'Front Desk: bookings and bills',
      text: 'For salons, clinics, studios and service shops.',
      points: ['Customers book on WhatsApp or your booking page', 'GST bills sent to the customer on WhatsApp', 'A review asked after every visit', 'Staff attendance, sales and commission'],
      link: { href: '/dashboard/front-desk', label: 'Open Front Desk' },
    })
  } else if (input.connector === 'ecommerce') {
    slides.push({
      id: 'shop', icon: 'shop', title: 'Sell on WhatsApp and your own store',
      text: 'Your products, orders and payments together.',
      points: ['Your catalog inside WhatsApp, with a cart', 'UPI, card or cash on delivery', 'Orders, delivery and GST invoices', input.website ? 'Your own online store website' : 'Offers and discount codes'],
      link: { href: '/dashboard/commerce?tab=products', label: 'Add your products' },
    })
  }
  if (input.connector === 'pipeline' || input.pipeline) {
    slides.push({
      id: 'pipeline', icon: 'pipeline', title: 'Sales Pipeline: never miss a follow-up',
      text: 'Every enquiry becomes a deal you can see and move.',
      points: ['Deals by stage, from first message to won', 'A reminder when a follow-up is due', 'New chats can become deals by themselves', 'Reports: what you won and why you lost'],
      link: { href: '/dashboard/leads', label: 'Open the pipeline' },
    })
  }
  if (input.ownWhatsApp) {
    slides.push({
      id: 'campaigns', icon: 'campaigns', title: 'Send offers to many customers',
      text: 'Festival offers, reminders and updates, with templates WhatsApp has approved.',
      points: ['Pick customers by tags or upload a list', 'Send now or at a set time', 'See who got it and who read it'],
      link: { href: '/dashboard/campaigns', label: 'See campaigns' },
    })
    slides.push({
      id: 'tickets', icon: 'tickets', title: 'Tickets: nothing is forgotten',
      text: 'A complaint or a question the AI could not answer becomes a ticket for your team.',
      points: ['It goes to whoever has the chat', 'Reply, then mark it solved with a note', 'Urgent ones show first, in red'],
      link: { href: '/dashboard/tickets', label: 'Open tickets' },
    })
  } else {
    slides.push({
      id: 'bills', icon: 'bills', title: 'Bills, invoices and reports',
      text: 'Make a bill in seconds; the customer gets it on WhatsApp from our number.',
      points: ['GST invoices with your logo', 'Sales and expense reports', 'Want your own WhatsApp number, AI replies and campaigns? The Business plan adds them'],
      link: input.canManage ? { href: '/dashboard/billing', label: 'See plans' } : undefined,
    })
  }
  if (input.website && input.connector !== 'pipeline' && input.connector !== null) {
    slides.push({
      id: 'website', icon: 'website', title: 'Your own website',
      text: input.connector === 'salon' ? 'A website with your services, team, reviews and online booking.' : 'An online store with your products, cart and payments.',
      points: ['On our address or your own domain', 'An AI chat on the website answers visitors', 'Customers from Google, Instagram and ads land here'],
    })
  }
  slides.push({
    id: 'team', icon: 'team', title: 'Bring your team',
    text: 'Add your staff and choose what each one sees.',
    points: ['Admin, manager or staff', 'Staff see only their own chats and deals, or all', 'The phone app works even with weak internet'],
    link: input.canManage ? { href: '/dashboard/team', label: 'Add your team' } : undefined,
  })
  return slides
}

export interface FirstStep { id: string; label: string; href: string }

/** The first things to do, shown at the end of the tour (owners and admins). */
export function firstSteps(input: TourInput & { whatsappConnected: boolean }): FirstStep[] {
  if (!input.canManage) return []
  const steps: FirstStep[] = []
  if (input.ownWhatsApp && !input.whatsappConnected) steps.push({ id: 'whatsapp', label: 'Connect your WhatsApp number', href: '/dashboard/settings' })
  if (input.connector === 'salon') steps.push({ id: 'services', label: 'Add your services and team', href: '/dashboard/front-desk?tab=setup' })
  if (input.connector === 'ecommerce') steps.push({ id: 'products', label: 'Add your products', href: '/dashboard/commerce?tab=products' })
  if (input.connector === 'pipeline') steps.push({ id: 'stages', label: 'Set your deal stages', href: '/dashboard/leads?tab=setup' })
  if (input.ownWhatsApp) steps.push({ id: 'ai', label: 'Teach the AI about your business', href: '/dashboard/settings?tab=knowledge' })
  steps.push({ id: 'team', label: 'Add your team', href: '/dashboard/team' })
  return steps
}

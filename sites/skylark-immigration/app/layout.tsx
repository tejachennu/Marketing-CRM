import type { Metadata, Viewport } from 'next'
import { Fraunces, Manrope } from 'next/font/google'
import { SITE } from '@/lib/site'
import './globals.css'

const fraunces = Fraunces({
  subsets: ['latin'],
  style: ['normal', 'italic'],
  axes: ['opsz', 'SOFT'],
  variable: '--font-fraunces',
  display: 'swap',
})

const manrope = Manrope({ subsets: ['latin'], variable: '--font-manrope', display: 'swap' })

const title = 'Skylark Immigration Solutions | Best IELTS PTE Institute & Immigration Consultant In Nangal'
const description =
  'Skylark Immigration Solutions offers trusted and genuine visa consultation services for IELTS, PTE, and more. With over 20 years of experience, we are recognized as the best immigration consultant in Nangal and Una. Study visa consultants for Australia, Canada, Germany, Ireland, New Zealand, Switzerland, USA, Poland, Netherlands, Denmark, Malaysia and UK. Call: 62843 11610'

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title,
  description,
  keywords: [
    'Skylark Immigration',
    'immigration consultant Nangal',
    'IELTS coaching Nangal',
    'PTE coaching Nangal',
    'IELTS PTE Una',
    'study visa Nangal',
    'student visa Nangal',
    'visa consultant Anandpur Sahib',
    'Canada study visa',
    'UK spouse visa',
    'Australia study visa',
  ],
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    url: '/',
    siteName: SITE.name,
    title: 'Skylark Immigration Solutions - Best IELTS PTE Institute & Immigration Consultant In Nangal',
    description,
    locale: 'en_IN',
  },
  twitter: { card: 'summary_large_image', title, description },
  robots: { index: true, follow: true },
}

export const viewport: Viewport = {
  themeColor: '#0b2846',
  width: 'device-width',
  initialScale: 1,
}

const businessData = {
  '@context': 'https://schema.org',
  '@type': 'ProfessionalService',
  name: SITE.name,
  slogan: SITE.tagline,
  url: SITE.url,
  logo: `${SITE.url}/images/logo.webp`,
  image: `${SITE.url}/opengraph-image.jpg`,
  telephone: SITE.phones.map((p) => p.label),
  email: SITE.email,
  address: {
    '@type': 'PostalAddress',
    streetAddress: SITE.address.street,
    addressLocality: SITE.address.city,
    addressRegion: SITE.address.region,
    postalCode: SITE.address.postalCode,
    addressCountry: SITE.address.country,
  },
  areaServed: ['Nangal', 'Una', 'Anandpur Sahib', 'Punjab', 'Himachal Pradesh'],
  founder: { '@type': 'Person', name: SITE.ceo.name, jobTitle: SITE.ceo.role },
  sameAs: Object.values(SITE.social),
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" className={`${fraunces.variable} ${manrope.variable}`}>
      <body>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-full focus:bg-amber focus:px-5 focus:py-3 focus:font-bold focus:text-ink"
        >
          Skip to content
        </a>
        {children}
        <script
          type="application/ld+json"
          // Built from our own constants above, not from anything a visitor typed.
          dangerouslySetInnerHTML={{ __html: JSON.stringify(businessData).replace(/</g, '\\u003c') }}
        />
      </body>
    </html>
  )
}

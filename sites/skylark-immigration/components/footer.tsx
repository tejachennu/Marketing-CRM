import Image from 'next/image'
import { FacebookIcon, InstagramIcon, YoutubeIcon } from './icons'
import { FOOTER_COLUMNS, SITE } from '@/lib/site'

const SOCIAL = [
  { label: 'Facebook', href: SITE.social.facebook, Icon: FacebookIcon },
  { label: 'Instagram', href: SITE.social.instagram, Icon: InstagramIcon },
  { label: 'YouTube', href: SITE.social.youtube, Icon: YoutubeIcon },
]

export function Footer() {
  const year = new Date().getFullYear()
  return (
    <footer className="relative bg-ocean text-white">
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 64"
        preserveAspectRatio="none"
        className="block h-10 w-full bg-mist sm:h-16"
      >
        <path d="M0 64V40C240 8 520 0 760 14c260 15 470 42 680 18V64Z" fill="#071427" />
        <path d="M0 64V52C300 20 560 12 820 30c240 16 440 30 620 6V64Z" fill="#0b3a5b" />
      </svg>

      <div className="container-site grid gap-12 pt-10 pb-12 sm:pt-12 lg:grid-cols-[1.25fr_1fr_1fr_1fr] lg:gap-10">
        <div>
          <a href="#top" className="inline-flex rounded-2xl bg-white p-3" aria-label={`${SITE.name}, back to the top`}>
            <Image src="/images/logo.webp" alt="" width={687} height={250} className="h-16 w-auto sm:h-20" />
          </a>
          <p className="mt-5 max-w-xs text-[15px] leading-relaxed text-white/80">
            We give wings to your dreams.
            <br />
            An ISO 9001:2015 certified company.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-3 lg:col-span-3">
          {FOOTER_COLUMNS.map((col) => (
            <nav key={col.title} aria-label={col.title}>
              <h2 className="text-base font-bold">{col.title}</h2>
              <ul className="mt-4 space-y-1">
                {col.links.map((l) => (
                  <li key={l.label}>
                    <a
                      href="#contact"
                      data-enquiry={l.enquiry}
                      className="inline-flex min-h-9 items-center text-[15px] text-white/75 transition hover:text-white"
                    >
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      </div>

      <div className="container-site flex flex-col gap-4 border-t border-white/15 py-6 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-white/70">
          © {year} {SITE.name} — All rights reserved.
        </p>
        <ul className="flex gap-2" aria-label="Follow us">
          {SOCIAL.map(({ label, href, Icon }) => (
            <li key={label}>
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${SITE.shortName} on ${label}`}
                className="inline-flex size-10 items-center justify-center rounded-full text-white/75 transition hover:bg-white/10 hover:text-white"
              >
                <Icon className="size-5" />
              </a>
            </li>
          ))}
        </ul>
      </div>
    </footer>
  )
}

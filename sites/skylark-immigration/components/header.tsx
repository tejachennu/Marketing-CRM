'use client'

import Image from 'next/image'
import { useEffect, useState } from 'react'
import { Menu, Phone, X } from 'lucide-react'
import { NAV, SITE } from '@/lib/site'

export function Header() {
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    const onWide = () => window.innerWidth >= 1024 && setOpen(false)
    window.addEventListener('keydown', onKey)
    window.addEventListener('resize', onWide)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onWide)
    }
  }, [open])

  return (
    <header
      className={`sticky top-0 z-50 border-b bg-[#fcfbf9]/95 backdrop-blur transition-shadow ${
        scrolled || open ? 'border-line shadow-[0_6px_24px_-16px_rgba(11,31,58,0.45)]' : 'border-transparent'
      }`}
    >
      <div className="container-site flex h-[72px] items-center justify-between gap-4">
        <a href="#top" className="shrink-0 rounded-md" aria-label={`${SITE.name}, back to the top`}>
          <Image src="/images/logo.webp" alt="" width={687} height={250} priority className="h-11 w-auto sm:h-12" />
        </a>

        <nav aria-label="Main" className="hidden lg:block">
          <ul className="flex items-center gap-1 xl:gap-2">
            {NAV.map((item) => (
              <li key={item.href}>
                <a
                  href={item.href}
                  className="rounded-full px-3 py-2 text-[15px] font-semibold text-ink/85 transition hover:bg-navy-900/5 hover:text-ink"
                >
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-2">
          <a href="#contact" data-enquiry="visa" className="btn-amber hidden !min-h-11 !px-6 sm:inline-flex">
            Visa Enquiry
          </a>
          <a
            href={SITE.phones[0].href}
            className="inline-flex size-11 items-center justify-center rounded-full border border-line text-ink sm:hidden"
            aria-label={`Call ${SITE.phones[0].label}`}
          >
            <Phone className="size-5" aria-hidden="true" />
          </a>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="inline-flex size-11 items-center justify-center rounded-full text-ink hover:bg-navy-900/5 lg:hidden"
            aria-expanded={open}
            aria-controls="mobile-menu"
            aria-label={open ? 'Close menu' : 'Open menu'}
          >
            {open ? <X className="size-6" aria-hidden="true" /> : <Menu className="size-6" aria-hidden="true" />}
          </button>
        </div>
      </div>

      <nav
        id="mobile-menu"
        aria-label="Main"
        hidden={!open}
        className="border-t border-line bg-[#fcfbf9] lg:hidden"
      >
        <ul className="container-site flex flex-col py-3">
          {NAV.map((item) => (
            <li key={item.href}>
              <a
                href={item.href}
                onClick={() => setOpen(false)}
                className="flex min-h-12 items-center rounded-lg px-2 text-base font-semibold text-ink hover:bg-navy-900/5"
              >
                {item.label}
              </a>
            </li>
          ))}
          <li className="mt-2 pb-2">
            <a href="#contact" data-enquiry="visa" onClick={() => setOpen(false)} className="btn-amber w-full">
              Visa Enquiry
            </a>
          </li>
        </ul>
      </nav>
    </header>
  )
}

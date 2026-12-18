import { ArrowUpRight } from 'lucide-react'
import { Flag } from './flag'
import { COUNTRIES, VISA_TYPES } from '@/lib/site'

export function Countries() {
  return (
    <section id="countries" aria-labelledby="countries-title" className="bg-cream py-20 sm:py-24">
      <div className="container-site">
        <p className="eyebrow">Countries</p>
        <h2 id="countries-title" className="section-title mt-3 max-w-3xl">
          Visa consultation for UK, Canada, Germany, USA, Australia, and more
        </h2>

        <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-5">
          {COUNTRIES.map((c) => (
            <li key={c.name}>
              <a
                href="#contact"
                data-enquiry={c.enquiry}
                className="group flex h-full min-h-[148px] flex-col justify-between rounded-2xl bg-navy-800 bg-[linear-gradient(135deg,#0f2342_0%,#13294d_100%)] p-6 text-white transition hover:-translate-y-1 hover:shadow-[0_24px_40px_-24px_rgba(11,31,58,0.8)]"
              >
                <span className="flex items-start justify-between gap-3">
                  <span className="flex -space-x-1.5">
                    {c.flags.map((f) => (
                      <Flag key={f} code={f} size={44} className="ring-2 ring-white/30" />
                    ))}
                  </span>
                  <ArrowUpRight
                    className="size-5 text-white/40 transition group-hover:text-amber"
                    aria-hidden="true"
                  />
                </span>
                <span className="mt-6 font-serif text-2xl font-bold">
                  {c.name}
                  <span className="sr-only">: ask about visas</span>
                </span>
              </a>
            </li>
          ))}
        </ul>

        <p className="mt-8 text-[15px] leading-relaxed text-body">
          Immigration Type:{' '}
          {VISA_TYPES.map((t, i) => (
            <span key={t}>
              {i > 0 && <span aria-hidden="true"> · </span>}
              <strong className="font-bold text-ink">{t}</strong>
            </span>
          ))}
        </p>
      </div>
    </section>
  )
}

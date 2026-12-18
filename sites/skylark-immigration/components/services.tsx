import { ArrowRight, Briefcase, FileText, GraduationCap, House, Mic, Send, type LucideIcon } from 'lucide-react'
import { SERVICES, type ServiceIcon } from '@/lib/site'

const ICONS: Record<ServiceIcon, LucideIcon> = {
  ielts: FileText,
  pte: Mic,
  study: GraduationCap,
  work: Briefcase,
  tourist: Send,
  pr: House,
}

export function Services() {
  return (
    <section id="services" aria-labelledby="services-title" className="bg-cream py-20 sm:py-24">
      <div className="container-site">
        <p className="eyebrow">Our services</p>
        <h2 id="services-title" className="section-title mt-3">
          Think Visa, Think Skylark
        </h2>

        <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
          {SERVICES.map((s) => {
            const Icon = ICONS[s.icon]
            return (
              <li
                key={s.title}
                className="group flex flex-col rounded-3xl border border-line bg-white p-7 transition hover:-translate-y-1 hover:shadow-[0_24px_50px_-30px_rgba(11,31,58,0.35)] sm:p-8"
              >
                <span className="inline-flex size-12 items-center justify-center rounded-xl bg-sky-soft text-sky">
                  <Icon className="size-[22px]" strokeWidth={1.8} aria-hidden="true" />
                </span>
                <h3 className="mt-6 font-serif text-2xl leading-tight font-bold text-ink">{s.title}</h3>
                <p className="mt-3 flex-1 text-[15.5px] leading-[1.7] text-body">
                  <span className="font-semibold text-ink/80">{s.lead}</span> {s.text}
                </p>
                <a
                  href="#contact"
                  data-enquiry={s.enquiry}
                  className="mt-6 inline-flex min-h-11 items-center gap-1.5 self-start font-bold text-sky hover:text-navy-850"
                >
                  {s.cta}
                  <ArrowRight className="size-4 transition group-hover:translate-x-0.5" aria-hidden="true" />
                  <span className="sr-only">about {s.title}</span>
                </a>
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}

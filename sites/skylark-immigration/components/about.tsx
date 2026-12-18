import Image from 'next/image'
import { ABOUT, SITE, STATS } from '@/lib/site'

export function About() {
  const [intro, ...rest] = ABOUT
  return (
    <section id="about" aria-labelledby="about-title" className="bg-cream py-20 sm:py-24">
      <div className="container-site grid items-start gap-12 lg:grid-cols-2 lg:gap-16">
        <div>
          <div className="rounded-[28px] bg-navy-900 bg-[radial-gradient(80%_70%_at_50%_0%,#163563_0%,transparent_75%)] px-6 py-12 text-center text-white sm:px-10">
            <div className="mx-auto inline-flex rounded-2xl bg-white p-3 shadow-[0_10px_30px_-12px_rgba(0,0,0,0.5)]">
              <Image src="/images/logo.webp" alt={SITE.name} width={687} height={250} className="h-20 w-auto sm:h-24" />
            </div>
            <p className="mt-7 font-serif text-[1.7rem] font-bold">{SITE.ceo.name}</p>
            <p className="mt-1 text-white/70">{SITE.ceo.role}</p>
            <dl className="mt-8 flex flex-wrap justify-center gap-x-10 gap-y-5">
              {STATS.slice(0, 2).map((s) => (
                <div key={s.label} className="flex flex-col-reverse">
                  <dt className="mt-1 text-sm text-white/65">{s.label}</dt>
                  <dd className="font-serif text-4xl font-bold">{s.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>

        <div>
          <p className="eyebrow">About us</p>
          <h2 id="about-title" className="section-title mt-3">
            SkyLark Immigration Solutions: We Give Wings To Your Dreams
          </h2>
          <p className="mt-7 text-lg leading-relaxed text-ink/80">{intro}</p>
          <div className="mt-5 space-y-4 text-[15.5px] leading-[1.75] text-body">
            {rest.map((p) => (
              <p key={p.slice(0, 24)}>{p}</p>
            ))}
          </div>
          <p className="mt-6 text-[15px] font-semibold text-ink">
            {SITE.ceo.name}, {SITE.ceo.role}
          </p>
        </div>
      </div>
    </section>
  )
}

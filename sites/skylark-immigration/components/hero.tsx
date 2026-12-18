import Image from 'next/image'
import { Phone } from 'lucide-react'
import { Flag } from './flag'
import { HERO_FLAGS, SITE, STATS } from '@/lib/site'

export function Hero() {
  return (
    <section
      id="top"
      aria-labelledby="hero-title"
      className="relative overflow-hidden bg-navy-850 bg-[radial-gradient(70%_60%_at_30%_10%,#123459_0%,transparent_70%)] text-white"
    >
      <div className="container-site grid items-center gap-12 pt-14 pb-12 sm:pt-20 lg:grid-cols-[1.1fr_1fr] lg:gap-16 lg:pt-24 lg:pb-16">
        <div className="rise">
          <p className="inline-flex items-center rounded-full border border-white/20 bg-white/5 px-4 py-2 text-[13px] font-semibold text-white/90 sm:text-sm">
            {SITE.iso}
          </p>
          <h1
            id="hero-title"
            className="mt-6 font-serif text-[2.15rem] leading-[1.08] font-bold tracking-[-0.015em] sm:text-6xl lg:text-[3.6rem]"
          >
            <span className="lg:block">A one stop solution</span> <span className="lg:block">for all your</span>{' '}
            <span className="lg:block">
              <em className="font-semibold text-amber">immigration</em> needs
            </span>
          </h1>
          <p className="mt-6 max-w-xl text-[17px] leading-relaxed text-white/80 sm:text-lg">
            Welcome to Skylark Immigration Solutions, where we give wings to your dreams. Whether you’re aiming to study,
            work, travel, or permanently settle abroad, Skylark is your ultimate destination for seamless visa solutions and
            unparalleled guidance.
          </p>
          <div className="mt-9 flex flex-wrap gap-3 sm:gap-4">
            <a href="#contact" data-enquiry="visa" className="btn-amber">
              Free Consultation
            </a>
            <a href={SITE.phones[0].href} className="btn-outline-light" aria-label={`Call ${SITE.phones[0].label}`}>
              <Phone className="size-4" aria-hidden="true" />
              {SITE.phones[0].short}
            </a>
          </div>
          <dl className="mt-12 flex flex-wrap gap-x-10 gap-y-6 sm:gap-x-12">
            {STATS.map((s) => (
              <div key={s.label} className="flex flex-col-reverse">
                <dt className="mt-1 text-sm text-white/65">{s.label}</dt>
                <dd className="font-serif text-4xl font-bold sm:text-[2.6rem]">{s.value}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="rise [animation-delay:120ms]">
          <Image
            src="/images/study-visa-poster.jpg"
            alt="Skylark Immigration Solutions: we give wings to your dreams. Study visa for Canada, UK, USA, Germany and Australia. Call 62843-11610."
            width={725}
            height={578}
            priority
            sizes="(min-width: 1200px) 520px, (min-width: 1024px) 45vw, 100vw"
            className="w-full rounded-3xl shadow-[0_30px_60px_-30px_rgba(0,0,0,0.6)]"
          />
          <ul className="mt-5 flex flex-wrap gap-2.5" aria-label="Countries we help with">
            {HERO_FLAGS.map((f) => (
              <li
                key={f.code}
                className="inline-flex items-center gap-2 rounded-full bg-white/[0.08] py-1.5 pr-4 pl-1.5 text-sm font-semibold text-white/90"
              >
                <Flag code={f.code} size={26} />
                {f.name}
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="container-site pb-14 sm:pb-20">
        <Image
          src="/images/genuine-consultants-banner.jpg"
          alt="Most genuine immigration consultants with 20+ years of experience: study, work, visitor and spouse visas. Fastest file process, reasonable price, well educated staff, industry leaders, approved by Punjab Govt. (Lic. No. 104), ISO certified company."
          width={1742}
          height={768}
          sizes="(min-width: 1200px) 1120px, 92vw"
          className="w-full rounded-2xl sm:rounded-3xl"
        />
      </div>
    </section>
  )
}

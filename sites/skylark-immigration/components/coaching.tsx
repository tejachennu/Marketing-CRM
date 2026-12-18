import Image from 'next/image'
import { TESTS } from '@/lib/site'

export function Coaching() {
  return (
    <section id="coaching" aria-labelledby="coaching-title" className="bg-navy-900 py-20 text-white sm:py-24">
      <div className="container-site grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
        <div>
          <p className="eyebrow !text-sky-bright">Coaching services</p>
          <h2 id="coaching-title" className="section-title mt-3 !text-white">
            Best IELTS / PTE Institute in Nangal
          </h2>
          <p className="mt-7 max-w-xl text-[17px] leading-relaxed text-white/80">
            We are the best IELTS/PTE institute in Nangal and the most genuine immigration consultant. Our expert team is
            dedicated to providing you with personalized assistance and ensuring your journey to success is smooth and
            efficient.
          </p>
          <ul className="mt-8 flex flex-wrap gap-3" aria-label="Tests we coach for">
            {TESTS.map((t) => (
              <li key={t}>
                <a
                  href="#contact"
                  data-enquiry={t.toLowerCase()}
                  className="inline-flex min-h-11 items-center rounded-full border border-white/30 px-5 text-[15px] font-bold tracking-wider uppercase transition hover:border-white hover:bg-white/10"
                >
                  {t}
                </a>
              </li>
            ))}
          </ul>
          <a href="#contact" data-enquiry="coaching" className="btn-amber mt-9">
            IELTS/PTE Enquiry
          </a>
        </div>
        <Image
          src="/images/london.jpg"
          alt="Big Ben and the Houses of Parliament in London, beside a red telephone box"
          width={1254}
          height={836}
          sizes="(min-width: 1024px) 560px, 92vw"
          className="aspect-[3/2] w-full rounded-3xl object-cover"
        />
      </div>
    </section>
  )
}

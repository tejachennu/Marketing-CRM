import { REASONS } from '@/lib/site'

export function WhyUs() {
  return (
    <section id="why-us" aria-labelledby="why-title" className="bg-mist pt-20 pb-10 sm:pt-24 sm:pb-12">
      <div className="container-site">
        <p className="eyebrow">Get visa consultation services</p>
        <h2 id="why-title" className="section-title mt-3">
          Why Choose Us?
        </h2>
        <p className="mt-7 max-w-2xl text-[17px] leading-relaxed text-body">
          Looking to move abroad? Our visa consultation services are tailored to help you achieve your dreams of living in
          countries like the UK, Canada, Germany, USA, Australia, and beyond. As the best immigration company in the region,
          we pride ourselves on being a trusted and genuine provider with over 20 years of experience in the industry.
        </p>

        <ul className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
          {REASONS.map((r) => (
            <li key={r.title} className="rounded-3xl border border-line bg-white p-7">
              <h3 className="font-serif text-xl font-bold text-ink">{r.title}</h3>
              <p className="mt-3 text-[15.5px] leading-[1.7] text-body">{r.text}</p>
            </li>
          ))}
          <li className="flex flex-col justify-between gap-7 rounded-3xl bg-navy-900 p-7 text-white">
            <p className="text-[15.5px] leading-[1.7] text-white/85">
              Whether you’re seeking a student visa, work visa, or permanent residency, our comprehensive visa consultation
              services cover all aspects of the immigration process. Contact us today to start your journey with the best
              immigration company in Nangal and Una.
            </p>
            <a href="#contact" data-enquiry="visa" className="btn-amber self-start">
              Free Consultation
            </a>
          </li>
        </ul>
      </div>
    </section>
  )
}

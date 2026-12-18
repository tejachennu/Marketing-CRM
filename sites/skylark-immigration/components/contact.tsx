import { MapPin } from 'lucide-react'
import { EnquiryForm } from './enquiry-form'
import { FacebookIcon, InstagramIcon, YoutubeIcon } from './icons'
import { SITE } from '@/lib/site'

const SOCIAL = [
  { label: 'Facebook', href: SITE.social.facebook, Icon: FacebookIcon },
  { label: 'Instagram', href: SITE.social.instagram, Icon: InstagramIcon },
  { label: 'YouTube', href: SITE.social.youtube, Icon: YoutubeIcon },
]

export function Contact() {
  return (
    <section id="contact" aria-labelledby="contact-title" className="bg-mist py-20 sm:py-24">
      <div className="container-site grid items-center gap-12 lg:grid-cols-2 lg:gap-16">
        <div>
          <p className="eyebrow">Contact</p>
          <h2 id="contact-title" className="section-title mt-3">
            Contact Us
          </h2>
          <p className="mt-7 max-w-lg text-[17px] leading-relaxed text-body">
            Contact us today to embark on your journey to success with Skylark Immigration Solutions! Our representative will
            call you soon.
          </p>

          <dl className="mt-9 space-y-6">
            <div>
              <dt className="eyebrow !text-[12px]">Address</dt>
              <dd className="mt-1.5">
                <address className="text-base leading-relaxed text-ink not-italic">{SITE.address.line}</address>
                <a
                  href={SITE.mapUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1.5 inline-flex min-h-10 items-center gap-1.5 font-bold text-sky underline underline-offset-4 hover:text-navy-850"
                >
                  <MapPin className="size-4" aria-hidden="true" />
                  Open in Google Maps
                </a>
              </dd>
            </div>
            <div>
              <dt className="eyebrow !text-[12px]">Phone</dt>
              <dd className="mt-1.5 flex flex-wrap items-center gap-x-2 text-base text-ink">
                {SITE.phones.map((p, i) => (
                  <span key={p.href} className="inline-flex items-center gap-2">
                    {i > 0 && <span aria-hidden="true">·</span>}
                    <a href={p.href} className="inline-flex min-h-10 items-center underline underline-offset-4 hover:text-sky">
                      {p.label}
                    </a>
                  </span>
                ))}
              </dd>
            </div>
            <div>
              <dt className="eyebrow !text-[12px]">Email</dt>
              <dd className="mt-1.5 text-base text-ink">
                <a
                  href={`mailto:${SITE.email}`}
                  className="inline-flex min-h-10 items-center break-all underline underline-offset-4 hover:text-sky"
                >
                  {SITE.email}
                </a>
              </dd>
            </div>
            <div>
              <dt className="eyebrow !text-[12px]">Follow us</dt>
              <dd className="mt-2.5 flex gap-2.5">
                {SOCIAL.map(({ label, href, Icon }) => (
                  <a
                    key={label}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${SITE.shortName} on ${label}`}
                    className="inline-flex size-11 items-center justify-center rounded-full bg-white text-ink shadow-sm ring-1 ring-line transition hover:text-sky"
                  >
                    <Icon className="size-5" />
                  </a>
                ))}
              </dd>
            </div>
          </dl>
        </div>

        <div className="relative rounded-[28px] border border-line bg-white p-6 shadow-[0_30px_60px_-36px_rgba(11,31,58,0.45)] sm:p-9">
          <EnquiryForm />
        </div>
      </div>
    </section>
  )
}

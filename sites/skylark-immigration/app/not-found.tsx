import Link from 'next/link'
import { SITE } from '@/lib/site'

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-navy-850 px-6 text-center text-white">
      <p className="eyebrow !text-sky-bright">Page not found</p>
      <h1 className="mt-4 font-serif text-4xl font-bold sm:text-5xl">This page took a different flight</h1>
      <p className="mt-5 max-w-md text-white/75">
        The page you were looking for is not here. Go back to the home page, or call us on {SITE.phones[0].label}.
      </p>
      <div className="mt-9 flex flex-wrap justify-center gap-3">
        <Link href="/" className="btn-amber">
          Go to the home page
        </Link>
        <a href={SITE.phones[0].href} className="btn-outline-light">
          Call {SITE.phones[0].short}
        </a>
      </div>
    </main>
  )
}

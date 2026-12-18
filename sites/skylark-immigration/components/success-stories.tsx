'use client'

import Image from 'next/image'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { STORIES } from '@/lib/site'

export function SuccessStories() {
  const row = useRef<HTMLUListElement>(null)
  const [canBack, setCanBack] = useState(false)
  const [canNext, setCanNext] = useState(false)

  const measure = useCallback(() => {
    const el = row.current
    if (!el) return
    setCanBack(el.scrollLeft > 4)
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 4)
  }, [])

  useEffect(() => {
    const el = row.current
    if (!el) return
    measure()
    const watcher = new ResizeObserver(measure)
    watcher.observe(el)
    el.addEventListener('scroll', measure, { passive: true })
    return () => {
      watcher.disconnect()
      el.removeEventListener('scroll', measure)
    }
  }, [measure])

  const move = (direction: 1 | -1) => {
    const el = row.current
    if (!el) return
    const card = el.querySelector('li')
    const step = card ? card.getBoundingClientRect().width + 20 : el.clientWidth * 0.8
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollBy({ left: direction * step, behavior: smooth ? 'smooth' : 'auto' })
  }

  const showButtons = canBack || canNext

  return (
    <section id="stories" aria-labelledby="stories-title" className="bg-mist pt-10 pb-12 sm:pt-12 sm:pb-16">
      <div className="container-site">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="eyebrow">Success stories</p>
            <h2 id="stories-title" className="section-title mt-3">
              Dreams that took flight
            </h2>
          </div>
          {showButtons && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => move(-1)}
                disabled={!canBack}
                aria-label="Previous stories"
                className="inline-flex size-12 items-center justify-center rounded-full border border-navy-900/15 bg-white text-ink transition hover:border-navy-900/40 disabled:opacity-35"
              >
                <ChevronLeft className="size-5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => move(1)}
                disabled={!canNext}
                aria-label="More stories"
                className="inline-flex size-12 items-center justify-center rounded-full border border-navy-900/15 bg-white text-ink transition hover:border-navy-900/40 disabled:opacity-35"
              >
                <ChevronRight className="size-5" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        <ul
          ref={row}
          className="no-scrollbar -mx-5 mt-10 flex snap-x snap-mandatory gap-5 overflow-x-auto scroll-px-5 px-5 pb-10 sm:-mx-8 sm:scroll-px-8 sm:px-8 lg:mx-0 lg:scroll-px-0 lg:px-0"
          aria-label="Students and families we have helped"
        >
          {STORIES.map((s) => (
            <li
              key={s.src}
              className="w-[78%] max-w-[320px] shrink-0 snap-start sm:w-[300px] lg:w-[21.5%] lg:max-w-none"
            >
              <Image
                src={s.src}
                alt={`${s.name} with the Skylark team: ${s.result}`}
                width={720}
                height={1280}
                sizes="(min-width: 1024px) 260px, 300px"
                className="aspect-[9/16] w-full rounded-2xl object-cover shadow-[0_20px_40px_-28px_rgba(11,31,58,0.6)]"
              />
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/* eslint-disable @next/next/no-img-element -- tiny local SVGs, no resizing needed */
import type { FlagCode } from '@/lib/site'

const NAMES: Record<FlagCode, string> = {
  ca: 'Canada',
  gb: 'United Kingdom',
  us: 'USA',
  de: 'Germany',
  au: 'Australia',
  ae: 'UAE',
  fr: 'France',
  it: 'Italy',
  es: 'Spain',
  se: 'Sweden',
}

/** A round flag. Decorative by default (the country name is written next to it). */
export function Flag({ code, size = 24, label = false, className = '' }: { code: FlagCode; size?: number; label?: boolean; className?: string }) {
  return (
    <img
      src={`/flags/${code}.svg`}
      width={size}
      height={size}
      alt={label ? `${NAMES[code]} flag` : ''}
      aria-hidden={label ? undefined : true}
      className={`shrink-0 rounded-full object-cover ${className}`}
      decoding="async"
    />
  )
}

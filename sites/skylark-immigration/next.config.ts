import path from 'node:path'
import type { NextConfig } from 'next'

// This site sits inside a bigger repository: build only this folder, never the one above it.
const root = path.resolve(__dirname)

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
]

const nextConfig: NextConfig = {
  poweredByHeader: false,
  turbopack: { root },
  outputFileTracingRoot: root,
  images: { formats: ['image/avif', 'image/webp'] },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }]
  },
  async redirects() {
    // Addresses from the old website, so saved links and Google results still land somewhere useful.
    return [
      { source: '/index.html', destination: '/', permanent: true },
      { source: '/about.html', destination: '/#about', permanent: true },
      { source: '/contact.html', destination: '/#contact', permanent: true },
      { source: '/visaenq.php', destination: '/?enquiry=visa#contact', permanent: true },
      { source: '/ieltsenq.php', destination: '/?enquiry=coaching#contact', permanent: true },
    ]
  },
}

export default nextConfig

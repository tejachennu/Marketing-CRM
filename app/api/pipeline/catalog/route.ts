import { NextRequest, NextResponse } from 'next/server'
import { pipelineAccess, serverError } from '@/lib/pipeline/server'
import { catalogFor } from '@/lib/pipeline/extras-store'

export const runtime = 'nodejs'

// GET ?organizationId&q=: shop products and Front Desk services to add to a deal (name, price, GST rate)
export async function GET(request: NextRequest) {
  const url = new URL(request.url)
  const access = await pipelineAccess(request, url.searchParams.get('organizationId'))
  if (!access.ok) return access.response
  try {
    const items = await catalogFor(access.ctx.db, access.ctx.organizationId, String(url.searchParams.get('q') || ''))
    return NextResponse.json({ success: true, items })
  } catch (error) {
    return serverError('catalog', error)
  }
}

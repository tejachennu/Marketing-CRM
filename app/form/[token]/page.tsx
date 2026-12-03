import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PublicForm } from '@/components/forms/public-form'
import { getSupabaseAdminClient } from '@/lib/api-auth-helper'
import { BRAND } from '@/lib/brand'
import { isFormLinkToken, readFields, requestStatus } from '@/lib/pipeline/forms-rules'
import { formBusiness, requestByToken } from '@/lib/pipeline/forms-store'

// A form sent from a deal in the Sales Pipeline (/form/<token>): the customer fills it here, no sign-in (the link is the key).

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ token: string }> }

async function load(token: string) {
  if (!isFormLinkToken(token)) return null
  const db = getSupabaseAdminClient()
  const request = await requestByToken(db, token)
  if (!request) return null
  return { request, business: await formBusiness(db, request.organization_id) }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params
  const found = await load(token)
  return { title: found ? `${found.request.form_name} · ${found.business.name}` : 'Form', robots: { index: false, follow: false } }
}

export default async function PublicFormPage({ params }: Props) {
  const { token } = await params
  const found = await load(token)
  if (!found) notFound()
  const { request, business } = found
  const snapshot = request.snapshot || {}
  return (
    <main className="min-h-dvh bg-[#f4f6fa] text-[#0E1B3D] [color-scheme:light] px-4 py-6 sm:py-10">
      <div className="mx-auto w-full max-w-xl">
        <PublicForm
          token={token}
          status={requestStatus(request)}
          name={String(request.form_name || snapshot.name || 'Form')}
          intro={String(snapshot.intro || '')}
          thanks={String(snapshot.thanks || '')}
          fields={readFields(snapshot.fields)}
          business={business}
        />
        <p className="mt-6 text-center text-[12.5px] text-[#8a94a8]">Made with {BRAND.name}</p>
      </div>
    </main>
  )
}

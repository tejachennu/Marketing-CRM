import { NextRequest, NextResponse } from 'next/server'
import { checkSuperAdmin } from '@/lib/superadmin-auth'
import { getSupabaseAdminClient } from '@/lib/api-auth-helper'
import { latestAppErrors } from '@/lib/app-errors'

export const runtime = 'nodejs'

// GET: the latest problems the phone app ran into, newest first (Super Admin → App problems)
export async function GET(request: NextRequest) {
  if (!(await checkSuperAdmin(request))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  try {
    return NextResponse.json(await latestAppErrors(getSupabaseAdminClient(), 150))
  } catch (error: any) {
    return NextResponse.json({ error: `App problems could not be read: ${error?.message || 'unknown error'}` }, { status: 500 })
  }
}

// DELETE ?id=: forget one problem (fixed in a new version)
export async function DELETE(request: NextRequest) {
  if (!(await checkSuperAdmin(request))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const id = new URL(request.url).searchParams.get('id') || ''
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Which problem?' }, { status: 400 })
  const { error } = await getSupabaseAdminClient().from('app_errors').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ success: true })
}

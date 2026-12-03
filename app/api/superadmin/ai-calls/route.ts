import { NextRequest, NextResponse } from 'next/server'
import { checkSuperAdmin, getSupabaseAdminClient } from '@/lib/superadmin-auth'
import { cleanRun, readPeople, resultsCsv } from '@/lib/ai-calls/rules'
import { advanceRun, callingSetupMissing, createRun, listRuns, loadRun, retryRun, setRunStatus } from '@/lib/ai-calls/store'

export const runtime = 'nodejs'
export const maxDuration = 60

/**
 * Super Admin → AI calling (prototype).
 * GET: the calling lists and what is missing to place calls. ?runId= → one list with every call. &csv=1 → results file.
 */
export async function GET(request: NextRequest) {
  const actor = await checkSuperAdmin(request)
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const db = getSupabaseAdminClient()
  const params = new URL(request.url).searchParams
  const runId = params.get('runId')
  if (runId) {
    const loaded = await loadRun(db, runId)
    if (!loaded) return NextResponse.json({ error: 'This list was not found.' }, { status: 404 })
    if (params.get('csv') === '1') {
      return new NextResponse(resultsCsv(loaded.run.questions || [], loaded.calls), {
        headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="ai-calls-${runId.slice(0, 8)}.csv"` },
      })
    }
    return NextResponse.json(loaded)
  }
  const { runs, error } = await listRuns(db)
  return NextResponse.json({ runs, missing: callingSetupMissing(), ...(error ? { error } : {}) })
}

/**
 * POST { action }:
 *   create { title, language, greeting, questions, people (text: one person per line or CSV) }
 *   start | pause | tick | retry { runId }
 *   delete { runId }
 */
export async function POST(request: NextRequest) {
  const actor = await checkSuperAdmin(request)
  if (!actor) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const db = getSupabaseAdminClient()
  const body = await request.json().catch(() => ({}))
  const action = String(body?.action || '')

  if (action === 'create') {
    const checked = cleanRun(body)
    if ('error' in checked) return NextResponse.json({ error: checked.error }, { status: 400 })
    const { people, problems } = readPeople(body.people)
    if (!people.length) return NextResponse.json({ error: problems[0] || 'Add at least one person with an Indian mobile number.', problems }, { status: 400 })
    const made = await createRun(db, checked.run, people, actor.id)
    if ('error' in made) return NextResponse.json({ error: made.error }, { status: 500 })
    return NextResponse.json({ run: made.run, people: people.length, problems })
  }

  const runId = String(body?.runId || '')
  if (!runId) return NextResponse.json({ error: 'Which list?' }, { status: 400 })

  if (action === 'start') {
    const missing = callingSetupMissing()
    if (missing.length) return NextResponse.json({ error: `Calling is not set up yet. Add in Vercel: ${missing.join(', ')}.`, missing }, { status: 400 })
    await setRunStatus(db, runId, 'running')
    return NextResponse.json(await advanceRun(db, runId))
  }
  if (action === 'pause') {
    await setRunStatus(db, runId, 'paused')
    return NextResponse.json({ paused: true })
  }
  if (action === 'tick') return NextResponse.json(await advanceRun(db, runId))
  if (action === 'retry') {
    const again = await retryRun(db, runId)
    return NextResponse.json({ again })
  }
  if (action === 'delete') {
    const loaded = await loadRun(db, runId)
    if (loaded?.calls.some((c: any) => c.status === 'calling')) return NextResponse.json({ error: 'Calls are still going on. Pause and wait for them to finish first.' }, { status: 409 })
    await db.from('ai_call_runs').delete().eq('id', runId)
    return NextResponse.json({ deleted: true })
  }
  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}

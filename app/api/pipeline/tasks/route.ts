import { NextRequest, NextResponse } from 'next/server'
import { pipelineAccess, serverError } from '@/lib/pipeline/server'
import { findLead } from '@/lib/pipeline/store'
import { isUuid } from '@/lib/pipeline/rules'
import { cleanTask } from '@/lib/pipeline/extras-rules'
import { createTask, deleteTask, findTask, listTasks, myDueTasks, updateTask } from '@/lib/pipeline/extras-store'

export const runtime = 'nodejs'

const NOT_FOUND = 'This deal was not found, or it belongs to someone else.'
const NO_TASK = 'This task was not found.'

// GET ?organizationId&leadId=: a deal's tasks (open first, then done)
// GET ?organizationId&status=open|done&who=mine|all|<user id>: the to-do list (people who see every deal see every task)
// GET ?organizationId&due=1: my tasks whose time came in the last 15 minutes (the pop-up reminder)
export async function GET(request: NextRequest) {
  const url = new URL(request.url)
  const access = await pipelineAccess(request, url.searchParams.get('organizationId'))
  if (!access.ok) return access.response
  const { actor } = access.ctx
  try {
    if (url.searchParams.get('due') === '1') return NextResponse.json({ success: true, tasks: await myDueTasks(actor) })
    const leadId = url.searchParams.get('leadId')
    if (leadId) {
      const lead = await findLead(actor, leadId)
      if (!lead) return NextResponse.json({ error: NOT_FOUND }, { status: 404 })
      const [open, done] = await Promise.all([listTasks(actor, { leadId, status: 'open' }), listTasks(actor, { leadId, status: 'done', limit: 20 })])
      return NextResponse.json({ success: true, tasks: [...open, ...done] })
    }
    const status = url.searchParams.get('status') === 'done' ? 'done' : 'open'
    const who = url.searchParams.get('who')
    const tasks = await listTasks(actor, { status, who: who === 'mine' || who === 'all' || isUuid(who) ? who : 'all', limit: status === 'done' ? 50 : 300 })
    return NextResponse.json({ success: true, tasks })
  } catch (error) {
    return serverError('tasks', error)
  }
}

// POST { organizationId, leadId, title, kind?, due_at?, assigned_to? }: a new task on a deal
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const access = await pipelineAccess(request, body?.organizationId, 'records.write')
  if (!access.ok) return access.response
  const parsed = cleanTask(body)
  if ('error' in parsed) return NextResponse.json({ error: parsed.error, field: parsed.field }, { status: 400 })
  const { actor } = access.ctx
  try {
    const lead = isUuid(body?.leadId) ? await findLead(actor, body.leadId) : null
    if (!lead) return NextResponse.json({ error: NOT_FOUND }, { status: 404 })
    const result = await createTask(actor, lead, parsed.value)
    if ('error' in result) return NextResponse.json({ error: result.error, field: result.field }, { status: 403 })
    return NextResponse.json({ success: true, task: result.task })
  } catch (error) {
    return serverError('task', error)
  }
}

// PATCH { organizationId, taskId, done?, title?, kind?, due_at?, assigned_to? }
export async function PATCH(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const access = await pipelineAccess(request, body?.organizationId, 'records.write')
  if (!access.ok) return access.response
  const parsed = cleanTask(body, true)
  if ('error' in parsed) return NextResponse.json({ error: parsed.error, field: parsed.field }, { status: 400 })
  if (body?.done !== undefined && typeof body.done !== 'boolean') return NextResponse.json({ error: 'Done is true or false.', field: 'done' }, { status: 400 })
  const { actor } = access.ctx
  try {
    const task = isUuid(body?.taskId) ? await findTask(actor, body.taskId) : null
    // Their own task, or one on a deal they can see
    if (!task || (task.assigned_to !== actor.userId && !(await findLead(actor, task.lead_id)))) return NextResponse.json({ error: NO_TASK }, { status: 404 })
    const result = await updateTask(actor, task, { ...parsed.value, ...(body?.done !== undefined ? { done: body.done } : {}) })
    if ('error' in result) return NextResponse.json({ error: result.error }, { status: 403 })
    return NextResponse.json({ success: true, task: result.task })
  } catch (error) {
    return serverError('task change', error)
  }
}

// DELETE ?organizationId&taskId=
export async function DELETE(request: NextRequest) {
  const url = new URL(request.url)
  const access = await pipelineAccess(request, url.searchParams.get('organizationId'), 'records.write')
  if (!access.ok) return access.response
  const { actor } = access.ctx
  try {
    const taskId = url.searchParams.get('taskId')
    const task = isUuid(taskId) ? await findTask(actor, taskId!) : null
    if (!task || (task.assigned_to !== actor.userId && !(await findLead(actor, task.lead_id)))) return NextResponse.json({ error: NO_TASK }, { status: 404 })
    const result = await deleteTask(actor, task)
    if ('error' in result) return NextResponse.json({ error: result.error }, { status: 403 })
    return NextResponse.json({ success: true })
  } catch (error) {
    return serverError('task remove', error)
  }
}

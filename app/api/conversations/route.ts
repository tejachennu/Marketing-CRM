import { ticketsFollowChat } from '@/lib/tickets/store'
import { dealsFollowChat } from '@/lib/pipeline/team-moves'
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { verifyOrgAccess } from '@/lib/api-auth-helper'
import { sanitizeSearchTerm } from '@/lib/utils'
import { canSeeAllChats } from '@/lib/rbac'
import { getAssignedConversationScope, isUuid, verifyConversationAccess } from '@/lib/record-visibility'
import { sendPush } from '@/lib/push'

function getSupabaseClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Missing Supabase environment variables')
  }

  return createClient(supabaseUrl, supabaseKey)
}

// GET: List conversations with their contacts
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const orgId = searchParams.get('organizationId')
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '20', 10) || 20))
    const unreadOnly = searchParams.get('unread') === 'true'
    const search = sanitizeSearchTerm(searchParams.get('search'))
    const specificId = searchParams.get('id')
    const requestedAssignee = searchParams.get('assignedTo') || null
    // Each inbox lists its own chats: WhatsApp (Conversations) or Instagram. No channel: every chat (the mobile app).
    const channelParam = searchParams.get('channel')
    const channel = channelParam === 'instagram' || channelParam === 'whatsapp' ? channelParam : null
    const onChannel = (q: any, use = true) => (!use || !channel ? q : channel === 'instagram' ? q.eq('channel', 'instagram') : q.neq('channel', 'instagram'))
    const offset = (page - 1) * limit

    if (!orgId) {
      return NextResponse.json({ error: 'Missing organizationId' }, { status: 400 })
    }

    const authResult = await verifyOrgAccess(request, orgId)
    if (!authResult.authorized) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status })
    }

    if (requestedAssignee && !isUuid(requestedAssignee)) {
      return NextResponse.json({ error: 'Invalid assignedTo' }, { status: 400 })
    }

    // Who the list is limited to is decided here, from the caller's role, never from the request alone:
    // someone who only sees their own work is always limited to themselves; anyone else may filter by a teammate.
    const assignedTo: string | null = canSeeAllChats(authResult.user) ? requestedAssignee : authResult.user.id

    const supabase = getSupabaseClient()

    // ── Role-based filtering: assigned conversations plus those of the user's active leads and open tickets ──
    // Applied to a single-conversation lookup too, so an id cannot be used to open someone else's chat.
    const scope = assignedTo ? await getAssignedConversationScope(supabase, assignedTo, orgId) : null
    const buildQuery = (useChannel: boolean) => { let query = onChannel(supabase
      .from('conversations')
      .select(
        `
        id,
        organization_id,
        contact_id,
        lead_id,
        is_active,
        last_message_at,
        unread_count,
        auto_reply_enabled,
        assigned_to,
        created_at,
        updated_at,
        contact:contact_id (
          id,
          first_name,
          last_name,
          phone_number,
          whatsapp_number,
          email,
          company
        )
      `,
        { count: 'exact' }
      )
      .eq('organization_id', orgId), useChannel && !specificId)

    if (specificId) {
      query = query.eq('id', specificId)
    }

    if (scope) {
      query = query.or(scope.orFilter)
    }
    return query }
    let query = buildQuery(true)

    // ── Calculate unread messages count (total unread messages for matching conversations) ──
    let unreadMessagesCount = 0
    let sumQuery = onChannel(supabase
      .from('conversations')
      .select('unread_count')
      .eq('organization_id', orgId)
      .gt('unread_count', 0))

    if (scope) {
      sumQuery = sumQuery.or(scope.orFilter)
    }

    const { data: sumData } = await sumQuery
    unreadMessagesCount = (sumData || []).reduce((sum: number, c: any) => sum + (c.unread_count || 0), 0)

    if (unreadOnly && !specificId) {
      query = query.gt('unread_count', 0)
    }

    let searchContactIds: string[] = []
    if (search && !specificId) {
      // Find matching contacts first, then scope conversations
      const { data: matchedContacts } = await supabase
        .from('contacts')
        .select('id')
        .eq('organization_id', orgId)
        // Instagram chats are found by @username too
        .or(`first_name.ilike.%${search}%,last_name.ilike.%${search}%,phone_number.ilike.%${search}%${channel === 'instagram' ? `,instagram_username.ilike.%${search.replace(/^@/, '')}%` : ''}`)

      const contactIds = (matchedContacts || []).map((c: any) => c.id)
      searchContactIds = contactIds
      if (contactIds.length > 0) {
        query = query.in('contact_id', contactIds)
      } else {
        return NextResponse.json({
          success: true,
          conversations: [],
          count: 0,
          page,
          limit,
          hasMore: false,
        })
      }
    }

    const page_ = (q: any) => q.order('last_message_at', { ascending: false, nullsFirst: false }).range(offset, offset + limit - 1)
    let { data: conversations, count, error } = await page_(query)
    // A database without the channel column yet (Instagram never connected): every chat is WhatsApp
    if (error && channel && /channel/.test(String(error.message || ''))) {
      if (channel === 'instagram') return NextResponse.json({ success: true, conversations: [], count: 0, unreadMessagesCount: 0, page, limit, hasMore: false })
      let retry = buildQuery(false)
      if (unreadOnly && !specificId) retry = retry.gt('unread_count', 0)
      if (search && !specificId) retry = retry.in('contact_id', searchContactIds)
      ;({ data: conversations, count, error } = await page_(retry))
    }

    if (error) throw error

    // Normalize contact (Supabase may return it as array)
    const formatted = (conversations || []).map((conv: any) => ({
      ...conv,
      contact: Array.isArray(conv.contact) ? conv.contact[0] : conv.contact,
    }))

    // Fetch the latest message of each conversation. One small query per conversation: a single
    // query over all of them returns every message and is cut off at the row limit on busy chats.
    const lastMessagesMap: Record<string, any> = {}
    await Promise.all(
      formatted.map(async (conv: any) => {
        const { data: latest } = await supabase
          .from('messages')
          .select('id, conversation_id, body, media_url, sender_type, created_at, read_at')
          .eq('conversation_id', conv.id)
          .order('created_at', { ascending: false })
          .limit(1)
        if (latest && latest.length > 0) lastMessagesMap[conv.id] = latest[0]
      })
    )

    const conversationsWithLastMsg = formatted.map((conv: any) => ({
      ...conv,
      last_message: lastMessagesMap[conv.id] || null,
    }))

    return NextResponse.json({
      success: true,
      conversations: conversationsWithLastMsg,
      count: count || 0,
      unreadMessagesCount,
      page,
      limit,
      hasMore: (count || 0) > offset + formatted.length,
    })
  } catch (error: any) {
    console.error('[API] List conversations error:', error)
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : 'Failed to list conversations',
      },
      { status: 500 }
    )
  }
}

// PATCH { conversationId, autoReply?: boolean, read?: true }: switch the AI chatbot on or off for
// this chat, or mark it read. Used by the mobile app; the same rules as opening the chat.
export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}))
    const conversationId = body?.conversationId
    if (!isUuid(conversationId)) return NextResponse.json({ error: 'Choose a chat.' }, { status: 400 })
    const changesAutoReply = typeof body?.autoReply === 'boolean'
    // Give the chat to a teammate (a user id) or to nobody (null): managers and admins (records.assign)
    const changesAssignee = body?.assignedTo === null || isUuid(body?.assignedTo)
    if (!changesAutoReply && body?.read !== true && !changesAssignee) return NextResponse.json({ error: 'Nothing to change.' }, { status: 400 })

    const supabase = getSupabaseClient()
    // Switching the chatbot changes the chat; marking it read only needs to see it
    const access = await verifyConversationAccess(request, supabase, conversationId, changesAssignee ? { permission: 'records.assign' } : changesAutoReply ? { permission: 'records.write' } : {})
    if (!access.authorized) return NextResponse.json({ error: access.error }, { status: access.status })

    const patch: Record<string, unknown> = {}
    if (changesAutoReply) patch.auto_reply_enabled = body.autoReply
    if (body?.read === true) patch.unread_count = 0
    let before: any = null
    let giveTo: any = null
    if (changesAssignee) {
      const { data: current } = await supabase.from('conversations').select('id, organization_id, assigned_to, contact_id, contact:contacts(first_name, last_name, phone_number)').eq('id', conversationId).maybeSingle()
      before = current
      if (body.assignedTo) {
        const { data: person } = await supabase.from('users').select('*').eq('id', body.assignedTo).eq('organization_id', current?.organization_id).maybeSingle()
        const role = String(person?.role || '').toLowerCase().replace(/[^a-z]/g, '')
        if (!person) return NextResponse.json({ error: 'That person is not in your team.' }, { status: 400 })
        if (role === 'viewer' || person.read_only === true) return NextResponse.json({ error: `${person.full_name || 'This person'} can only view, so they cannot reply to this chat.` }, { status: 400 })
        giveTo = person
      }
      patch.assigned_to = body.assignedTo || null
    }
    const { data, error } = await supabase.from('conversations').update(patch).eq('id', conversationId).select('id, auto_reply_enabled, unread_count, assigned_to').single()
    if (error) throw error
    // The chat's open ticket goes with it (unless a manager gave the ticket to someone in particular)
    if (changesAssignee && before?.organization_id && (before.assigned_to || null) !== (body.assignedTo || null)) {
      await ticketsFollowChat(supabase, before.organization_id, conversationId, before.assigned_to || null, body.assignedTo || null)
    }
    // withDeal: the customer's open deals go with the chat (Sales Pipeline)
    let dealsMoved = 0
    if (changesAssignee && body?.withDeal === true && body.assignedTo && before?.contact_id) {
      dealsMoved = await dealsFollowChat(supabase, before.organization_id, before.contact_id, body.assignedTo, access.user?.id || null, giveTo?.full_name || giveTo?.email).catch(() => 0)
    }
    // A pop-up on the phone of the person who got the chat (not when they gave it to themselves)
    if (changesAssignee && body.assignedTo && before?.assigned_to !== body.assignedTo && body.assignedTo !== access.user?.id) {
      const who = [before?.contact?.first_name, before?.contact?.last_name].filter(Boolean).join(' ').trim() || before?.contact?.phone_number || 'A customer'
      await sendPush(supabase, { organizationId: before.organization_id, userIds: [body.assignedTo] }, { kind: 'message', title: 'A chat was given to you', body: who, open: `chat:${conversationId}`, tag: `assign:${conversationId}` }).catch(() => null)
    }
    return NextResponse.json({ success: true, conversation: data, dealsMoved })
  } catch (error: any) {
    console.error('[API] Update conversation error:', error)
    return NextResponse.json({ error: error?.message || 'The chat could not be updated' }, { status: 500 })
  }
}

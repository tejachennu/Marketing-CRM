'use client'

import { OPEN_TICKET_EVENT } from '@/components/tickets/shared'
import { Welcome, WELCOME_EVENT } from '@/components/onboarding/welcome'
import { useRouter, usePathname } from 'next/navigation'
import { supabase, restoreSupabaseSession, ensureUserProfile } from '@/lib/supabase'
import { authSessionManager, startSessionWatcher } from '@/lib/auth-context'
import { can, canSeeAll, canSeeAllChats, canSeeAllLeads, canAccessPage, isSuperAdmin } from '@/lib/rbac'
import Link from 'next/link'
import { MessageCircle, Users, TrendingUp, Settings, LogOut, Megaphone, Phone, X, ChevronUp, Key, Sun, Moon, Shield, Sparkles, Ticket, Menu, User, Briefcase, ChevronLeft, ChevronRight, PanelLeftClose, PanelLeftOpen, Workflow, ShoppingBag, LayoutTemplate, CreditCard, AlertTriangle, UserCog, Blocks, ReceiptText, Star, IdCard, CalendarDays, KanbanSquare, List, AlarmClock, BarChart3, Package, Rocket, Lock, Camera, Wallet, LifeBuoy } from 'lucide-react'
import { FrontDeskIcon } from '@/components/salon/front-desk-icon'
import { useCallback, useEffect, useRef, useState, Suspense } from 'react'
import { AssistantDrawer } from '@/components/assistant-drawer'
import { DialogProvider } from '@/lib/dialog-context'
import { BADGES_EVENT, CONNECTOR_APPS, connectorAppAt, connectorTabFromSearch, HIDDEN_TABS_EVENT, onConnectorEvent, openConnectorTab, rememberedHiddenTabs, TAB_SHOWN_EVENT } from '@/lib/connector-nav'
import { CONSULAR_HIDDEN_PAGES, isConsularHelpdesk } from '@/lib/workspace-modules'
import { activeConnectors, FEATURE_NAMES, type PlanFeature, type PlanLimits } from '@/lib/plans'
import { isConnectorOn, type ConnectorKey } from '@/lib/connectors'
import { SUPERADMIN_TAB_EVENT, superAdminTab } from '@/lib/superadmin-nav'
import { businessCurrency, CURRENCY_EVENT, readCurrency, setScreenCurrency } from '@/lib/money'

/** The business's currency, remembered on this device so amounts show in it before the workspace loads */
const CURRENCY_CACHE_KEY = 'wama-currency'

/** Where the last menu is kept, so the side menu shows at once on the next visit instead of loading empty */
const MENU_CACHE_KEY = 'wama-menu'

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const router = useRouter()
  const pathname = usePathname()
  const [userEmail, setUserEmail] = useState<string>('')
  const [userFullName, setUserFullName] = useState<string>('')
  const [orgId, setOrgId] = useState<string | null>(null)
  const [orgName, setOrgName] = useState<string>('')
  const [orgSlug, setOrgSlug] = useState<string>('')
  // Is a WhatsApp number connected (Meta or Twilio)? null until known
  const [whatsappConnected, setWhatsappConnected] = useState<boolean | null>(null)
  // Which modules the workspace has; Flow Builder, Commerce, Team and Billing wait until this is known
  const [workspaceModules, setWorkspaceModules] = useState<{ loaded: boolean; consular: boolean }>({ loaded: false, consular: false })
  // The menu as it was last time (per signed-in person), shown at once while the real one loads
  const [cachedMenu, setCachedMenu] = useState<string[] | null>(null)
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(MENU_CACHE_KEY) || 'null')
      if (saved && saved.user === authSessionManager.getUser()?.id && Array.isArray(saved.hrefs)) setCachedMenu(saved.hrefs)
    } catch {}
  }, [])
  const [userRole, setUserRole] = useState<string>('')
  // Every amount on the screens is in the business's currency (lib/money.ts). Pages are drawn again when it changes.
  const [currencyCode, setCurrencyCode] = useState('INR')
  const applyCurrency = useCallback((code: unknown) => {
    const next = readCurrency(code)
    setScreenCurrency(next)
    try { localStorage.setItem(CURRENCY_CACHE_KEY, next) } catch {}
    setCurrencyCode(next)
  }, [])
  useEffect(() => {
    // The one this device saw last, until the workspace answers
    try { applyCurrency(localStorage.getItem(CURRENCY_CACHE_KEY)) } catch {}
    const changed = (event: Event) => applyCurrency((event as CustomEvent).detail)
    window.addEventListener(CURRENCY_EVENT, changed)
    return () => window.removeEventListener(CURRENCY_EVENT, changed)
  }, [applyCurrency])
  const [features, setFeatures] = useState({
    enable_ai: true,
    enable_email: true,
    enable_messages: true,
    enable_phone_calls: true,
    // Use-case connectors (lib/connectors.ts)
    enable_commerce: true,
    enable_pipeline: false,
    enabled_connectors: [] as string[],
  })
  const [credentialsStatus, setCredentialsStatus] = useState({
    twilio: false,
    sendgrid: false,
    openai: false,
  })
  const [showOnboarding, setShowOnboarding] = useState(false)
  const [isMinimized, setIsMinimized] = useState(false)
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false)
  const [isStandalone, setIsStandalone] = useState<boolean>(false)

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search)
      if (params.get('standalone') === 'true' || params.get('standalone') === '1' || params.get('popup') === 'true') {
        setIsStandalone(true)
      }
    }
    const saved = localStorage.getItem('sidebar_collapsed')
    if (saved !== null) {
      setIsSidebarCollapsed(saved === 'true')
    }
  }, [])

  const toggleSidebar = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev
      localStorage.setItem('sidebar_collapsed', String(next))
      return next
    })
  }

  const [showAssistant, setShowAssistant] = useState(false)
  const [activeTicketsCount, setActiveTicketsCount] = useState(0)
  const [unreadChatsCount, setUnreadChatsCount] = useState(0)
  const [unreadInstagramCount, setUnreadInstagramCount] = useState(0)
  const [activeLeadsCount, setActiveLeadsCount] = useState(0)
  const [userId, setUserId] = useState<string | null>(null)
  // Start restricted: nothing role-gated is shown until the profile has loaded
  const [userSeeAll, setUserSeeAll] = useState<boolean>(false)
  // Chats and leads apart (Team → Chats / Leads); empty = the older single switch
  const [userSeeAllChats, setUserSeeAllChats] = useState<boolean | null>(null)
  const [userSeeAllLeads, setUserSeeAllLeads] = useState<boolean | null>(null)
  const [userReadOnly, setUserReadOnly] = useState<boolean>(false)
  const [profileLoaded, setProfileLoaded] = useState<boolean>(false)
  const [ticketToast, setTicketToast] = useState<{ id: string; subject: string; contactName: string; conversationId: string; title?: string; href?: string; action?: string } | null>(null)
  // Chats given to me that I have already been told about (Team → assign / share in turn)
  const myChatsRef = useRef<Set<string> | null>(null)
  // Open tickets given to me (a pop-up when someone gives me one), and where I am (no pop-up on the Tickets page)
  const myTicketsRef = useRef<Set<string> | null>(null)
  const pathRef = useRef('')
  pathRef.current = pathname || ''
  const [hasUnreadAssistantNotif, setHasUnreadAssistantNotif] = useState(false)
  const [showSideDrawer, setShowSideDrawer] = useState(false)
  const [hasActiveChat, setHasActiveChat] = useState(false)
  const [isNavigating, setIsNavigating] = useState<string | null>(null)
  // Inside a connector (Front Desk, Sales Pipeline, E-commerce) on phones, its own tabs take over the bottom bar
  const connectorApp = connectorAppAt(pathname)
  const [connectorTab, setConnectorTab] = useState<string>('')
  const [connectorBadges, setConnectorBadges] = useState<Record<string, number>>({})
  // Tabs the connector does not use right now (Front Desk without appointments: no Calendar)
  const [hiddenConnectorTabs, setHiddenConnectorTabs] = useState<string[]>([])

  useEffect(() => {
    if (!connectorApp) return
    setConnectorTab(connectorTabFromSearch(connectorApp, window.location.search) || CONNECTOR_APPS[connectorApp].first)
    setConnectorBadges({})
    setHiddenConnectorTabs(rememberedHiddenTabs(connectorApp))
    const stopShown = onConnectorEvent(TAB_SHOWN_EVENT, connectorApp, (tab: string) => setConnectorTab(tab))
    const stopBadges = onConnectorEvent(BADGES_EVENT, connectorApp, (badges: Record<string, number>) => setConnectorBadges((current) => ({ ...current, ...badges })))
    const stopHidden = onConnectorEvent(HIDDEN_TABS_EVENT, connectorApp, (tabs: string[]) => setHiddenConnectorTabs(Array.isArray(tabs) ? tabs : []))
    return () => { stopShown(); stopBadges(); stopHidden() }
  }, [connectorApp])

  useEffect(() => {
    setIsNavigating(null)
  }, [pathname])

  const handleNavClick = (e: React.MouseEvent<HTMLAnchorElement>, targetHref: string) => {
    const currentPath = pathname.replace(/\/$/, '') || '/'
    const normalizedTarget = targetHref.replace(/\/$/, '') || '/'

    // If we're already on this page, prevent default navigation
    if (currentPath === normalizedTarget) {
      e.preventDefault()
      if (targetHref === '/dashboard') {
        window.dispatchEvent(new Event('reset-active-chat'))
      }
      return
    }

    // If a transition is already in progress for this destination, prevent duplicate trigger
    if (isNavigating === targetHref) {
      e.preventDefault()
      return
    }

    // Block consecutive clicks on different nav links during transition
    if (isNavigating !== null) {
      e.preventDefault()
      return
    }

    // Dispatch reset event when leaving/entering chat page to clean active conversation state
    if (targetHref === '/dashboard' || pathname === '/dashboard' || targetHref === '/dashboard/instagram' || pathname === '/dashboard/instagram') {
      window.dispatchEvent(new Event('reset-active-chat'))
    }

    setIsNavigating(targetHref)
  }

  // Listen for active chat selections to dynamically auto-hide the mobile bottom navigation bar
  useEffect(() => {
    const handleActiveChatChange = (e: Event) => {
      const customEvent = e as CustomEvent
      setHasActiveChat(!!customEvent.detail?.hasActiveConversation)
    }
    window.addEventListener('active-conversation-changed', handleActiveChatChange)
    return () => window.removeEventListener('active-conversation-changed', handleActiveChatChange)
  }, [])

  // Let keyboard users dismiss the mobile drawer
  useEffect(() => {
    if (!showSideDrawer) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowSideDrawer(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [showSideDrawer])

  // If path changes from dashboard, ensure chat view selection is reset
  useEffect(() => {
    if (pathname !== '/dashboard') {
      setHasActiveChat(false)
    }
  }, [pathname])

  // Prevent mobile back button from navigating away from dashboard (which causes logout)
  useEffect(() => {
    // Push a sentinel history entry so back button stays within the app
    window.history.pushState({ dashboard: true }, '', window.location.href)

    const handlePopState = (e: PopStateEvent) => {
      if (window.location.pathname.startsWith('/dashboard')) {
        // Re-push sentinel to keep user on dashboard
        window.history.pushState({ dashboard: true }, '', window.location.href)
      }
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const addAssistantNotification = (msg: string) => {
    const newNotif = {
      id: Date.now().toString() + Math.random().toString(36).substr(2, 5),
      msg,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    }
    let current = []
    try {
      current = JSON.parse(localStorage.getItem('assistant_notifs') || '[]')
    } catch (e) {
      current = []
    }
    const updated = [newNotif, ...current].slice(0, 30)
    localStorage.setItem('assistant_notifs', JSON.stringify(updated))
    localStorage.setItem('assistant_has_unread', 'true')
    window.dispatchEvent(new Event('assistant-unread-changed'))
  }

  useEffect(() => {
    const checkUnread = () => {
      setHasUnreadAssistantNotif(localStorage.getItem('assistant_has_unread') === 'true')
    }
    checkUnread()
    window.addEventListener('assistant-unread-changed', checkUnread)
    return () => window.removeEventListener('assistant-unread-changed', checkUnread)
  }, [])

  const [theme, setTheme] = useState<'light' | 'dark'>('light')

  useEffect(() => {
    const storedTheme = localStorage.getItem('theme') as 'light' | 'dark' | null
    if (storedTheme) {
      setTheme(storedTheme)
      if (storedTheme === 'dark') {
        document.documentElement.classList.add('dark')
      } else {
        document.documentElement.classList.remove('dark')
      }
    } else {
      document.documentElement.classList.remove('dark')
    }
  }, [])

  const toggleTheme = () => {
    const nextTheme = theme === 'light' ? 'dark' : 'light'
    setTheme(nextTheme)
    localStorage.setItem('theme', nextTheme)
    if (nextTheme === 'dark') {
      document.documentElement.classList.add('dark')
    } else {
      document.documentElement.classList.remove('dark')
    }
    window.dispatchEvent(new Event('theme-changed'))
  }

  // Global fetch interceptor to:
  // 1. Inject Authorization header with access token into outgoing requests
  // 2. Catch 401 Unauthorized errors and force logout
  useEffect(() => {
    let isRedirecting = false
    const originalFetch = window.fetch

    // The session token must only ever be sent to our own API, never to a third-party host
    const isSameOrigin = (target: RequestInfo | URL) => {
      try {
        const raw = typeof target === 'string' ? target : target instanceof URL ? target.href : target.url
        return new URL(raw, window.location.origin).origin === window.location.origin
      } catch {
        return false
      }
    }

    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      let finalInput = input
      let finalInit = init || {}

      const session = authSessionManager.getSession()
      if (session?.access_token && isSameOrigin(input)) {
        if (typeof input === 'string' || input instanceof URL) {
          finalInit.headers = finalInit.headers || {}
          if (finalInit.headers instanceof Headers) {
            if (!finalInit.headers.has('Authorization')) {
              finalInit.headers.set('Authorization', `Bearer ${session.access_token}`)
            }
          } else if (Array.isArray(finalInit.headers)) {
            const hasAuth = finalInit.headers.some(h => h[0].toLowerCase() === 'authorization')
            if (!hasAuth) {
              finalInit.headers.push(['Authorization', `Bearer ${session.access_token}`])
            }
          } else {
            const headersObj = finalInit.headers as Record<string, string>
            const hasAuth = Object.keys(headersObj).some(k => k.toLowerCase() === 'authorization')
            if (!hasAuth) {
              headersObj['Authorization'] = `Bearer ${session.access_token}`
            }
          }
        } else if (input instanceof Request) {
          if (!input.headers.has('Authorization')) {
            const newHeaders = new Headers(input.headers)
            newHeaders.set('Authorization', `Bearer ${session.access_token}`)
            finalInput = new Request(input, { headers: newHeaders })
          }
        }
      }

      try {
        const response = await originalFetch(finalInput, finalInit)
        
        if (response.status === 401 && !isRedirecting && !window.location.pathname.includes('/login')) {
          const clone = response.clone()
          try {
            const data = await clone.json()
            if (data?.error?.includes('No active session found') || data?.error?.includes('expired') || data?.error?.includes('JWT')) {
              isRedirecting = true
              authSessionManager.clearSession()
              window.location.href = '/login'
            }
          } catch (e) {
            // Ignore JSON parse errors
          }
        }
        
        return response
      } catch (error) {
        throw error
      }
    }
    
    return () => {
      window.fetch = originalFetch
    }
  }, [])

  useEffect(() => {
    let cleanupWatcher: (() => void) | null = null

    const getUserEmail = async () => {
      const restored = await restoreSupabaseSession()

      // If session restore failed completely, redirect to login
      if (!restored && !authSessionManager.isLoggedIn()) {
        authSessionManager.clearSession()
        window.location.href = '/login'
        return
      }

      let email = ''
      let id = ''

      const {
        data: { session },
      } = await supabase.auth.getSession()
      if (session?.user) {
        email = session.user.email || ''
        id = session.user.id
      } else {
        const storedUser = authSessionManager.getUser()
        if (storedUser) {
          email = storedUser.email || ''
          id = storedUser.id
        }
      }

      setUserEmail(email)

      try {
        if (id) {
          const { data: existing } = await supabase
            .from('users')
            .select('*')
            .eq('id', id)
            .maybeSingle()
          // An account without a profile row yet gets one from the server, the same way the pages do
          const profile = existing || (await ensureUserProfile(id, email))
          if (profile) {
            setUserRole(profile.role || '')
            setOrgId(profile.organization_id || '')
            setUserId(id)
            setUserSeeAll(profile.see_all === true)
            setUserSeeAllChats(typeof (profile as any).see_all_chats === 'boolean' ? (profile as any).see_all_chats : null)
            setUserSeeAllLeads(typeof (profile as any).see_all_leads === 'boolean' ? (profile as any).see_all_leads : null)
            setUserReadOnly(profile.read_only === true)
            setUserFullName(profile.full_name || '')
          }
        }
      } catch (err) {
        console.error('Failed to load the signed-in user profile:', err)
      } finally {
        // Always leave the loading state; without a role the menu simply stays at its most restricted
        setProfileLoaded(true)
      }

      // Start session health watcher (auto-logout on expiry)
      cleanupWatcher = startSessionWatcher()
    }

    getUserEmail()

    return () => {
      if (cleanupWatcher) cleanupWatcher()
    }
  }, [])

  useEffect(() => {
    if (isSuperAdmin({ role: userRole }) && pathname === '/dashboard') {
      router.push('/dashboard/superadmin')
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userRole, pathname])

  useEffect(() => {
    if (!orgId) return

    const fetchOrgFeatures = async () => {
      try {
        // The API answers "is it configured?" without sending the credentials themselves
        const token = authSessionManager.getSession()?.access_token
        const res = await fetch(`/api/organization?organizationId=${orgId}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        })
        const org = res.ok ? (await res.json()).organization : null
        setWorkspaceModules({ loaded: true, consular: isConsularHelpdesk(org) })
        if (org) {
          applyCurrency(businessCurrency(org))
          setOrgName(org.name || '')
          setOrgSlug(org.slug || '')
          setFeatures({
            enable_ai: org.enable_ai !== false,
            enable_email: org.enable_email !== false,
            enable_messages: org.enable_messages !== false,
            enable_phone_calls: org.enable_phone_calls !== false,
            enable_commerce: org.enable_commerce !== false,
            // The Sales Pipeline add-on: only when switched on (lib/connectors.ts)
            enable_pipeline: isConnectorOn(org, 'pipeline'),
            enabled_connectors: Array.isArray(org.enabled_connectors) ? org.enabled_connectors : [],
          })

          setWhatsappConnected(org.credentials?.messaging === true)
          const twilioConfigured = org.credentials?.messaging === true
          const sendgridConfigured = org.credentials?.email === true
          const openaiConfigured = org.credentials?.ai === true

          setCredentialsStatus({
            twilio: twilioConfigured,
            sendgrid: sendgridConfigured,
            openai: openaiConfigured,
          })

          const isDismissed = localStorage.getItem('onboarding_dismissed') === 'true'
          const needsCredentials = !twilioConfigured || !sendgridConfigured || !openaiConfigured

          setShowOnboarding(needsCredentials && !isDismissed)
        }
      } catch (err) {
        console.error('Failed to load organization features:', err)
        setWorkspaceModules((current) => ({ ...current, loaded: true }))
      }
    }

    fetchOrgFeatures()

    window.addEventListener('organization-features-changed', fetchOrgFeatures)
    return () => {
      window.removeEventListener('organization-features-changed', fetchOrgFeatures)
    }
  }, [orgId])

  // Follow-up reminders (Sales Pipeline): when one of my deals' follow-up time comes, or one of my tasks', a pop-up
  // says so, once. Only while the Sales Pipeline add-on is on.
  const pipelineOn = features.enable_pipeline
  useEffect(() => {
    if (!orgId || !userId || !pipelineOn) return
    let stopped = false
    const told = (() => { try { return new Set<string>(JSON.parse(sessionStorage.getItem('wama-followups-told') || '[]')) } catch { return new Set<string>() } })()
    const remember = (key: string) => {
      told.add(key)
      try { sessionStorage.setItem('wama-followups-told', JSON.stringify([...told].slice(-200))) } catch {}
    }
    const checkTasks = async () => {
      const res = await fetch(`/api/pipeline/tasks?organizationId=${orgId}&due=1`)
      if (!res.ok || stopped) return
      const task = ((await res.json()).tasks || []).find((t: any) => !told.has(`task:${t.id}:${t.due_at}`))
      if (!task || stopped) return
      remember(`task:${task.id}:${task.due_at}`)
      const who = [task.deal?.contact?.name, task.deal?.title].filter(Boolean).join(' · ')
      setTicketToast({ id: task.id, title: '⏰ Task due now', subject: task.title || 'A task', contactName: who || 'Open the deal to see it', conversationId: '', href: `/dashboard/leads?deal=${task.lead_id}`, action: 'Open deal' })
    }
    const check = async () => {
      try {
        const now = Date.now()
        const { data } = await supabase.from('leads').select('id, title, next_follow_up_at, contact_id')
          .eq('organization_id', orgId).eq('assigned_to', userId).eq('status', 'active')
          .gte('next_follow_up_at', new Date(now - 15 * 60_000).toISOString()).lte('next_follow_up_at', new Date(now + 60_000).toISOString())
          .order('next_follow_up_at').limit(5)
        if (stopped) return
        const due = (data || []).find((d: any) => !told.has(`${d.id}:${d.next_follow_up_at}`))
        if (!due) { await checkTasks(); return }
        remember(`${due.id}:${due.next_follow_up_at}`)
        const { data: contact } = due.contact_id ? await supabase.from('contacts').select('first_name, last_name, phone_number').eq('id', due.contact_id).maybeSingle() : { data: null as any }
        const who = contact ? `${contact.first_name || ''} ${contact.last_name || ''}`.trim() || contact.phone_number || '' : ''
        setTicketToast({ id: due.id, title: '⏰ Time to follow up', subject: due.title || 'A deal', contactName: who ? `With ${who}` : 'Open the deal to see who', conversationId: '', href: `/dashboard/leads?deal=${due.id}`, action: 'Open deal' })
      } catch {}
    }
    check()
    const timer = window.setInterval(check, 60_000)
    return () => { stopped = true; window.clearInterval(timer) }
  }, [orgId, userId, pipelineOn])

  useEffect(() => {
    if (ticketToast) {
      const timer = setTimeout(() => {
        setTicketToast(null)
      }, ticketToast.href ? 20000 : 7000)
      return () => clearTimeout(timer)
    }
  }, [ticketToast])

  useEffect(() => {
    if (!orgId) return

    const subject = { role: userRole, see_all: userSeeAll, see_all_chats: userSeeAllChats, see_all_leads: userSeeAllLeads }
    const seeAll = canSeeAllChats(subject)
    const seeAllLeads = canSeeAllLeads(subject)

    const fetchActiveTicketsCount = async () => {
      try {
        let query = supabase
          .from('tickets')
          .select('*', { count: 'exact', head: true })
          .eq('organization_id', orgId)
          .eq('status', 'open')

        if (!seeAll && userId) {
          query = query.eq('assigned_to', userId)
        }

        const { count, error } = await query
        if (error) throw error
        setActiveTicketsCount(count || 0)
      } catch (err) {
        console.error('Error fetching active tickets count:', err)
      }
    }

    // The tickets already mine, so only newly given ones pop up
    if (userId) {
      supabase.from('tickets').select('id').eq('organization_id', orgId).eq('assigned_to', userId).eq('status', 'open').limit(2000)
        .then(({ data }) => { myTicketsRef.current = new Set((data || []).map((row: any) => String(row.id))) }, () => { myTicketsRef.current = new Set() })
    }
    // The chats already mine, so only newly given ones pop up
    if (userId) {
      supabase.from('conversations').select('id').eq('organization_id', orgId).eq('assigned_to', userId).limit(2000)
        .then(({ data }) => { myChatsRef.current = new Set((data || []).map((row: any) => String(row.id))) }, () => { myChatsRef.current = new Set() })
    }

    const fetchUnreadChatsCount = async () => {
      try {
        // WhatsApp (Conversations) and Instagram keep their own counts; without the channel column every chat is WhatsApp
        const build = (fields: string) => supabase
          .from('conversations')
          .select(fields)
          .eq('organization_id', orgId)
          .gt('unread_count', 0)
        let query = build('unread_count, channel')
        let scopeFilter: string | null = null

        if (!seeAll && userId) {
          // Fetch active leads assigned to the user (map by contact_id!)
          const { data: activeLeads } = await supabase
            .from('leads')
            .select('contact_id')
            .eq('assigned_to', userId)
            .eq('status', 'active')
          const contactIds = (activeLeads || []).map(l => l.contact_id).filter(Boolean)

          // Fetch open tickets assigned to the user
          const { data: openTickets } = await supabase
            .from('tickets')
            .select('conversation_id')
            .eq('assigned_to', userId)
            .eq('status', 'open')
          const ticketConvIds = (openTickets || []).map(t => t.conversation_id).filter(Boolean)

          let orConditions = `assigned_to.eq.${userId}`
          if (contactIds.length > 0) {
            orConditions += `,contact_id.in.(${contactIds.map(id => `"${id}"`).join(',')})`
          }
          if (ticketConvIds.length > 0) {
            orConditions += `,id.in.(${ticketConvIds.map(id => `"${id}"`).join(',')})`
          }
          scopeFilter = orConditions
          query = query.or(orConditions)
        }

        let { data, error } = await query as { data: any[] | null; error: any }
        if (error && /channel/.test(String(error.message || ''))) {
          let plain = build('unread_count')
          if (scopeFilter) plain = plain.or(scopeFilter)
          ;({ data, error } = await plain as { data: any[] | null; error: any })
        }
        if (error) throw error
        const sum = (rows: any[]) => rows.reduce((total, c) => total + (c.unread_count || 0), 0)
        setUnreadChatsCount(sum((data || []).filter((c) => c.channel !== 'instagram')))
        setUnreadInstagramCount(sum((data || []).filter((c) => c.channel === 'instagram')))
      } catch (err) {
        console.error('Error fetching unread chats count:', err)
      }
    }

    const fetchActiveLeadsCount = async () => {
      try {
        let query = supabase
          .from('leads')
          .select('*', { count: 'exact', head: true })
          .eq('organization_id', orgId)
          .eq('status', 'active')

        if (!seeAllLeads && userId) {
          query = query.eq('assigned_to', userId)
        }

        const { count, error } = await query
        if (error) throw error
        setActiveLeadsCount(count || 0)
      } catch (err) {
        console.error('Error fetching active leads count:', err)
      }
    }

    fetchActiveTicketsCount()
    fetchUnreadChatsCount()
    fetchActiveLeadsCount()

    // Tickets Realtime Channel
    const channel = supabase
      .channel('layout-tickets-realtime')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'tickets',
          filter: `organization_id=eq.${orgId}`
        },
        async (payload) => {
          fetchActiveTicketsCount()
          const row = (payload.new || {}) as { id?: string; assigned_to?: string | null; status?: string; contact_id?: string | null; subject?: string }
          const mineNow = myTicketsRef.current
          const onTicketsPage = pathRef.current.startsWith('/dashboard/tickets')

          // A ticket someone gave me (not on the Tickets page, where it shows anyway)
          if (payload.eventType === 'UPDATE' && mineNow && userId && row.id) {
            const id = String(row.id)
            if (row.assigned_to === userId && row.status === 'open' && !mineNow.has(id)) {
              mineNow.add(id)
              if (!onTicketsPage) {
                try {
                  const { data: contact } = await supabase.from('contacts').select('first_name, last_name, phone_number, whatsapp_number').eq('id', row.contact_id).maybeSingle()
                  const contactName = contact ? `${contact.first_name || ''} ${contact.last_name || ''}`.trim() || contact.whatsapp_number || contact.phone_number || 'A customer' : 'A customer'
                  setTicketToast({ id, title: '🎫 A ticket was given to you', subject: row.subject || 'A customer needs you', contactName: `From ${contactName}`, conversationId: '', href: `/dashboard/tickets?ticket=${id}`, action: 'Open ticket' })
                } catch {}
              }
            } else if (row.assigned_to !== userId || row.status !== 'open') {
              mineNow.delete(id)
            }
          }

          // Only alert for new tickets if they are assigned to this user, or if we have see_all permission
          if (payload.eventType === 'INSERT') {
            const isAssignedToMe = payload.new.assigned_to === userId
            if (isAssignedToMe && row.id) mineNow?.add(String(row.id))
            if (!seeAll && !isAssignedToMe) {
              return
            }

            try {
              const { data: contact } = await supabase
                .from('contacts')
                .select('first_name, last_name, phone_number, whatsapp_number')
                .eq('id', payload.new.contact_id)
                .maybeSingle()

              const contactName = contact
                ? `${contact.first_name || ''} ${contact.last_name || ''}`.trim() || contact.whatsapp_number || contact.phone_number || 'Unknown'
                : 'Unknown'

              setTicketToast({
                id: payload.new.id,
                title: '🎫 New ticket',
                subject: payload.new.subject,
                contactName: `From ${contactName}`,
                conversationId: payload.new.conversation_id,
                href: `/dashboard/tickets?ticket=${payload.new.id}`,
                action: 'Open ticket',
              })

              addAssistantNotification(`🎫 New ticket: "${payload.new.subject}" from ${contactName}`)
            } catch (err) {
              console.error('Error handling new ticket notification:', err)
            }
          }
        }
      )
      .subscribe()

    // Conversations Realtime Channel
    const convChannel = supabase
      .channel('layout-conversations-realtime')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'conversations',
          filter: `organization_id=eq.${orgId}`
        },
        async (payload) => {
          fetchUnreadChatsCount()

          // A chat given to me (by a manager, or shared in turn): a pop-up once
          const mine = myChatsRef.current
          const row = (payload.new || {}) as { id?: string; assigned_to?: string | null; contact_id?: string | null }
          if (mine && userId && row.id) {
            const id = String(row.id)
            if (row.assigned_to === userId && !mine.has(id)) {
              mine.add(id)
              try {
                const { data: contact } = await supabase.from('contacts').select('first_name, last_name, phone_number, whatsapp_number').eq('id', row.contact_id).maybeSingle()
                const contactName = contact ? `${contact.first_name || ''} ${contact.last_name || ''}`.trim() || contact.whatsapp_number || contact.phone_number || 'A customer' : 'A customer'
                setTicketToast({ id, title: '💬 A chat was given to you', subject: 'Open it to reply to the customer', contactName, conversationId: id })
              } catch {}
            } else if (row.assigned_to !== userId) {
              mine.delete(id)
            }
          }

          // Chat auto-reply notification check
          if (payload.eventType === 'UPDATE') {
            const isAssignedToMe = payload.new.assigned_to === userId
            if (!seeAll && !isAssignedToMe) return

            const oldVal = payload.old?.auto_reply_enabled
            const newVal = payload.new?.auto_reply_enabled
            
            if (newVal === false && oldVal !== false) {
              try {
                const { data: contact } = await supabase
                  .from('contacts')
                  .select('first_name, last_name, phone_number, whatsapp_number')
                  .eq('id', payload.new.contact_id)
                  .maybeSingle()
                  
                const contactName = contact
                  ? `${contact.first_name || ''} ${contact.last_name || ''}`.trim() || contact.whatsapp_number || contact.phone_number || 'Unknown'
                  : 'Unknown'
                  
                addAssistantNotification(`🤖 Auto-reply chatbot turned OFF for conversation with ${contactName}`)
              } catch (err) {
                console.error('Error handling chatbot disabled notification:', err)
              }
            }
          }
        }
      )
      .subscribe()

    // Leads Realtime Channel
    const leadsChannel = supabase
      .channel('layout-leads-realtime')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'leads',
          filter: `organization_id=eq.${orgId}`
        },
        async () => {
          fetchActiveLeadsCount()
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
      supabase.removeChannel(convChannel)
      supabase.removeChannel(leadsChannel)
    }
  }, [orgId, userId, userRole, userSeeAll, userSeeAllChats, userSeeAllLeads])

  async function handleLogout() {
    try {
      await fetch('/api/auth/logout', { method: 'POST' })
      await supabase.auth.signOut().catch(() => {})
    } catch (e) {
      // Best-effort cleanup
    }
    try { localStorage.removeItem(MENU_CACHE_KEY) } catch {}
    authSessionManager.clearSession()
    window.location.href = '/login'
  }

  // The plan: drives the Billing menu item, reminders and the paywall when a trial ends
  const [billing, setBilling] = useState<{ exempt: boolean; hasAccess: boolean; status: string; trialDaysLeft: number | null; aiPercentLeft: number | null; aiPaused: boolean; onTrial?: boolean; plan?: { id: string; name: string; price: number }; limits?: PlanLimits; allows?: Record<PlanFeature, boolean> } | null>(null)
  useEffect(() => {
    if (!orgId || isSuperAdmin({ role: userRole })) return
    let cancelled = false
    const load = () => fetch(`/api/billing?organizationId=${orgId}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (!cancelled && data) setBilling(data) })
      .catch(() => {})
    load()
    window.addEventListener('billing:changed', load)
    return () => { cancelled = true; window.removeEventListener('billing:changed', load) }
  }, [orgId, userRole])

  const currentUser = { id: userId, role: userRole, see_all: userSeeAll, read_only: userReadOnly }
  const seeAll = canSeeAll(currentUser)
  const isPlatformAdmin = isSuperAdmin(currentUser)
  // Which Super Admin section is open (the page says so through SUPERADMIN_TAB_EVENT, and the address keeps it)
  const [openAdminTab, setOpenAdminTab] = useState('overview')
  useEffect(() => {
    const read = () => setOpenAdminTab(superAdminTab(window.location.search))
    read()
    window.addEventListener(SUPERADMIN_TAB_EVENT, read)
    window.addEventListener('popstate', read)
    return () => { window.removeEventListener(SUPERADMIN_TAB_EVENT, read); window.removeEventListener('popstate', read) }
  }, [pathname])
  const itemActive = (href: string) => {
    if (href.includes('?tab=')) return pathname === '/dashboard/superadmin' && href.endsWith(`?tab=${openAdminTab}`)
    return pathname === href || (href !== '/dashboard' && pathname.startsWith(href))
  }
  const canManageBilling = can(currentUser, 'billing.manage')

  // Badges are small pills: cap the label so a busy inbox cannot overflow them
  const formatCount = (count: number) => (count > 99 ? '99+' : String(count))

  const navItems = [
    { href: '/dashboard', label: 'Conversations', icon: MessageCircle },
    { href: '/dashboard/front-desk', label: 'Front Desk', icon: FrontDeskIcon },
    { href: '/dashboard/commerce', label: 'Commerce', icon: ShoppingBag },
    { href: '/dashboard/instagram', label: 'Instagram', icon: Camera },
    { href: '/dashboard/tickets', label: 'Tickets', icon: Ticket },
    { href: '/dashboard/flows', label: 'Flow Builder', icon: Workflow },
    { href: '/dashboard/campaigns', label: 'Campaigns', icon: Megaphone },
    { href: '/dashboard/templates', label: 'Templates', icon: LayoutTemplate },
    { href: '/dashboard/leads', label: 'Sales Pipeline', icon: TrendingUp },
    { href: '/dashboard/contacts', label: 'Contacts', icon: Users },
    { href: '/dashboard/expenses', label: 'Expenses', icon: Wallet },
    { href: '/dashboard/connectors', label: 'Connectors', icon: Blocks },
    { href: '/dashboard/team', label: 'Team', icon: UserCog },
    { href: '/dashboard/settings', label: 'Settings', icon: Settings },
    { href: '/dashboard/billing', label: 'Billing', icon: CreditCard },
    { href: '/dashboard/playground', label: 'AI Playground', icon: Sparkles },
    { href: '/dashboard/superadmin', label: 'Super Admin', icon: Shield },
  ]
  // WAMA's own staff: the Super Admin sections are the menu (the page keeps its section in ?tab=)
  const superAdminItems = [
    { href: '/dashboard/superadmin?tab=overview', label: 'Overview', icon: BarChart3 },
    { href: '/dashboard/superadmin?tab=workspaces', label: 'Workspaces', icon: Briefcase },
    { href: '/dashboard/superadmin?tab=people', label: 'People', icon: Users },
    { href: '/dashboard/superadmin?tab=setup', label: 'Setup', icon: Settings },
    { href: '/dashboard/superadmin?tab=email', label: 'Platform email', icon: Key },
    { href: '/dashboard/superadmin/advanced', label: 'Workspace keys and AI', icon: Shield },
  ]

  // Flow Builder, Commerce, Team and Billing: every client workspace has them, except Consular
  // Helpdesk, which keeps its original setup (lib/workspace-modules.ts)
  const isModulePage = (path: string) => CONSULAR_HIDDEN_PAGES.some((base) => path === base || path.startsWith(`${base}/`))

  // Pages that a connector switches on and off (Connectors page)
  const isConnectorPage = (path: string) => ['/dashboard/leads', '/dashboard/commerce', '/dashboard/front-desk', '/dashboard/salon'].some((base) => path === base || path.startsWith(`${base}/`))

  // Whether the organization has the feature behind a page switched on (independent of role)
  const isFeatureEnabled = (path: string) => {
    if (isModulePage(path) && (!workspaceModules.loaded || workspaceModules.consular)) return false
    if (path === '/dashboard' || path.startsWith('/dashboard/tickets')) return features.enable_messages
    // Use-case connectors appear once switched on in Connectors
    if (path.startsWith('/dashboard/front-desk') || path.startsWith('/dashboard/salon')) return features.enabled_connectors.includes('salon')
    if (path.startsWith('/dashboard/commerce')) return features.enable_commerce
    if (path.startsWith('/dashboard/leads')) return features.enable_pipeline
    if (path.startsWith('/dashboard/flows')) return features.enable_messages
    if (path.startsWith('/dashboard/campaigns') || path.startsWith('/dashboard/contacts')) {
      return features.enable_messages || features.enable_email
    }
    if (path.startsWith('/dashboard/templates')) return features.enable_messages
    if (path.startsWith('/dashboard/ivr')) return false
    return true
  }

  // Every plan runs on the business's own WhatsApp number: until it is connected, the pages that need it show
  // "Connect your WhatsApp"
  const needsWhatsapp = Boolean(billing && !billing.exempt && whatsappConnected === false && !isPlatformAdmin)
  const whatsappPage = (path: string) => path === '/dashboard' || ['/dashboard/campaigns', '/dashboard/templates', '/dashboard/flows', '/dashboard/tickets'].some((base) => path === base || path.startsWith(`${base}/`))

  // A page the plan leaves out (Super Admin can switch features off for one workspace)
  const planHas = (feature: PlanFeature) => !billing || billing.exempt || isPlatformAdmin || !billing.allows || billing.allows[feature] !== false
  const aiOnPlan = planHas('ai_replies')

  // What the plan leaves out (lib/plans.ts). The page stays in the menu with a lock, and opens an
  // "Upgrade" card, so people see what a bigger plan gives them.
  const planOff = (path: string): string | null => {
    if (!billing || billing.exempt || isPlatformAdmin || !billing.allows || !billing.limits) return null
    const featureAt: [string, PlanFeature][] = [['/dashboard/tickets', 'tickets'], ['/dashboard/campaigns', 'campaigns'], ['/dashboard/templates', 'templates'], ['/dashboard/flows', 'flows'], ['/dashboard/playground', 'ai_replies'], ['/dashboard/instagram', 'instagram']]
    if (path === '/dashboard' && !billing.allows.inbox) return FEATURE_NAMES.inbox
    for (const [base, feature] of featureAt) {
      if ((path === base || path.startsWith(`${base}/`)) && !billing.allows[feature]) return FEATURE_NAMES[feature]
    }
    const connectorAt: [string, ConnectorKey, string][] = [['/dashboard/front-desk', 'salon', 'Front Desk'], ['/dashboard/salon', 'salon', 'Front Desk'], ['/dashboard/commerce', 'ecommerce', 'E-commerce'], ['/dashboard/leads', 'pipeline', 'Sales Pipeline']]
    const on = ([['salon', features.enabled_connectors.includes('salon')], ['ecommerce', features.enable_commerce], ['pipeline', features.enable_pipeline]] as [ConnectorKey, boolean][]).filter(([, enabled]) => enabled).map(([key]) => key)
    const active = activeConnectors(billing.limits, on)
    for (const [base, key, name] of connectorAt) {
      if ((path === base || path.startsWith(`${base}/`)) && on.includes(key) && !active.includes(key)) return name
    }
    return null
  }

  // One business app at a time (lib/plans.ts), plus the Sales Pipeline add-on when it is switched on: the menu lists
  // only those; the others are switched on in Connectors
  const connectorMenu: [string, ConnectorKey][] = [['/dashboard/front-desk', 'salon'], ['/dashboard/salon', 'salon'], ['/dashboard/commerce', 'ecommerce'], ['/dashboard/leads', 'pipeline']]
  const connectorsOn = ([['salon', features.enabled_connectors.includes('salon')], ['ecommerce', features.enable_commerce], ['pipeline', features.enable_pipeline]] as [ConnectorKey, boolean][]).filter(([, enabled]) => enabled).map(([key]) => key)
  const connectorsInUse: ConnectorKey[] = billing?.limits
    ? activeConnectors(billing.limits, connectorsOn)
    : [...(['salon', 'ecommerce'] as ConnectorKey[]).filter((key) => connectorsOn.includes(key)).slice(0, 1), ...(connectorsOn.includes('pipeline') ? ['pipeline' as ConnectorKey] : [])]
  const connectorHidden = (href: string) => {
    if (isPlatformAdmin || workspaceModules.consular) return false
    const match = connectorMenu.find(([base]) => href === base || href.startsWith(`${base}/`))
    return Boolean(match && !connectorsInUse.includes(match[1]))
  }

  // The menu is ready once the person and their workspace's settings are known; until then the last menu is shown
  const menuReady = profileLoaded && (workspaceModules.loaded || !orgId || isPlatformAdmin)
  // Role rules live in lib/rbac.ts (canAccessPage); the same rules drive the menu and the page guard
  const filteredNavItems = menuReady && isPlatformAdmin
    ? superAdminItems
    : menuReady
    ? navItems.filter(
        (item) =>
          canAccessPage(currentUser, item.href) &&
          // Billing is for workspace admins, and only where there is a plan to manage
          (item.href !== '/dashboard/billing' || (canManageBilling && !isPlatformAdmin && billing !== null && !billing.exempt)) &&
          (isPlatformAdmin || isFeatureEnabled(item.href)) &&
          !connectorHidden(item.href)
      )
    : [...navItems, ...superAdminItems].filter((item) => cachedMenu?.includes(item.href))
  const menuKey = filteredNavItems.map((item) => item.href).join('|')
  useEffect(() => {
    if (!menuReady || !userId) return
    try { localStorage.setItem(MENU_CACHE_KEY, JSON.stringify({ user: userId, hrefs: menuKey.split('|') })) } catch {}
  }, [menuReady, userId, menuKey])
  const menuLoading = !menuReady && !cachedMenu?.length
  const isNavVisible = (href: string) => filteredNavItems.some((item) => item.href === href)

  // Links the mobile bottom bar already shows; the drawer lists everything else (all of it inside a connector)
  const mobileBarLinks = connectorApp ? [] : ['/dashboard', '/dashboard/tickets', '/dashboard/leads']

  // Inside a connector, its own tabs in the bottom bar (phones); the rest of the app is under More
  const canManageConnector = can(currentUser, 'automation.manage')
  const connectorBarItems: { tab: string; label: string; short?: string; icon: typeof Menu; badge: number }[] = (
    connectorApp === 'front-desk' ? [
      { tab: 'counter', label: 'Front Desk', short: 'Desk', icon: FrontDeskIcon, badge: connectorBadges.counter || 0 },
      { tab: 'appointments', label: 'Calendar', icon: CalendarDays, badge: 0 },
      { tab: 'members', label: 'Members', icon: IdCard, badge: 0 },
      { tab: 'invoices', label: 'Bills', icon: ReceiptText, badge: 0 },
    ] : connectorApp === 'pipeline' ? [
      { tab: 'board', label: 'Board', icon: KanbanSquare, badge: 0 },
      { tab: 'list', label: 'List', icon: List, badge: 0 },
      { tab: 'follow-ups', label: 'Follow-ups', short: 'Due', icon: AlarmClock, badge: connectorBadges['follow-ups'] || 0 },
      { tab: 'reports', label: 'Reports', icon: BarChart3, badge: 0 },
    ] : connectorApp === 'commerce' ? [
      { tab: 'orders', label: 'Orders', icon: Package, badge: connectorBadges.orders || 0 },
      { tab: 'products', label: 'Products', icon: ShoppingBag, badge: 0 },
      ...(canManageConnector ? [
        { tab: 'flow', label: 'Go live', icon: Rocket, badge: 0 },
        { tab: 'settings', label: 'Store', icon: Settings, badge: 0 },
      ] : [{ tab: 'reports', label: 'Reports', icon: BarChart3, badge: 0 }]),
    ] : []
  ).filter((item) => !hiddenConnectorTabs.includes(item.tab))
  const mobileDrawerItems = [
    ...filteredNavItems.filter((item) => !mobileBarLinks.includes(item.href)),
    { href: '/dashboard/profile', label: 'My Profile', icon: User },
  ]

  // Once a trial or plan has ended, only Billing and the profile stay open
  const billingLocked = Boolean(billing && !billing.exempt && !billing.hasAccess && !isPlatformAdmin)
    && !pathname.startsWith('/dashboard/billing') && !pathname.startsWith('/dashboard/profile')
  const pageAccess: 'loading' | 'allowed' | 'role' | 'feature' | 'billing' | 'plan' | 'whatsapp' = !profileLoaded || (isModulePage(pathname) && !workspaceModules.loaded && !isPlatformAdmin)
    ? 'loading'
    : !canAccessPage(currentUser, pathname)
      ? 'role'
      : !isPlatformAdmin && !isFeatureEnabled(pathname)
        ? 'feature'
        : billingLocked
          ? 'billing'
          : planOff(pathname)
            ? 'plan'
            : needsWhatsapp && whatsappPage(pathname)
              ? 'whatsapp'
              : 'allowed'
  // A short reminder above the page: trial ending or payment failed. AI credit is never shown to businesses (owner,
  // 30 Nov 2026: "stay the ai credits but hide for users"): WAMA's team watches it in Super Admin.
  const billingBanner = !billing || billing.exempt || isPlatformAdmin || pageAccess === 'billing' || pathname.startsWith('/dashboard/billing')
    ? null
    : billing.status === 'past_due'
      ? { tone: 'red', text: 'Your last payment failed. Update your payment to keep using WAMA CRM.' }
      : billing.status === 'trialing' && billing.trialDaysLeft !== null && billing.trialDaysLeft <= 5
        ? { tone: 'blue', text: `Your free trial ends in ${billing.trialDaysLeft} day${billing.trialDaysLeft === 1 ? '' : 's'}. Subscribe to keep everything running.` }
        : null

  if (isStandalone) {
    return (
      <DialogProvider>
        <div className="flex flex-col h-[100dvh] bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 antialiased overflow-hidden font-sans">
          <main key={currencyCode} className="flex-1 overflow-hidden h-full">
            {children}
          </main>
        </div>
      </DialogProvider>
    )
  }

  return (
    <DialogProvider>
      <div className="flex flex-col h-[100dvh] bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 antialiased overflow-hidden font-sans">


      {/* Main Body below app bar */}
      <div className="flex-1 flex flex-col md:flex-row overflow-hidden relative">
        {/* DESKTOP COLLAPSIBLE VERTICAL SIDEBAR */}
        <aside
          aria-label="Primary"
          className={`hidden md:flex md:flex-col md:justify-between py-3 border-r border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-[#111b21] h-full z-40 select-none flex-shrink-0 transition-all duration-300 ease-in-out ${
            isSidebarCollapsed ? 'md:w-[72px]' : 'md:w-[245px]'
          }`}
        >
          {/* Top Header & Branding */}
          {!isSidebarCollapsed ? (
            <div className="flex items-center justify-between px-3.5 pb-3 border-b border-slate-100 dark:border-slate-800/70">
              <Link href="/dashboard" className="flex items-center gap-2.5 min-w-0 group">
                <div className="h-9 w-9 rounded-xl bg-[#008069] flex items-center justify-center text-white shadow-xs shrink-0 group-hover:scale-105 transition-transform">
                  <Megaphone size={18} className="fill-white/20" />
                </div>
                <div className="min-w-0 flex flex-col">
                  <span className="font-extrabold text-xs text-slate-900 dark:text-white tracking-tight truncate">
                    {orgName || 'Marketing CRM'}
                  </span>
                  <span className="text-[10px] text-slate-400 font-medium truncate">
                    {isPlatformAdmin ? 'Super Admin' : billing?.plan?.name ? `${billing.plan.name} plan` : 'Your workspace'}
                  </span>
                </div>
              </Link>
              <button
                type="button"
                onClick={toggleSidebar}
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              >
                <PanelLeftClose size={17} />
              </button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 px-2 pb-3 border-b border-slate-100 dark:border-slate-800/70">
              <Link
                href="/dashboard"
                title="Marketing CRM"
                className="h-9 w-9 rounded-xl bg-[#008069] flex items-center justify-center text-white shadow-xs shrink-0 hover:scale-105 transition-transform"
              >
                <Megaphone size={18} className="fill-white/20" />
              </Link>
              <button
                type="button"
                onClick={toggleSidebar}
                title="Expand sidebar"
                aria-label="Expand sidebar"
                className="p-1.5 rounded-lg text-slate-400 hover:text-[#008069] dark:hover:text-[#00a884] hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <PanelLeftOpen size={16} />
              </button>
            </div>
          )}

          {/* Navigation Items (Vertical) */}
          {!isSidebarCollapsed ? (
            <div className="flex-1 overflow-y-auto py-3 px-2 space-y-1 scrollbar-thin">
              <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 select-none">
                Menu
              </div>
              <nav className="space-y-1" aria-busy={menuLoading || undefined}>
                {menuLoading && Array.from({ length: 8 }, (_, i) => (
                  <div key={i} className="flex items-center gap-2.5 px-3 py-2.5" aria-hidden>
                    <span className="h-4 w-4 rounded-md bg-[#eef1f6] dark:bg-slate-800 animate-pulse" />
                    <span className="h-3 rounded bg-[#eef1f6] dark:bg-slate-800 animate-pulse" style={{ width: `${48 + ((i * 37) % 40)}%` }} />
                  </div>
                ))}
                {filteredNavItems.map((item) => {
                  const Icon = item.icon
                  const isActive = itemActive(item.href)

                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={(e) => handleNavClick(e, item.href)}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl transition-all duration-200 group relative ${
                        isActive
                          ? 'bg-[#e7f5f0] dark:bg-[#0E1B3D]/40 text-[#008069] dark:text-[#00a884] font-bold border border-[#b8e2d6]/50 dark:border-[#00594a]/50 shadow-2xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/80 dark:hover:bg-slate-800/50 font-medium'
                      }`}
                    >
                      {isActive && (
                        <span className="absolute left-0 top-2 bottom-2 w-1 bg-[#008069] rounded-r-full" />
                      )}
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          size={17}
                          className={`shrink-0 transition-transform duration-200 group-hover:scale-105 ${
                            isActive
                              ? 'text-[#008069] dark:text-[#00a884]'
                              : 'text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-300'
                          }`}
                        />
                        <span className="text-[13px] truncate tracking-tight">{item.label}</span>
                        {planOff(item.href) && <Lock size={12} className="ml-auto shrink-0 text-[#8a94a8]" aria-label="Not on your plan" />}
                      </div>

                      {/* Right-aligned live badge counters */}
                      {item.href === '/dashboard/tickets' && activeTicketsCount > 0 && (
                        <span className="shrink-0 min-w-5 px-1.5 py-0.5 rounded-full text-[10px] leading-4 font-bold tabular-nums text-center bg-rose-500 text-white shadow-xs">
                          {formatCount(activeTicketsCount)}
                        </span>
                      )}
                      {item.href === '/dashboard' && unreadChatsCount > 0 && (
                        <span className="shrink-0 min-w-5 px-1.5 py-0.5 rounded-full text-[10px] leading-4 font-bold tabular-nums text-center bg-[#008069] text-white shadow-xs">
                          {formatCount(unreadChatsCount)}
                        </span>
                      )}
                      {item.href === '/dashboard/instagram' && unreadInstagramCount > 0 && (
                        <span className="shrink-0 min-w-5 px-1.5 py-0.5 rounded-full text-[10px] leading-4 font-bold tabular-nums text-center bg-[#008069] text-white shadow-xs">
                          {formatCount(unreadInstagramCount)}
                        </span>
                      )}
                      {item.href === '/dashboard/leads' && activeLeadsCount > 0 && (
                        <span className="shrink-0 min-w-5 px-1.5 py-0.5 rounded-full text-[10px] leading-4 font-bold tabular-nums text-center bg-indigo-600 text-white shadow-xs">
                          {formatCount(activeLeadsCount)}
                        </span>
                      )}
                    </Link>
                  )
                })}
              </nav>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto py-3 px-2 flex flex-col items-center gap-1.5 scrollbar-thin">
              {menuLoading && Array.from({ length: 8 }, (_, i) => (
                <span key={i} className="h-10 w-10 rounded-xl bg-[#eef1f6] dark:bg-slate-800 animate-pulse" aria-hidden />
              ))}
              {filteredNavItems.map((item) => {
                const Icon = item.icon
                const isActive = itemActive(item.href)

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={item.label}
                    aria-label={item.label}
                    aria-current={isActive ? 'page' : undefined}
                    onClick={(e) => handleNavClick(e, item.href)}
                    className={`flex items-center justify-center w-11 h-11 rounded-xl transition-all duration-200 group relative flex-shrink-0 ${
                      isActive
                        ? 'bg-[#008069]/10 text-[#008069] dark:text-[#00a884] shadow-xs'
                        : 'text-slate-400 dark:text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    {isActive && (
                      <span className="absolute left-0 top-2.5 bottom-2.5 w-[3px] bg-[#008069] rounded-r-full" />
                    )}

                    <Icon
                      size={18}
                      className={`transition-transform duration-200 group-hover:scale-110 ${
                        isActive
                          ? 'text-[#008069] dark:text-[#00a884]'
                          : 'text-slate-400 dark:text-slate-500 group-hover:text-slate-700 dark:group-hover:text-slate-300'
                      }`}
                    />

                    {/* Live Badge for Tickets */}
                    {item.href === '/dashboard/tickets' && activeTicketsCount > 0 && (
                      <span className="absolute -top-1 -right-1 bg-[#ef4444] text-white text-[10px] leading-none font-bold tabular-nums min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center border border-white dark:border-slate-900 shadow-sm z-10">
                        {formatCount(activeTicketsCount)}
                      </span>
                    )}

                    {/* Live Badge for Conversations */}
                    {item.href === '/dashboard' && unreadChatsCount > 0 && (
                      <span className="absolute -top-1 -right-1 bg-[#ef4444] text-white text-[10px] leading-none font-bold tabular-nums min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center border border-white dark:border-slate-900 shadow-sm z-10">
                        {formatCount(unreadChatsCount)}
                      </span>
                    )}
                    {item.href === '/dashboard/instagram' && unreadInstagramCount > 0 && (
                      <span className="absolute -top-1 -right-1 bg-[#008069] text-white text-[10px] leading-none font-bold tabular-nums min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center border border-white dark:border-slate-900 shadow-sm z-10">
                        {formatCount(unreadInstagramCount)}
                      </span>
                    )}

                    {/* Live Badge for Leads */}
                    {item.href === '/dashboard/leads' && activeLeadsCount > 0 && (
                      <span className="absolute -top-1 -right-1 bg-[#ef4444] text-white text-[10px] leading-none font-bold tabular-nums min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center border border-white dark:border-slate-900 shadow-sm z-10">
                        {formatCount(activeLeadsCount)}
                      </span>
                    )}

                    {/* Tooltip for desktop */}
                    <span className="absolute left-[70px] bg-slate-900 text-slate-100 dark:bg-slate-800 border border-slate-700 text-[10px] font-bold py-1.5 px-2.5 rounded-lg shadow-lg opacity-0 group-hover:opacity-100 pointer-events-none transition-all duration-200 z-50 whitespace-nowrap scale-90 group-hover:scale-100 origin-left">
                      {item.label}
                    </span>
                  </Link>
                )
              })}
            </div>
          )}

          {/* User profile, Assistant & Actions (Desktop) */}
          {!isSidebarCollapsed ? (
            <div className="pt-2 px-2.5 border-t border-slate-100 dark:border-slate-800/70 space-y-2">
              {/* The welcome tour again, and (for owners) asking our team to set it up */}
              {!isPlatformAdmin && (
                <button
                  type="button"
                  onClick={() => window.dispatchEvent(new CustomEvent(WELCOME_EVENT, { detail: 'tour' }))}
                  className="flex items-center gap-2.5 w-full px-3 py-2 rounded-xl text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/60 font-medium cursor-pointer"
                >
                  <LifeBuoy size={16} className="text-[#008069] dark:text-[#00a884] shrink-0" />
                  <span className="text-xs truncate">Tour and setup help</span>
                </button>
              )}
              {/* Marketing Assistant */}
              {seeAll && aiOnPlan && (
                <button
                  type="button"
                  onClick={() => setShowAssistant((prev) => !prev)}
                  className={`flex items-center justify-between w-full px-3 py-2 rounded-xl transition-all cursor-pointer ${
                    showAssistant
                      ? 'bg-[#008069]/15 text-[#008069] dark:text-[#00a884] font-bold border border-[#008069]/20'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/60 font-medium'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="relative">
                      <Sparkles size={16} className="text-[#008069] dark:text-[#00a884] shrink-0" />
                      {hasUnreadAssistantNotif && !showAssistant && (
                        <span className="absolute -top-1 -right-1 w-2 h-2 bg-red-500 rounded-full animate-pulse" />
                      )}
                    </div>
                    <span className="text-xs truncate">Marketing Copilot</span>
                  </div>
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] leading-none font-extrabold bg-[#d6efe7] dark:bg-[#0E1B3D] text-[#006d5b] dark:text-[#8fcfbf] border border-[#b8e2d6] dark:border-[#00594a]">
                    AI
                  </span>
                </button>
              )}

              {/* User Profile Card */}
              <div className="p-2 rounded-xl bg-slate-50 dark:bg-[#1a2329] border border-slate-200/60 dark:border-[#2a3942] flex items-center justify-between">
                <Link
                  href="/dashboard/profile"
                  className="flex items-center gap-2 min-w-0 flex-1 hover:opacity-85 transition-opacity"
                  title="View Profile"
                >
                  <div className="h-8 w-8 rounded-lg bg-[#008069] text-white flex items-center justify-center font-bold text-[10px] shrink-0 shadow-2xs">
                    {userFullName ? userFullName.substring(0, 2).toUpperCase() : (userEmail ? userEmail.substring(0, 2).toUpperCase() : 'US')}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-800 dark:text-white truncate">
                      {userFullName || (userEmail ? userEmail.split('@')[0] : 'User')}
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {userEmail || 'Account'}
                    </div>
                  </div>
                </Link>

                {/* Actions */}
                <div className="flex items-center gap-1 shrink-0 ml-1">
                  <button
                    type="button"
                    onClick={toggleTheme}
                    title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                    aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    {theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    title="Logout"
                    aria-label="Logout"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                  >
                    <LogOut size={13} />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="pt-2 flex flex-col items-center gap-2.5 w-full border-t border-slate-100 dark:border-slate-800/70">
              {seeAll && aiOnPlan && (
                <button
                  type="button"
                  onClick={() => setShowAssistant((prev) => !prev)}
                  title="Marketing Assistant"
                  aria-label="Marketing Assistant"
                  aria-pressed={showAssistant}
                  className={`flex items-center justify-center w-11 h-11 rounded-xl transition-all duration-300 group relative flex-shrink-0 ${
                    showAssistant
                      ? 'bg-[#008069]/10 text-[#008069] dark:text-[#00a884] shadow-xs'
                      : 'text-slate-400 dark:text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <Sparkles
                    size={18}
                    className={`transition-transform duration-300 group-hover:scale-110 ${
                      showAssistant ? 'text-[#008069] dark:text-[#00a884]' : ''
                    }`}
                  />
                  {hasUnreadAssistantNotif && !showAssistant && (
                    <span className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-red-500 rounded-full border-2 border-white dark:border-slate-900 shadow-sm animate-pulse z-10" />
                  )}
                  <span className="absolute left-[70px] bg-slate-900 text-slate-100 dark:bg-slate-800 border border-slate-700 text-[10px] font-bold py-1.5 px-2.5 rounded-lg shadow-lg opacity-0 group-hover:opacity-100 pointer-events-none transition-all duration-200 z-50 whitespace-nowrap scale-90 group-hover:scale-100 origin-left">
                    Assistant
                  </span>
                </button>
              )}

              {/* Profile Link */}
              <Link
                href="/dashboard/profile"
                title="My Profile"
                aria-label="My Profile"
                className={`flex items-center justify-center w-11 h-11 rounded-xl transition-all duration-300 group relative flex-shrink-0 ${
                  pathname === '/dashboard/profile'
                    ? 'bg-[#008069]/10 text-[#008069] dark:text-[#00a884] shadow-xs'
                    : 'text-slate-400 dark:text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                }`}
              >
                {pathname === '/dashboard/profile' && (
                  <span className="absolute left-0 top-2.5 bottom-2.5 w-[3px] bg-[#008069] rounded-r-full" />
                )}
                <div className="flex h-8 w-8 rounded-lg bg-[#008069] text-white items-center justify-center font-bold text-[10px] select-none shadow-2xs">
                  {userFullName
                    ? userFullName.substring(0, 2).toUpperCase()
                    : userEmail
                    ? userEmail.substring(0, 2).toUpperCase()
                    : 'US'}
                </div>
                <span className="absolute left-[70px] bg-slate-900 text-slate-100 dark:bg-slate-800 border border-slate-700 text-[10px] font-bold py-1.5 px-2.5 rounded-lg shadow-lg opacity-0 group-hover:opacity-100 pointer-events-none transition-all duration-200 z-50 whitespace-nowrap scale-90 group-hover:scale-100 origin-left">
                  Profile
                </span>
              </Link>

              {/* Logout Icon */}
              <button
                type="button"
                onClick={handleLogout}
                title="Logout"
                aria-label="Logout"
                className="flex items-center justify-center h-10 w-10 rounded-xl bg-slate-100 dark:bg-slate-900/50 hover:bg-rose-500/10 border border-slate-200/50 dark:border-slate-800/80 text-slate-400 hover:text-rose-500 transition-all duration-200 shadow-sm cursor-pointer"
              >
                <LogOut size={16} />
              </button>
            </div>
          )}
        </aside>

        {/* MOBILE BOTTOM NAVIGATION BAR — 4 items; inside a connector, its own tabs and More */}
        {!hasActiveChat && (
          <nav aria-label="Primary" className="md:hidden fixed bottom-0 left-0 right-0 h-[68px] bg-white/95 dark:bg-slate-900/95 border-t border-slate-200/60 dark:border-slate-800/80 backdrop-blur-md z-45 select-none shadow-[0_-4px_20px_rgba(0,0,0,0.05)] dark:shadow-[0_-4px_20px_rgba(0,0,0,0.2)] flex items-center justify-around px-2" style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
          {connectorApp && connectorBarItems.map(({ tab, label, short, icon: Icon, badge }) => {
            const on = connectorTab === tab
            return (
              <button key={tab} type="button" onClick={() => openConnectorTab(connectorApp, tab)} aria-current={on ? 'page' : undefined} aria-label={label}
                className="flex flex-col items-center justify-center flex-1 min-w-0 h-full py-1.5 group relative border-0 bg-transparent cursor-pointer">
                <div className={`w-12 h-7 rounded-full flex items-center justify-center transition-all duration-300 ${on ? 'bg-[#008069]/10 dark:bg-[#00a884]/15 text-[#008069] dark:text-[#008069] scale-105' : 'text-slate-400 dark:text-slate-500'}`}>
                  <Icon size={20} />
                </div>
                <span aria-hidden className={`text-[10px] font-bold tracking-normal mt-0.5 uppercase truncate max-w-full ${on ? 'text-[#008069] dark:text-[#008069]' : 'text-slate-400 dark:text-slate-500'}`}>
                  {short ? <><span className="min-[360px]:hidden">{short}</span><span className="max-[359px]:hidden">{label}</span></> : label}
                </span>
                {badge > 0 && (
                  <span className="absolute top-1 right-2 bg-red-500 text-white text-[10px] leading-none font-bold tabular-nums min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center border border-white dark:border-slate-900 shadow-sm z-50">
                    {formatCount(badge)}
                  </span>
                )}
              </button>
            )
          })}

          {!connectorApp && (<>
          {/* Chats */}
          {isNavVisible('/dashboard') && (
            <Link
              href="/dashboard"
              onClick={(e) => handleNavClick(e, '/dashboard')}
              className="flex flex-col items-center justify-center flex-1 h-full py-1.5 group relative"
            >
              <div className={`w-12 h-7 rounded-full flex items-center justify-center transition-all duration-300 ${
                pathname === '/dashboard'
                  ? 'bg-[#008069]/10 dark:bg-[#00a884]/15 text-[#008069] dark:text-[#008069] scale-105'
                  : 'text-slate-400 dark:text-slate-500'
              }`}>
                <MessageCircle size={20} />
              </div>
              <span className={`text-[10px] font-bold tracking-normal mt-0.5 uppercase ${
                pathname === '/dashboard' ? 'text-[#008069] dark:text-[#008069]' : 'text-slate-400 dark:text-slate-500'
              }`}>Chats</span>
              {unreadChatsCount > 0 && (
                <span className="absolute top-1 right-2 bg-red-500 text-white text-[10px] leading-none font-bold tabular-nums min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center border border-white dark:border-slate-900 shadow-sm z-50">
                  {formatCount(unreadChatsCount)}
                </span>
              )}
            </Link>
          )}

          {/* Tickets */}
          {isNavVisible('/dashboard/tickets') && (
            <Link
              href="/dashboard/tickets"
              onClick={(e) => handleNavClick(e, '/dashboard/tickets')}
              className="flex flex-col items-center justify-center flex-1 h-full py-1.5 group relative"
            >
              <div className={`w-12 h-7 rounded-full flex items-center justify-center transition-all duration-300 ${
                pathname.startsWith('/dashboard/tickets')
                  ? 'bg-[#008069]/10 dark:bg-[#00a884]/15 text-[#008069] dark:text-[#008069] scale-105'
                  : 'text-slate-400 dark:text-slate-500'
              }`}>
                <Ticket size={20} />
              </div>
              <span className={`text-[10px] font-bold tracking-normal mt-0.5 uppercase ${
                pathname.startsWith('/dashboard/tickets') ? 'text-[#008069] dark:text-[#008069]' : 'text-slate-400 dark:text-slate-500'
              }`}>Tickets</span>
              {activeTicketsCount > 0 && (
                <span className="absolute top-1 right-2 bg-red-500 text-white text-[10px] leading-none font-bold tabular-nums min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center border border-white dark:border-slate-900 shadow-sm z-50">
                  {formatCount(activeTicketsCount)}
                </span>
              )}
            </Link>
          )}

          {/* Pipeline */}
          {isNavVisible('/dashboard/leads') && (
          <Link
            href="/dashboard/leads"
            onClick={(e) => handleNavClick(e, '/dashboard/leads')}
            className="flex flex-col items-center justify-center flex-1 h-full py-1.5 group relative"
          >
            <div className={`w-12 h-7 rounded-full flex items-center justify-center transition-all duration-300 ${
              pathname.startsWith('/dashboard/leads')
                ? 'bg-[#008069]/10 dark:bg-[#00a884]/15 text-[#008069] dark:text-[#008069] scale-105'
                : 'text-slate-400 dark:text-slate-500'
            }`}>
              <TrendingUp size={20} />
            </div>
            <span className={`text-[10px] font-bold tracking-normal mt-0.5 uppercase ${
              pathname.startsWith('/dashboard/leads') ? 'text-[#008069] dark:text-[#008069]' : 'text-slate-400 dark:text-slate-500'
            }`}>Pipeline</span>
            {activeLeadsCount > 0 && (
              <span className="absolute top-1 right-2 bg-red-500 text-white text-[10px] leading-none font-bold tabular-nums min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center border border-white dark:border-slate-900 shadow-sm z-50">
                {formatCount(activeLeadsCount)}
              </span>
            )}
          </Link>
          )}

          </>)}

          {/* More (opens side drawer) */}
          <button
            type="button"
            onClick={() => setShowSideDrawer(true)}
            aria-haspopup="dialog"
            aria-expanded={showSideDrawer}
            className="flex flex-col items-center justify-center flex-1 h-full py-1.5 group relative border-0 bg-transparent cursor-pointer"
          >
            <div className={`w-12 h-7 rounded-full flex items-center justify-center transition-all duration-300 ${
              showSideDrawer
                ? 'bg-[#008069]/10 dark:bg-[#00a884]/15 text-[#008069] dark:text-[#008069]'
                : 'text-slate-400 dark:text-slate-500'
            }`}>
              <Menu size={20} />
            </div>
            <span className={`text-[10px] font-bold tracking-normal mt-0.5 uppercase ${
              showSideDrawer ? 'text-[#008069] dark:text-[#008069]' : 'text-slate-400 dark:text-slate-500'
            }`}>More</span>
            {/* Unread dot for assistant notifications */}
            {hasUnreadAssistantNotif && (
              <span className="absolute top-1.5 right-3 w-2.5 h-2.5 bg-red-500 rounded-full border border-white dark:border-slate-900 animate-pulse" />
            )}
          </button>
          </nav>
        )}

        {/* MOBILE SLIDE-OUT SIDE DRAWER */}
        {showSideDrawer && (
          <div className="md:hidden fixed inset-0 z-[100]" role="dialog" aria-modal="true" aria-label="Menu">
            {/* Backdrop */}
            <div
              className="absolute inset-0 bg-black/50 backdrop-blur-[2px] animate-in fade-in duration-200"
              onClick={() => setShowSideDrawer(false)}
            />
            {/* Drawer Panel */}
            <div className="absolute top-0 left-0 bottom-0 w-[280px] bg-white dark:bg-[#111b21] shadow-2xl animate-in slide-in-from-left duration-300 flex flex-col">
              {/* User Header */}
              <div className="p-5 bg-[#008069] text-white">
                <div className="flex items-center gap-3">
                  <div className="h-12 w-12 rounded-full bg-white/20 backdrop-blur-sm flex items-center justify-center text-base font-bold border border-white/30">
                    {userFullName ? userFullName.substring(0, 2).toUpperCase() : (userEmail ? userEmail.substring(0, 2).toUpperCase() : 'US')}
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-sm truncate">{userFullName || 'User'}</p>
                    <p className="text-[11px] text-white/70 truncate">{userEmail}</p>
                  </div>
                </div>
                <Link
                  href="/dashboard/profile"
                  onClick={() => setShowSideDrawer(false)}
                  className="mt-3 inline-flex items-center gap-1.5 text-[10px] font-bold text-white/80 hover:text-white transition-colors"
                >
                  <User size={11} />
                  View Profile
                </Link>
              </div>

              {/* Navigation Items */}
              <nav className="flex-1 overflow-y-auto py-2">
                {mobileDrawerItems.map((item) => {
                  const Icon = item.icon
                  const isActive = itemActive(item.href)
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setShowSideDrawer(false)}
                      className={`flex items-center gap-3 px-5 py-3 text-xs font-semibold transition-all ${
                        isActive
                          ? 'bg-[#008069]/10 text-[#008069] dark:text-[#008069] border-l-[3px] border-[#008069]'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 border-l-[3px] border-transparent'
                      }`}
                    >
                      <Icon size={18} className={isActive ? 'text-[#008069]' : 'text-slate-400 dark:text-slate-500'} />
                      {item.label}
                      {planOff(item.href) && <Lock size={12} className="ml-auto shrink-0 text-[#8a94a8]" aria-label="Not on your plan" />}
                    </Link>
                  )
                })}

                {/* Assistant item */}
                {seeAll && aiOnPlan && (
                  <button
                    onClick={() => {
                      setShowSideDrawer(false)
                      setTimeout(() => setShowAssistant(true), 150)
                    }}
                    className="flex items-center gap-3 px-5 py-3 text-xs font-semibold transition-all text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 border-l-[3px] border-transparent w-full bg-transparent cursor-pointer relative"
                  >
                    <Sparkles size={18} className="text-slate-400 dark:text-slate-500" />
                    Assistant
                    {hasUnreadAssistantNotif && (
                      <span className="ml-auto w-2.5 h-2.5 bg-red-500 rounded-full animate-pulse" />
                    )}
                  </button>
                )}
              </nav>

              {/* The welcome tour again, and (for owners) asking our team to set it up */}
              {!isPlatformAdmin && (
                <div className="border-t border-slate-100 dark:border-slate-800 px-5 py-3">
                  <button
                    onClick={() => {
                      setShowSideDrawer(false)
                      window.dispatchEvent(new CustomEvent(WELCOME_EVENT, { detail: 'tour' }))
                    }}
                    className="flex items-center gap-3 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors w-full bg-transparent cursor-pointer"
                  >
                    <LifeBuoy size={18} className="text-[#008069]" />
                    Tour and setup help
                  </button>
                </div>
              )}

              {/* Theme Toggle */}
              <div className="border-t border-slate-100 dark:border-slate-800 px-5 py-3">
                <button
                  onClick={toggleTheme}
                  className="flex items-center gap-3 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors w-full bg-transparent cursor-pointer"
                >
                  {theme === 'light' ? <Moon size={18} className="text-slate-400" /> : <Sun size={18} className="text-amber-400" />}
                  {theme === 'light' ? 'Dark Mode' : 'Light Mode'}
                </button>
              </div>

              {/* Logout */}
              <div className="border-t border-slate-100 dark:border-slate-800 px-5 py-3" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}>
                <button
                  onClick={() => {
                    setShowSideDrawer(false)
                    handleLogout()
                  }}
                  className="flex items-center gap-3 text-xs font-semibold text-rose-500 hover:text-rose-600 transition-colors w-full bg-transparent cursor-pointer"
                >
                  <LogOut size={18} />
                  Logout
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Main Content Area */}
        <main className={`flex-1 overflow-hidden bg-slate-50 dark:bg-[#090d16] relative md:pb-0 md:h-full ${
          hasActiveChat 
            ? 'pb-0 h-full' 
            : 'pb-[68px] h-[calc(100dvh-68px)]'
        }`}>
          <div className="h-full w-full p-0 flex flex-col overflow-hidden">
            {billingBanner && pageAccess === 'allowed' && (
              <div className={`shrink-0 px-4 py-2 text-[13px] font-semibold flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center ${
                billingBanner.tone === 'red' ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300' : billingBanner.tone === 'amber' ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300' : 'bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300'
              }`}>
                <span className="inline-flex items-center gap-1.5"><AlertTriangle size={14} /> {billingBanner.text}</span>
                {canManageBilling && <Link href="/dashboard/billing" className="underline underline-offset-2">Go to Billing</Link>}
              </div>
            )}
            {pageAccess === 'allowed' ? (
              <div key={currencyCode} className="flex-1 min-h-0 flex flex-col overflow-hidden">{children}</div>
            ) : pageAccess === 'billing' ? (
              <div className="flex items-center justify-center h-full p-4">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 p-8 max-w-md w-full text-center shadow-xl">
                  <div className="mx-auto w-12 h-12 rounded-full bg-[#e7f5f0] dark:bg-emerald-950/40 flex items-center justify-center text-[#008069] mb-4"><CreditCard size={22} /></div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-2">{billing?.onTrial ? 'Your free trial has ended' : billing?.status === 'past_due' ? 'Your payment did not go through' : 'Your WAMA CRM plan has ended'}</h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mb-6 leading-relaxed">
                    {canManageBilling
                      ? 'Choose a plan to continue. Your chats, contacts and settings are safe.'
                      : 'Your workspace admin needs to renew the plan. Your chats, contacts and settings are safe.'}
                  </p>
                  {canManageBilling && (
                    <Link href="/dashboard/billing" className="inline-flex items-center justify-center w-full px-4 py-3 bg-[#008069] hover:bg-[#006d5b] text-white rounded-xl text-sm font-bold">Subscribe now</Link>
                  )}
                </div>
              </div>
            ) : pageAccess === 'whatsapp' ? (
              <div className="flex items-center justify-center h-full p-4">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#e3e8f2] dark:border-slate-800 p-8 max-w-md w-full text-center">
                  <div className="mx-auto w-12 h-12 rounded-full bg-[#eef1f6] dark:bg-slate-800 flex items-center justify-center text-[#008069] mb-4"><MessageCircle size={22} /></div>
                  <h2 className="text-lg font-bold text-[#0E1B3D] dark:text-white mb-2">Connect your WhatsApp first</h2>
                  <p className="text-sm text-[#4a5672] dark:text-slate-400 mb-6 leading-relaxed">
                    {can(currentUser, 'settings.manage')
                      ? 'Your plan works with your own WhatsApp Business number. Connect it once (about 5 minutes) and your inbox, AI replies, campaigns and templates switch on.'
                      : 'Your workspace admin needs to connect the business WhatsApp number. Then your inbox, AI replies and campaigns switch on.'}
                  </p>
                  {can(currentUser, 'settings.manage') && (
                    <Link href="/dashboard/settings?tab=general#whatsapp" className="inline-flex items-center justify-center w-full px-4 py-3 bg-[#008069] hover:bg-[#006d5b] text-white rounded-xl text-sm font-bold">Connect WhatsApp</Link>
                  )}
                  {/* Our team connects it for them, usually the same day */}
                  <a
                    href={`https://wa.me/918367629608?text=${encodeURIComponent(`Hi, please connect WhatsApp for ${orgName || 'my business'} on WAMA CRM.`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 inline-flex items-center justify-center w-full px-4 py-3 border border-[#d5ddeb] dark:border-slate-700 hover:bg-[#f4f6fa] dark:hover:bg-slate-800 text-[#0E1B3D] dark:text-white rounded-xl text-sm font-bold"
                  >
                    Or WhatsApp us: we connect it for you
                  </a>
                  <p className="mt-2 text-xs text-[#6B7894]">+91 83676 29608 · usually the same day</p>
                  {/* Not set up yet (owner, 1 Dec 2026): see how it works, and our team setting it all up with them */}
                  <div className="mt-5 pt-5 border-t border-[#eef1f6] dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button type="button" onClick={() => window.dispatchEvent(new CustomEvent(WELCOME_EVENT, { detail: 'tour' }))}
                      className="inline-flex items-center justify-center px-3 py-2.5 rounded-xl bg-[#e7f5f0] dark:bg-emerald-950/40 text-[#006d5b] dark:text-emerald-300 text-sm font-bold cursor-pointer">
                      See how it works
                    </button>
                    {can(currentUser, 'settings.manage') ? (
                      <button type="button" onClick={() => window.dispatchEvent(new CustomEvent(WELCOME_EVENT, { detail: 'call' }))}
                        className="inline-flex items-center justify-center px-3 py-2.5 rounded-xl bg-[#e7f5f0] dark:bg-emerald-950/40 text-[#006d5b] dark:text-emerald-300 text-sm font-bold cursor-pointer">
                        Get free setup help
                      </button>
                    ) : (
                      <p className="text-xs text-[#6B7894] self-center">Ask your admin to tap "Get free setup help".</p>
                    )}
                  </div>
                </div>
              </div>
            ) : pageAccess === 'plan' ? (
              <div className="flex items-center justify-center h-full p-4">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#e3e8f2] dark:border-slate-800 p-8 max-w-md w-full text-center">
                  <div className="mx-auto w-12 h-12 rounded-full bg-[#eef1f6] dark:bg-slate-800 flex items-center justify-center text-[#008069] mb-4"><Lock size={20} /></div>
                  <h2 className="text-lg font-bold text-[#0E1B3D] dark:text-white mb-2">Not on your {billing?.plan?.name || ''} plan</h2>
                  <p className="text-sm text-[#4a5672] dark:text-slate-400 mb-6 leading-relaxed">
                    {`Your plan does not include ${planOff(pathname)}. `}
                    {canManageBilling ? 'Upgrade to use it. Everything you have now stays as it is.' : 'Ask your workspace admin to upgrade the plan.'}
                  </p>
                  {canManageBilling && (
                    <Link href="/dashboard/billing?change=1" className="inline-flex items-center justify-center w-full px-4 py-3 bg-[#008069] hover:bg-[#006d5b] text-white rounded-xl text-sm font-bold">See plans</Link>
                  )}
                </div>
              </div>
            ) : pageAccess === 'loading' ? (
              <div className="flex items-center justify-center h-full" role="status" aria-label="Loading">
                <div className="w-6 h-6 rounded-full border-2 border-slate-200 dark:border-slate-700 border-t-[#008069] animate-spin" />
              </div>
            ) : (
              <div className="flex items-center justify-center h-full p-4 select-none">
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 p-8 max-w-md w-full text-center shadow-xl animate-in fade-in duration-300">
                  <div className="mx-auto w-12 h-12 rounded-full bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-500 mb-4">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-6 h-6">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
                    </svg>
                  </div>
                  {pageAccess === 'role' ? (
                    <>
                      <h2 className="text-base font-bold text-slate-900 dark:text-white mb-2">You don&apos;t have access to this page</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mb-6 leading-relaxed font-semibold">
                        Your role doesn&apos;t include this area. Ask an organization admin if you need it.
                      </p>
                      <Link
                        href={isPlatformAdmin ? '/dashboard/superadmin' : filteredNavItems[0]?.href || '/dashboard/profile'}
                        className="inline-flex items-center justify-center w-full px-4 py-2.5 bg-[#008069] hover:bg-[#006d5b] text-white rounded-xl text-xs font-bold shadow-sm transition-all active:scale-[0.98]"
                      >
                        Go back
                      </Link>
                    </>
                  ) : workspaceModules.consular && isModulePage(pathname) ? (
                    <>
                      <h2 className="text-base font-bold text-slate-900 dark:text-white mb-2">Not part of your workspace</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mb-6 leading-relaxed font-semibold">
                        {pathname.startsWith('/dashboard/team') && canAccessPage(currentUser, '/dashboard/settings')
                          ? 'Your teammates are managed in Settings, under Teammates.'
                          : 'This page is not included in your workspace setup.'}
                      </p>
                      <Link
                        href={pathname.startsWith('/dashboard/team') && canAccessPage(currentUser, '/dashboard/settings') ? '/dashboard/settings?tab=teammates' : filteredNavItems[0]?.href || '/dashboard/profile'}
                        className="inline-flex items-center justify-center w-full px-4 py-2.5 bg-[#008069] hover:bg-[#006d5b] text-white rounded-xl text-xs font-bold shadow-sm transition-all active:scale-[0.98]"
                      >
                        {pathname.startsWith('/dashboard/team') && canAccessPage(currentUser, '/dashboard/settings') ? 'Go to Teammates' : 'Go back'}
                      </Link>
                    </>
                  ) : (
                    <>
                      <h2 className="text-base font-bold text-slate-900 dark:text-white mb-2">Feature Disabled</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mb-6 leading-relaxed font-semibold">
                        {!canAccessPage(currentUser, '/dashboard/settings')
                          ? 'This feature is switched off for your organization. Ask an organization admin to turn it on.'
                          : isConnectorPage(pathname)
                            ? 'This connector is switched off for your organization. You can turn it on in Connectors.'
                            : 'This feature is switched off for your organization. You can turn it on in Settings.'}
                      </p>
                      <Link
                        href={canAccessPage(currentUser, '/dashboard/settings') ? (isConnectorPage(pathname) ? '/dashboard/connectors' : '/dashboard/settings') : '/dashboard/profile'}
                        className="inline-flex items-center justify-center w-full px-4 py-2.5 bg-[#008069] hover:bg-[#006d5b] text-white rounded-xl text-xs font-bold shadow-sm transition-all active:scale-[0.98]"
                      >
                        {canAccessPage(currentUser, '/dashboard/settings') ? (isConnectorPage(pathname) ? 'Go to Connectors' : 'Go to Settings') : 'Go to my profile'}
                      </Link>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
          
          {/* Onboarding Credentials Checklist Overlay */}
          {/* Only shown to people who can act on it: channel credentials live in Settings */}
          {showOnboarding && !isPlatformAdmin && can(currentUser, 'settings.manage') && (
            <div className={`fixed bottom-[80px] md:bottom-6 right-6 z-50 max-w-sm w-[calc(100%-3rem)] bg-[#f0f2f5] dark:bg-[#1f2c34] rounded-2xl border border-[#e9edef] dark:border-[#2a3942] shadow-2xl p-5 select-none transition-all duration-300 transform ${isMinimized ? 'translate-y-[calc(100%-55px)]' : 'translate-y-0'}`}>
              {/* Card Header */}
              <div className="flex items-center justify-between pb-3 border-b border-[#e9edef] dark:border-[#2a3942] cursor-pointer" onClick={() => setIsMinimized(!isMinimized)}>
                <div className="flex items-center gap-2">
                  <span className="text-[#008069]">🚀</span>
                  <h4 className="text-xs font-bold text-[#111b21] dark:text-white">Configure Your Workspace</h4>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" aria-label={isMinimized ? 'Expand setup checklist' : 'Minimize setup checklist'} className="text-[#667781] dark:text-[#8696a0] hover:text-[#111b21] dark:hover:text-white p-1 rounded-full cursor-pointer hover:bg-[#e9edef] dark:hover:bg-[#2a3942] transition-colors">
                    <ChevronUp size={14} className={`transform transition-transform duration-300 ${isMinimized ? '' : 'rotate-180'}`} />
                  </button>
                  <button 
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowOnboarding(false);
                      localStorage.setItem('onboarding_dismissed', 'true');
                    }}
                    type="button"
                    aria-label="Dismiss setup checklist"
                    className="text-[#667781] dark:text-[#8696a0] hover:text-[#111b21] dark:hover:text-white p-1 rounded-full cursor-pointer hover:bg-[#e9edef] dark:hover:bg-[#2a3942] transition-colors"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>

              {/* Card Body */}
              {!isMinimized && (
                <div className="mt-3 space-y-3 animate-in fade-in zoom-in-95 duration-200">
                  <p className="text-[10px] text-[#667781] dark:text-[#8696a0] font-semibold leading-relaxed">
                    Welcome to WAMACRM! To turn on messaging, email and AI features for your workspace, connect each service below.
                  </p>

                  <div className="bg-white dark:bg-[#111b21] rounded-xl p-3 border border-[#e9edef] dark:border-[#2a3942] space-y-3">
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span className="text-[#667781] dark:text-[#8696a0] uppercase tracking-wider text-[10px]">Features & Channels</span>
                      <span className="text-[#008069] font-mono text-[10px]">Status</span>
                    </div>

                    {/* SMS / WhatsApp */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-bold">
                        <span className="text-[#111b21] dark:text-white">WhatsApp & SMS Channel</span>
                        <span className={`text-[10px] font-bold ${credentialsStatus.twilio ? 'text-[#00a884]' : 'text-amber-500'}`}>
                          {credentialsStatus.twilio ? '✓ Enabled' : '✗ Unconfigured'}
                        </span>
                      </div>
                      <p className="text-[10px] text-[#667781] dark:text-[#8696a0] font-medium leading-tight">
                        Enables 1-on-1 chats, WhatsApp templates, and bulk text campaigns.
                      </p>
                    </div>

                    {/* Email Campaigns */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-bold">
                        <span className="text-[#111b21] dark:text-white">Email Broadcasting Engine</span>
                        <span className={`text-[10px] font-bold ${credentialsStatus.sendgrid ? 'text-[#00a884]' : 'text-amber-500'}`}>
                          {credentialsStatus.sendgrid ? '✓ Enabled' : '✗ Unconfigured'}
                        </span>
                      </div>
                      <p className="text-[10px] text-[#667781] dark:text-[#8696a0] font-medium leading-tight">
                        Enables visual HTML rich newsletters, sender verification, and email wizard.
                      </p>
                    </div>

                    {/* AI Copilot */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-bold">
                        <span className="text-[#111b21] dark:text-white">AI Copilot & Calling Bot</span>
                        <span className={`text-[10px] font-bold ${credentialsStatus.openai ? 'text-[#00a884]' : 'text-amber-500'}`}>
                          {credentialsStatus.openai ? '✓ Enabled' : '✗ Unconfigured'}
                        </span>
                      </div>
                      <p className="text-[10px] text-[#667781] dark:text-[#8696a0] font-medium leading-tight">
                        Enables smart message suggestions, sitemap crawling, and voice calling bots.
                      </p>
                    </div>
                  </div>

                  <Link
                    href="/dashboard/settings"
                    className="flex items-center justify-center w-full py-2.5 bg-[#008069] hover:bg-[#008069] text-white rounded-xl text-xs font-bold shadow-sm transition-all text-center"
                  >
                    Setup Credentials Now
                  </Link>
                </div>
              )}
            </div>
          )}

          {/* The welcome for new sign-ups: our team sets it up, and a tour (components/onboarding/welcome.tsx) */}
          {orgId && profileLoaded && !isPlatformAdmin && !pathname.startsWith('/dashboard/superadmin') && <Welcome orgId={orgId} />}

           {/* Global AI Assistant Drawer */}
          {seeAll && aiOnPlan && (
            <Suspense fallback={null}>
              <AssistantDrawer
                isOpen={showAssistant}
                onClose={() => setShowAssistant(false)}
                orgId={orgId || ''}
                orgName={orgName}
              />
            </Suspense>
          )}

          {/* Realtime Ticket Toast Notification */}
          {ticketToast && (
            <div className="fixed top-4 right-4 z-[9999] flex items-start gap-3 bg-white dark:bg-[#1f2c34] p-4 rounded-xl border border-[#008069]/30 dark:border-[#008069]/20 shadow-2xl animate-in slide-in-from-top-4 duration-300 max-w-sm w-[calc(100%-2rem)] select-none" role="status" aria-live="polite" style={{ borderLeft: '4px solid #008069' }}>
              <div className="flex-1 min-w-0">
                <h4 className="text-xs font-bold text-[#111b21] dark:text-white mb-0.5">{ticketToast.title || '🎫 New Support Ticket'}</h4>
                <p className="text-[11px] font-bold text-slate-800 dark:text-slate-200 truncate">{ticketToast.subject}</p>
                <p className="text-[10px] text-[#667781] dark:text-[#8696a0] font-semibold">{ticketToast.href ? ticketToast.contactName : `From: ${ticketToast.contactName}`}</p>
                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    onClick={() => {
                      const href = ticketToast.href || `/dashboard?conversationId=${ticketToast.conversationId}`
                      // Already on the Tickets page: it opens the ticket itself (the page does not reload)
                      if (href.startsWith('/dashboard/tickets?ticket=') && pathname?.startsWith('/dashboard/tickets')) window.dispatchEvent(new CustomEvent(OPEN_TICKET_EVENT, { detail: ticketToast.id }))
                      else router.push(href)
                      setTicketToast(null)
                    }}
                    className="px-2.5 py-1 bg-[#008069] hover:bg-[#008069] text-white text-[10px] font-bold rounded-lg shadow-xs hover:shadow-md transition-all cursor-pointer"
                  >
                    {ticketToast.action || 'View Chat'}
                  </button>
                  <button
                    onClick={() => setTicketToast(null)}
                    className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-[#202d36] dark:hover:bg-[#2a3942] text-slate-700 dark:text-slate-200 text-[10px] font-bold rounded-lg shadow-xs transition-all cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
    </DialogProvider>
  )
}

require('./register-typescript.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const R = require('../lib/instagram/rules.ts')
const S = require('../lib/instagram/store.ts')
const { salonDb } = require('./salon-fake-db.cjs')

// Fixes before re-recording Meta's App Review video (9 Dec 2026): nothing on screen should look broken.

const ORG = '11111111-1111-4111-8111-111111111111'
const IG = '17841400000000001'

function graph(routes) {
  const calls = []
  const fetcher = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET' })
    for (const [match, reply] of routes) if (String(url).includes(match)) return { ok: !reply.error, status: reply.error ? 400 : 200, json: async () => reply }
    return { ok: false, status: 404, json: async () => ({ error: { message: 'not mocked', code: 1 } }) }
  }
  return { fetcher, calls }
}

test('A refused reply stays on the message: the connection is not marked broken', async () => {
  const account = { id: 'a1', organization_id: ORG, ig_user_id: IG, access_token: 'BISU', last_error: null }
  const db = salonDb({ instagram_accounts: [account], contacts: [], conversations: [], messages: [] })
  const ok = graph([['/901?', { name: 'Ravi', username: 'ravik' }]])
  const saved = await S.saveIncomingDm(db, account, { kind: 'message', accountId: IG, senderId: '901', mid: 'm1', text: 'Hi', attachments: [], timestamp: Date.now() - 60_000, echo: false, replyTo: null }, ok.fetcher)
  const refused = graph([[`/${IG}/messages`, { error: { message: "(#551) This person isn't available right now.", code: 551 } }]])
  const sent = await S.sendDm(db, ORG, saved.conversation, { text: 'Yes', byPerson: true }, refused.fetcher)
  assert.equal(sent.ok, false)
  assert.match(sent.error, /can't get messages right now/)
  assert.equal(db.tables.instagram_accounts[0].last_error, null, 'Settings still says Connected')
  const expired = graph([[`/${IG}/messages`, { error: { message: 'Error validating access token: session has expired', code: 190 } }]])
  await S.sendDm(db, ORG, saved.conversation, { text: 'Yes', byPerson: true }, expired.fetcher)
  assert.match(db.tables.instagram_accounts[0].last_error, /connecting again/, 'a lost login still shows')
})

test("Meta's refusals in plain words, never raw codes", () => {
  assert.match(R.igSendError("(#551) This person isn't available right now."), /can't get messages right now/)
  assert.match(R.igSendError('(#190) Error validating access token'), /connecting again/)
  assert.match(R.igSendError('(#200) Disabled access to Instagram Direct Messaging'), /Allow access to messages/)
  assert.match(R.igSendError('(#100) Invalid parameter recipient'), /could not deliver/)
  assert.equal(R.igSendError('(#10) To use Human Agent this app must be reviewed'), R.IG_WINDOW_CLOSED)
  const other = R.igSendError('(#2018001) Something odd (fbtrace_id: AbC123)')
  assert.equal(other, 'Instagram did not send it: Something odd')
  assert.equal(R.igSendError(''), 'Instagram did not send it. Please try again.')
})

test("The same Instagram message saved twice at once: one row stays (the smallest id), from either side", async () => {
  const db = salonDb({ messages: [
    { id: 'b-row', organization_id: ORG, conversation_id: 'c1', twilio_message_sid: 'IG_m9', body: 'Yes' },
    { id: 'a-row', organization_id: ORG, conversation_id: 'c1', twilio_message_sid: 'IG_m9', body: 'Yes' },
  ] })
  assert.equal(await S.keepFirstCopy(db, ORG, 'IG_m9', 'b-row'), 'a-row')
  assert.deepEqual(db.tables.messages.map((m) => m.id), ['a-row'])
  assert.equal(await S.keepFirstCopy(db, ORG, 'IG_m9', 'a-row'), 'a-row', 'the keeper keeps itself')
  assert.equal(await S.keepFirstCopy(db, ORG, null, 'x'), 'x', 'no Instagram id: nothing to compare')
})

test('An incoming DM whose copy was saved a moment earlier is not counted twice', async () => {
  const account = { id: 'a1', organization_id: ORG, ig_user_id: IG, access_token: 'BISU' }
  const db = salonDb({ instagram_accounts: [account], contacts: [], conversations: [], messages: [] })
  const { fetcher } = graph([['/901?', { name: 'Ravi', username: 'ravik' }]])
  const m = { kind: 'message', accountId: IG, senderId: '901', mid: 'm7', text: 'Hi', attachments: [], timestamp: Date.now() - 1000, echo: false, replyTo: null }
  const first = await S.saveIncomingDm(db, account, m, fetcher)
  // The other delivery got past the "already saved?" check at the same moment and saved its copy: it must step aside
  db.tables.messages.push({ ...first.message, id: 'zzzz-later-copy' })
  assert.equal(await S.keepFirstCopy(db, ORG, 'IG_m7', 'zzzz-later-copy'), String(first.message.id))
  assert.equal(db.tables.messages.filter((x) => x.twilio_message_sid === 'IG_m7').length, 1)
})

test('Connect says which account was connected when Instagram shared more than one', async () => {
  process.env.META_APP_ID = 'app1'; process.env.META_APP_SECRET = 'sec'
  const db = salonDb({ instagram_accounts: [] })
  const { fetcher } = graph([
    ['/oauth/access_token', { access_token: 'BISU', token_type: 'bearer' }],
    ['/me/assigned_instagram_accounts', { data: [{ id: IG, username: 'ashasilks' }, { id: '178', username: 'ashasarees' }] }],
    ['/me?', { client_business_id: 'biz1' }],
    [`/${IG}/subscribed_apps`, { success: true }],
    [`/${IG}?`, { id: IG, username: 'ashasilks', name: 'Asha Silks' }],
  ])
  const res = await S.connectInstagram(db, ORG, { code: 'abcdefghijkl' }, fetcher)
  assert.equal(res.account.username, 'ashasilks')
  assert.equal(res.account.name, 'Asha Silks')
  assert.deepEqual(res.alsoShared, ['ashasarees'])
})

test('New DMs are checked every minute without every other check being skipped', () => {
  assert.ok(R.SYNC_GAP_MS <= 50_000, 'the gap is under the inbox\'s one-minute check')
  const at = Date.now()
  const state = R.readSyncState({ dmsAt: new Date(at - 57_000).toISOString() })
  assert.equal(R.syncAllowed(state, 'dms', at).ok, true, 'a check 57 s after the last one runs')
})

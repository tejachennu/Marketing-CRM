require('./register-typescript.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')

const F = require('../lib/chat-files.ts')

// Files customers send on WhatsApp are kept as real files, not base64 inside the message (fixes all, 1 Dec 2026)

const ORG = 'c0ffee00-0000-4000-8000-0000000000cc'

function fakeStorage({ refuse = false } = {}) {
  const saved = []
  return {
    saved,
    storage: {
      from: (bucket) => ({
        upload: async (path, bytes, options) => {
          if (refuse) return { error: { message: 'Bucket not found' } }
          saved.push({ bucket, path, size: bytes.length, options })
          return { error: null }
        },
        getPublicUrl: (path) => ({ data: { publicUrl: `https://files.example/${bucket}/${path}` } }),
      }),
    },
  }
}

test('endings from the file type', () => {
  assert.equal(F.fileEnding('image/jpeg'), 'jpg')
  assert.equal(F.fileEnding('audio/ogg; codecs=opus'), 'ogg')
  assert.equal(F.fileEnding('application/pdf'), 'pdf')
  assert.equal(F.fileEnding('application/vnd.openxmlformats-officedocument.wordprocessingml.document'), 'docx')
  assert.equal(F.fileEnding('video/mp4'), 'mp4')
  assert.equal(F.fileEnding(''), 'bin')
  assert.equal(F.fileEnding(null), 'bin')
})

test('saved under whatsapp/<workspace>/ by the media id; the same id is the same file', async () => {
  const db = fakeStorage()
  const url = await F.keepChatFile(db, ORG, 'wamid-media-1', Buffer.from('photo bytes'), 'image/jpeg')
  assert.match(url, new RegExp(`^https://files\\.example/media-attachments/whatsapp/${ORG}/[0-9a-f]{24}\\.jpg$`))
  assert.equal(db.saved[0].options.contentType, 'image/jpeg')
  assert.equal(db.saved[0].options.upsert, true)
  const again = await F.keepChatFile(db, ORG, 'wamid-media-1', Buffer.from('photo bytes'), 'image/jpeg')
  assert.equal(again, url, 'a webhook sent twice writes the same file')
  assert.notEqual(F.chatFilePath(ORG, 'other', 'image/jpeg'), F.chatFilePath(ORG, 'wamid-media-1', 'image/jpeg'))
})

test('no storage, a refusal, an empty or too-big file: null (the webhook keeps the data link)', async () => {
  assert.equal(await F.keepChatFile(fakeStorage({ refuse: true }), ORG, 'm', Buffer.from('x'), 'image/png'), null)
  assert.equal(await F.keepChatFile({}, ORG, 'm', Buffer.from('x'), 'image/png'), null)
  assert.equal(await F.keepChatFile(fakeStorage(), ORG, 'm', Buffer.alloc(0), 'image/png'), null)
  const big = { length: F.MAX_CHAT_FILE + 1 }
  assert.equal(await F.keepChatFile(fakeStorage(), ORG, 'm', big, 'video/mp4'), null)
  const throwing = { storage: { from: () => { throw new Error('boom') } } }
  assert.equal(await F.keepChatFile(throwing, ORG, 'm', Buffer.from('x'), 'image/png'), null)
})

test('the webhook saves to storage first and keeps the data link only as a fallback', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'app/api/webhooks/facebook/[orgIdAndSlug]/route.ts'), 'utf8')
  const keep = src.indexOf('keepChatFile(keep.db')
  const data = src.indexOf("const dataUrl = `data:")
  assert.ok(keep > 0 && data > keep, 'storage is tried before the data link')
  assert.match(src, /downloadFacebookMedia\([\s\S]*?\{ db: supabase, organizationId: orgId \}/)
})

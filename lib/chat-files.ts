/**
 * Files customers send on WhatsApp (photos, voice notes, PDFs…), kept as real files in the public
 * `media-attachments` bucket under whatsapp/<workspace>/ instead of inside the message as a base64 "data:" link
 * (a 3 MB photo made a 4 MB message row, slowed every chat list and the app's offline copy).
 * The name comes from Meta's media id, so a webhook delivered twice writes the same file once.
 * When storage is not there or refuses, the caller falls back to the data link (nothing is lost).
 */

import { createHash } from 'crypto'

const BUCKET = 'media-attachments'
/** WhatsApp's own largest file is 100 MB (documents); the bucket takes up to this much from us. */
export const MAX_CHAT_FILE = 50 * 1024 * 1024

const ENDINGS: Array<[RegExp, string]> = [
  [/image\/jpe?g/, 'jpg'], [/image\/png/, 'png'], [/image\/gif/, 'gif'], [/image\/webp/, 'webp'],
  [/audio\/(x-)?ogg|audio\/opus/, 'ogg'], [/audio\/(mpeg|mp3)/, 'mp3'], [/audio\/(x-)?wav/, 'wav'], [/audio\/aac/, 'aac'],
  [/audio\/amr/, 'amr'], [/audio\/mp4/, 'm4a'], [/video\/mp4/, 'mp4'], [/video\/webm/, 'webm'], [/video\/3gpp/, '3gp'],
  [/application\/pdf/, 'pdf'], [/application\/msword/, 'doc'], [/wordprocessingml/, 'docx'], [/application\/vnd\.ms-excel/, 'xls'],
  [/spreadsheetml/, 'xlsx'], [/text\/csv/, 'csv'], [/text\/plain/, 'txt'],
]

/** "image/jpeg" → "jpg"; unknown types → "bin". */
export function fileEnding(contentType: string | null | undefined): string {
  const type = String(contentType || '').toLowerCase()
  for (const [match, ending] of ENDINGS) if (match.test(type)) return ending
  return 'bin'
}

/** whatsapp/<workspace>/<24 hex of the media id>.<ending> */
export function chatFilePath(organizationId: string, key: string, contentType: string | null | undefined): string {
  return `whatsapp/${organizationId}/${createHash('sha1').update(String(key)).digest('hex').slice(0, 24)}.${fileEnding(contentType)}`
}

/** Save the file and return its public link, or null when it could not be saved (too big, no storage, refused). */
export async function keepChatFile(db: any, organizationId: string, key: string, bytes: Buffer, contentType: string | null | undefined): Promise<string | null> {
  try {
    if (!db?.storage || !organizationId || !key || !bytes?.length || bytes.length > MAX_CHAT_FILE) return null
    const path = chatFilePath(organizationId, key, contentType)
    const { error } = await db.storage.from(BUCKET).upload(path, bytes, { contentType: contentType || 'application/octet-stream', upsert: true })
    if (error) return null
    return db.storage.from(BUCKET).getPublicUrl(path)?.data?.publicUrl || null
  } catch {
    return null
  }
}

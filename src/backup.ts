// One locked file with every record and every scanned ID, for another disk or another computer.
// It is encrypted with the owner's password, because it holds guests' details.

import { recordsProblem } from './checkRecords.ts'
import { withNewFields } from './data.ts'
import type { Data } from './types.ts'

type Image = { key: string; image: Blob }
type Backup = { app: 'resort-backup'; version: 1; salt: string; iv: string; locked: string }

const wrongFile = 'This is not a backup file from this app'

const toText = (bytes: Uint8Array): string => {
  let text = ''
  // In pieces: a whole file at once is too many arguments for one call
  for (let i = 0; i < bytes.length; i += 32_768) text += String.fromCharCode(...bytes.subarray(i, i + 32_768))
  return btoa(text)
}
const toBytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

async function keyFrom(password: string, salt: Uint8Array<ArrayBuffer>) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function lockBackup(data: Data, images: Image[], password: string): Promise<string> {
  const pictures = await Promise.all(
    images.map(async ({ key, image }) => ({ key, type: image.type, bytes: toText(new Uint8Array(await image.arrayBuffer())) })),
  )
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const plain = new TextEncoder().encode(JSON.stringify({ data, pictures }))
  const locked = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(password, salt), plain)
  const file: Backup = { app: 'resort-backup', version: 1, salt: toText(salt), iv: toText(iv), locked: toText(new Uint8Array(locked)) }
  return JSON.stringify(file)
}

const notComplete = 'This backup is not complete, so it was not used'

/** Throws an Error with a sentence to show when the file or the password is wrong. */
export async function openBackup(text: string, password: string): Promise<{ data: Data; images: Image[] }> {
  let file: Backup
  try {
    file = JSON.parse(text)
  } catch {
    throw new Error(wrongFile)
  }
  if (file?.app !== 'resort-backup' || file.version !== 1) throw new Error(wrongFile)
  let plain: ArrayBuffer
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: toBytes(file.iv) }, await keyFrom(password, toBytes(file.salt)), toBytes(file.locked))
  } catch {
    throw new Error('The password is wrong, or the file is damaged')
  }
  // The file opened with the password, but what is inside is looked over like any other records: a file can be made
  // by hand, and one from a faulty computer can hold anything.
  let data: Data
  let images: Image[]
  try {
    const inside = JSON.parse(new TextDecoder().decode(plain)) as { data: Data; pictures: { key: string; type: string; bytes: string }[] }
    data = withNewFields(inside.data)
    images = inside.pictures.map(({ key, type, bytes }) => ({ key: String(key), image: new Blob([toBytes(bytes)], { type: String(type) }) }))
  } catch {
    throw new Error(notComplete)
  }
  const problem = recordsProblem(data)
  if (problem) throw new Error(`${notComplete}. ${problem}`)
  return { data, images }
}

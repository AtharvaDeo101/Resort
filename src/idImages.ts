// The scanned pictures. They are too big for the storage used by the records, so they have their own.
// They are kept where the records are: in the shared database's private storage, or in this browser on this computer.

import { downloadScan, downloadScans, isShared, removeScans, scanKeys, uploadScans } from './cloud.ts'

const STORE = 'pages'

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('sagar-id-scans', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** Resolves only once the browser has really stored or removed everything. */
async function change(work: (store: IDBObjectStore) => void): Promise<void> {
  const db = await database()
  try {
    await new Promise<void>((resolve, reject) => {
      const action = db.transaction(STORE, 'readwrite')
      action.oncomplete = () => resolve()
      action.onabort = () => reject(action.error)
      work(action.objectStore(STORE))
    })
  } finally {
    db.close()
  }
}

/** Fails unless every one is stored. */
export async function saveImages(images: { key: string; image: Blob }[]): Promise<void> {
  if (isShared) await uploadScans(images)
  else await change((store) => images.forEach(({ key, image }) => store.put(image, key)))
}

export const removeImages = (keys: string[]): Promise<void> =>
  isShared ? removeScans(keys) : change((store) => keys.forEach((key) => store.delete(key)))

export const imageKeys = async (): Promise<string[]> => (isShared ? scanKeys() : (await allImages()).map((i) => i.key))

/** For a backup, and for putting one back. */
export async function allImages(): Promise<{ key: string; image: Blob }[]> {
  if (isShared) return downloadScans(await scanKeys())
  const db = await database()
  try {
    return await new Promise((resolve, reject) => {
      const images: { key: string; image: Blob }[] = []
      const request = db.transaction(STORE).objectStore(STORE).openCursor()
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return resolve(images)
        images.push({ key: String(cursor.key), image: cursor.value })
        cursor.continue()
      }
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

export async function loadImage(key: string): Promise<Blob | undefined> {
  if (isShared) return downloadScan(key)
  const db = await database()
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE).objectStore(STORE).get(key)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

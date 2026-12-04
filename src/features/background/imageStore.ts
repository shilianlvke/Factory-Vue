/* 背景图片仓库：缩略图进偏好，原图 Blob 进 IndexedDB。 */

import type { BackgroundRecentItem } from './schema'

const DB_NAME = 'factory-vue-background'
const DB_VERSION = 1
const STORE_NAME = 'images'
const THUMB_W = 160
const THUMB_H = 90

interface ImageRecord {
  id: string
  name: string
  blob: Blob
  thumb: string
  width: number
  height: number
  createdAt: number
}

const memory = new Map<string, ImageRecord>()
const objectUrls = new Map<string, string>()
let dbPromise: Promise<IDBDatabase | null> | null = null

const uid = (): string => {
  const c = globalThis.crypto
  return c?.randomUUID ? c.randomUUID() : `bg-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IDB_UNAVAILABLE'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error || new Error('IDB_OPEN_FAILED'))
  }).catch(() => null)
  return dbPromise
}

async function idbGet(id: string): Promise<ImageRecord | null> {
  const db = await openDb()
  if (!db) return memory.get(id) || null
  return new Promise(resolve => {
    const tx = db.transaction(STORE_NAME, 'readonly')
    const req = tx.objectStore(STORE_NAME).get(id)
    req.onsuccess = () => resolve((req.result as ImageRecord) || null)
    req.onerror = () => resolve(null)
  })
}

async function idbPut(record: ImageRecord): Promise<ImageRecord> {
  const db = await openDb()
  if (!db) {
    memory.set(record.id, record)
    return record
  }
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).put(record)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error || new Error('IDB_WRITE_FAILED'))
  })
  return record
}

async function idbDelete(id: string): Promise<void> {
  const db = await openDb()
  if (!db) {
    memory.delete(id)
    return
  }
  await new Promise<void>(resolve => {
    const tx = db.transaction(STORE_NAME, 'readwrite')
    tx.objectStore(STORE_NAME).delete(id)
    tx.oncomplete = () => resolve()
    tx.onerror = () => resolve()
  })
}

function drawThumb(source: ImageBitmap | HTMLImageElement): string {
  const canvas = document.createElement('canvas')
  canvas.width = THUMB_W
  canvas.height = THUMB_H
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  ctx.fillStyle = '#171d25'
  ctx.fillRect(0, 0, THUMB_W, THUMB_H)
  const sw = source instanceof HTMLImageElement ? source.naturalWidth : source.width
  const sh = source instanceof HTMLImageElement ? source.naturalHeight : source.height
  if (sw > 0 && sh > 0) {
    const scale = Math.max(THUMB_W / sw, THUMB_H / sh)
    const dw = sw * scale
    const dh = sh * scale
    ctx.drawImage(source, (THUMB_W - dw) / 2, (THUMB_H - dh) / 2, dw, dh)
  }
  return canvas.toDataURL('image/jpeg', 0.72)
}

async function loadBitmap(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file)
    } catch {
      /* 回退到 Image */
    }
  }
  const url = URL.createObjectURL(file)
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'))
      el.src = url
    })
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}

export async function storeImageFile(file: File): Promise<BackgroundRecentItem> {
  if (!file || !/^image\//i.test(file.type || '')) throw new Error('IMAGE_TYPE_INVALID')
  const bitmap = await loadBitmap(file)
  const thumb = drawThumb(bitmap)
  const record: ImageRecord = {
    id: uid(),
    name: file.name || 'image',
    blob: file,
    thumb,
    width: bitmap instanceof HTMLImageElement ? bitmap.naturalWidth : bitmap.width,
    height: bitmap instanceof HTMLImageElement ? bitmap.naturalHeight : bitmap.height,
    createdAt: Date.now()
  }
  if (!(bitmap instanceof HTMLImageElement) && typeof bitmap.close === 'function') bitmap.close()
  await idbPut(record)
  return { id: record.id, name: record.name, thumb }
}

export async function getImageUrl(id: string): Promise<string> {
  if (!id) return ''
  const cached = objectUrls.get(id)
  if (cached) return cached
  const record = await idbGet(id)
  if (!record?.blob) return ''
  const url = URL.createObjectURL(record.blob)
  objectUrls.set(id, url)
  return url
}

export async function deleteImage(id: string): Promise<void> {
  if (!id) return
  const url = objectUrls.get(id)
  if (url) {
    URL.revokeObjectURL(url)
    objectUrls.delete(id)
  }
  await idbDelete(id)
}

/** 删除给定 id 之外的图片，返回实际删除数量。 */
export async function garbageCollectImages(keepIds: string[]): Promise<number> {
  const keep = new Set(keepIds.filter(Boolean))
  const db = await openDb()
  const all = new Set<string>(memory.keys())
  if (db) {
    await new Promise<void>(resolve => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).getAllKeys()
      req.onsuccess = () => {
        ;(req.result as IDBValidKey[]).forEach(key => all.add(String(key)))
        resolve()
      }
      req.onerror = () => resolve()
    })
  }
  let removed = 0
  for (const id of all) {
    if (keep.has(id)) continue
    await deleteImage(id)
    removed += 1
  }
  return removed
}

export function revokeImageUrls(): void {
  objectUrls.forEach(url => URL.revokeObjectURL(url))
  objectUrls.clear()
}

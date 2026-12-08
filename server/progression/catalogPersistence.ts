import { mkdir, open, readFile, rename, readdir, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
import { sha256Hex } from '@/core/sha256'

export const ensureDir = async (dir: string): Promise<void> => {
  await mkdir(dir, { recursive: true })
}

/** 时间戳文件名：20261208T104500Z，便于人工排序 */
export const timestampId = (date = new Date()): string =>
  date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')

export const readJson = async <T>(file: string): Promise<T> => {
  const raw = await readFile(file, 'utf8')
  return JSON.parse(raw) as T
}

export const readJsonIfExists = async <T>(file: string): Promise<T | null> => {
  try {
    return await readJson<T>(file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

/**
 * tmp + fsync + rename 原子写。
 *
 * 与 adminConfigHistory 的做法一致：先写同目录临时文件，落盘后再 rename；
 * 目录 fsync 失败在部分平台不支持，因此只尽力而为，不让发布因目录 fsync 失败而回滚。
 */
export const atomicWriteJson = async (file: string, payload: unknown): Promise<void> => {
  await ensureDir(path.dirname(file))
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const body = `${JSON.stringify(payload, null, 2)}\n`
  const handle = await open(tmp, 'w')
  try {
    await handle.writeFile(body, 'utf8')
    await handle.sync()
  } finally {
    await handle.close()
  }
  await rename(tmp, file)
}

export const hashText = (text: string): string => sha256Hex(text)

export const cloneJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

export interface FileInfo {
  name: string
  size: number
  mtimeMs: number
}

export const listFiles = async (dir: string, extension = '.json'): Promise<FileInfo[]> => {
  let names: string[]
  try {
    names = await readdir(dir)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  const files: FileInfo[] = []
  for (const name of names) {
    if (!name.endsWith(extension)) continue
    try {
      const info = await stat(path.join(dir, name))
      if (info.isFile()) files.push({ name, size: info.size, mtimeMs: info.mtimeMs })
    } catch {
      // 文件可能在扫描时被清理；忽略单条竞态
    }
  }
  return files.sort((a, b) => b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name))
}

export const removeFile = async (file: string): Promise<void> => {
  try {
    await unlink(file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

/** 只接受安全 id，避免备份 id 被拼进路径 */
export const safeFileId = (value: string): string => {
  if (!/^[A-Za-z0-9._-]{1,180}$/.test(value)) throw new Error('invalid_file_id')
  return value
}

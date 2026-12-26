/**
 * 題庫語音包管理與播放
 *
 * 每個標準題庫對應一個靜態二進位語音包（/audio/<subjectId>.<hash>.pack），
 * 格式為：[4 bytes big-endian headerLen][UTF-8 JSON header][串接的題目音訊資料]。
 *
 * - 只在使用者開啟「朗讀題目」並實際進入該題庫時，於「正在準備」畫面串流下載並存入 IndexedDB。
 * - 下載完後直接用 Blob.slice() 取出單題音訊以原生 <audio> 播放，跨平台音質一致且離線可用。
 * - 關閉朗讀功能不會刪除已下載的語音包，由使用者在設定頁自行管理刪除。
 */

import { useSyncExternalStore } from 'react'
import { getSettings } from '@/data/settingsStore'
import { isShuffledOrder } from './option-order'

/** 目前前端支援的語音包格式版本（v2 拆分為題幹與各選項，支援隨機排列選項）。 */
export const AUDIO_PACK_FORMAT_VERSION = 2

export interface AudioPackManifestEntry {
  file: string
  hash: string
  bytes: number
  count: number
}

export interface AudioPackManifest {
  version: number
  voice: string
  mime: string
  packs: Record<string, AudioPackManifestEntry>
}

export interface AudioPackHeader {
  version?: number
  mime: string
  // 片段鍵 -> [在音訊資料區的起始位元組偏移, 長度]
  // v1：題號（整題單一音檔）；v2：__letter:0..n、<id>:q、<id>:o0..n
  entries: Record<string, [number, number]>
}

export interface StoredAudioPack {
  subjectId: string
  version?: number
  hash: string
  mime: string
  bytes: number
  count: number
  updatedAt: number
  entries: Record<string, [number, number]>
  blob: Blob
}

export interface DownloadedAudioPackInfo {
  subjectId: string
  version: number
  hash: string
  bytes: number
  count: number
  updatedAt: number
}

export interface DownloadProgress {
  loadedBytes: number
  totalBytes: number
  percent: number
}

export interface PlayAudioPackOptions {
  optionOrder?: readonly number[]
  onStart?: () => void
  onEnd?: () => void
  onError?: () => void
}

export interface PackClipStep {
  key: string
  pauseBeforeMs: number
}

const DB_NAME = 'practions_audio_packs_v1'
const STORE_NAME = 'packs'
const AUDIO_BASE_PATH = '/audio'

// IndexedDB 開啟 promise 快取
let dbPromise: Promise<IDBDatabase> | null = null
// 供設定頁即時訂閱已下載清單
let packListCache: DownloadedAudioPackInfo[] = []
let packListLoaded = false
const packListeners = new Set<() => void>()

// 記憶體快取已讀取的語音包，避免同場測驗反覆開 IndexedDB
const loadedPacks = new Map<string, StoredAudioPack>()

// 共用單一 <audio> 元素，讓 iOS Safari 在首次互動解鎖後可延續到自動朗讀
let sharedAudio: HTMLAudioElement | null = null
let activeObjectUrl: string | null = null
let activePlayToken = 0
let sequenceTimer: ReturnType<typeof setTimeout> | null = null
let audioPrimed = false

function clearSequenceTimer(): void {
  if (sequenceTimer !== null) {
    clearTimeout(sequenceTimer)
    sequenceTimer = null
  }
}

// 靜音 WAV（44 bytes，極短空白），用於使用者第一次點擊時解鎖 iOS 媒體播放權限
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA'

function getSharedAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null
  if (!sharedAudio) {
    sharedAudio = new Audio()
    sharedAudio.preload = 'auto'
  }
  return sharedAudio
}

/**
 * 在使用者互動事件中解鎖共用 <audio> 的播放權限，讓 iOS Safari 之後的非同步自動朗讀也能出聲。
 * 不再於全站全域監聽點擊，避免一般瀏覽或切換頁面時播靜音音檔而暫停系統正在播放的媒體。
 */
export function primeAudioPackPlayback(): void {
  if (audioPrimed) return
  const audio = getSharedAudio()
  if (!audio) return
  audioPrimed = true
  // 若目前已在播放題目音訊，不動它
  if (!audio.paused && activeObjectUrl) return
  audio.src = SILENT_WAV_DATA_URI
  audio.volume = 0
  const promise = audio.play()
  if (promise && typeof promise.then === 'function') {
    promise
      .then(() => {
        if (!activeObjectUrl) {
          audio.pause()
          audio.volume = 1
        }
      })
      .catch(() => {
        audio.volume = 1
        audioPrimed = false
      })
  } else {
    audio.volume = 1
  }
}

/** 該科目語音包是否已載入記憶體快取（可同步判斷是否走語音包播放）。 */
export function hasCachedAudioPack(subjectId: string): boolean {
  return loadedPacks.has(subjectId)
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) audioPrimed = false
  })
}

function emitPackList(): void {
  packListeners.forEach((listener) => listener())
}

function setPackListCache(next: DownloadedAudioPackInfo[]): void {
  packListCache = [...next].sort((a, b) => b.updatedAt - a.updatedAt)
  packListLoaded = true
  emitPackList()
}

function isIndexedDBAvailable(): boolean {
  return typeof indexedDB !== 'undefined'
}

function openDB(): Promise<IDBDatabase> {
  if (!isIndexedDBAvailable()) {
    return Promise.reject(new Error('IndexedDB unavailable'))
  }
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'subjectId' })
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => {
        dbPromise = null
        reject(request.error ?? new Error('無法開啟語音包資料庫'))
      }
    })
  }
  return dbPromise
}

function reqToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB 錯誤'))
  })
}

/** 解析二進位 .pack 檔案，拆出 JSON 索引與音訊資料 Blob。 */
export function parseAudioPackBuffer(buffer: ArrayBuffer): {
  header: AudioPackHeader
  payloadBlob: Blob
} {
  if (buffer.byteLength < 4) {
    throw new Error('語音包檔案毀損（檔頭不足）')
  }
  const view = new DataView(buffer)
  const headerLen = view.getUint32(0, false)
  if (headerLen === 0 || 4 + headerLen > buffer.byteLength) {
    throw new Error('語音包檔案毀損（索引長度異常）')
  }
  const headerBytes = new Uint8Array(buffer, 4, headerLen)
  const header = JSON.parse(
    new TextDecoder().decode(headerBytes),
  ) as AudioPackHeader
  if (!header?.mime || !header?.entries || typeof header.entries !== 'object') {
    throw new Error('語音包檔案毀損（索引格式錯誤）')
  }
  const payloadBlob = new Blob([buffer.slice(4 + headerLen)], {
    type: header.mime,
  })
  return { header, payloadBlob }
}

/** 格式化位元組數（例如 4.2 MB、820 KB）。 */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

async function readPackFromDB(
  subjectId: string,
): Promise<StoredAudioPack | null> {
  const cached = loadedPacks.get(subjectId)
  if (cached) return cached
  if (!isIndexedDBAvailable()) return null
  try {
    const db = await openDB()
    const tx = db.transaction(STORE_NAME, 'readonly')
    const record = (await reqToPromise(
      tx.objectStore(STORE_NAME).get(subjectId),
    )) as StoredAudioPack | undefined
    if (record) loadedPacks.set(subjectId, record)
    return record ?? null
  } catch (error) {
    console.warn('[audio-pack] 讀取 IndexedDB 失敗：', error)
    return null
  }
}

/** 推斷已存語音包的格式版本（兼容在 v4.1 PWA 尚未更新前就先下載到 v2 檔案、未寫入 version 欄位的情況）。 */
export function inferPackVersion(
  pack: Pick<StoredAudioPack, 'version' | 'entries'>,
): number {
  if (typeof pack.version === 'number') return pack.version
  const keys = Object.keys(pack.entries ?? {})
  if (keys.some((k) => k.endsWith(':q') || k.startsWith('__letter:'))) return 2
  return 1
}

async function writePackToDB(record: StoredAudioPack): Promise<void> {
  const db = await openDB()
  const tx = db.transaction(STORE_NAME, 'readwrite')
  await reqToPromise(tx.objectStore(STORE_NAME).put(record))
  loadedPacks.set(record.subjectId, record)
  const next = packListCache.filter((p) => p.subjectId !== record.subjectId)
  next.push({
    subjectId: record.subjectId,
    version: inferPackVersion(record),
    hash: record.hash,
    bytes: record.bytes,
    count: record.count,
    updatedAt: record.updatedAt,
  })
  setPackListCache(next)
}

/** 重新從 IndexedDB 載入所有已下載語音包的摘要資訊。 */
export async function refreshDownloadedAudioPacks(): Promise<
  DownloadedAudioPackInfo[]
> {
  if (!isIndexedDBAvailable()) {
    setPackListCache([])
    return []
  }
  try {
    const db = await openDB()
    const tx = db.transaction(STORE_NAME, 'readonly')
    const records = (await reqToPromise(
      tx.objectStore(STORE_NAME).getAll(),
    )) as StoredAudioPack[]
    const infos = records.map((record) => ({
      subjectId: record.subjectId,
      version: inferPackVersion(record),
      hash: record.hash,
      bytes: record.bytes,
      count: record.count,
      updatedAt: record.updatedAt,
    }))
    setPackListCache(infos)
    return packListCache
  } catch (error) {
    console.warn('[audio-pack] 讀取清單失敗：', error)
    setPackListCache([])
    return []
  }
}

/** 刪除指定科目的已下載語音包。 */
export async function deleteAudioPack(subjectId: string): Promise<void> {
  loadedPacks.delete(subjectId)
  if (isIndexedDBAvailable()) {
    const db = await openDB()
    const tx = db.transaction(STORE_NAME, 'readwrite')
    await reqToPromise(tx.objectStore(STORE_NAME).delete(subjectId))
  }
  setPackListCache(packListCache.filter((p) => p.subjectId !== subjectId))
}

/** 刪除所有已下載的語音包。 */
export async function deleteAllAudioPacks(): Promise<void> {
  loadedPacks.clear()
  if (isIndexedDBAvailable()) {
    const db = await openDB()
    const tx = db.transaction(STORE_NAME, 'readwrite')
    await reqToPromise(tx.objectStore(STORE_NAME).clear())
  }
  setPackListCache([])
}

function subscribePackList(listener: () => void): () => void {
  packListeners.add(listener)
  if (!packListLoaded && isIndexedDBAvailable()) {
    packListLoaded = true
    void refreshDownloadedAudioPacks()
  }
  return () => {
    packListeners.delete(listener)
  }
}

/** React hook：訂閱本機已下載的語音包清單（設定頁管理用）。 */
export function useDownloadedAudioPacks(): DownloadedAudioPackInfo[] {
  return useSyncExternalStore(subscribePackList, () => packListCache)
}

async function fetchManifest(
  signal?: AbortSignal,
): Promise<AudioPackManifest | null> {
  try {
    const res = await fetch(`${AUDIO_BASE_PATH}/manifest.json`, {
      cache: 'no-cache',
      signal,
    })
    if (!res.ok) return null
    const contentType = res.headers.get('content-type') ?? ''
    // Firebase Hosting SPA rewrite 找不到檔案時會回傳 index.html，須排除
    if (!contentType.includes('application/json')) return null
    return (await res.json()) as AudioPackManifest
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error
    return null
  }
}

export type EnsureAudioPackResult =
  | 'cached'
  | 'downloaded'
  | 'unavailable'
  | 'aborted'

/**
 * 確認指定題庫的語音包已在本機就緒；若尚未下載或有新版則串流下載並回報進度。
 * - 若離線但本機已有舊版，沿用本機版本。
 * - 若沒有該科語音包或下載失敗，回傳 'unavailable'，不阻擋使用者進入作答。
 */
export async function ensureSubjectAudioPack(
  subjectId: string,
  opts: {
    onDownloadStart?: (totalBytes: number, isUpgrade: boolean) => void
    onProgress?: (progress: DownloadProgress) => void
    signal?: AbortSignal
  } = {},
): Promise<EnsureAudioPackResult> {
  if (!isIndexedDBAvailable()) return 'unavailable'

  const existing = await readPackFromDB(subjectId)

  // 離線且本機已有語音包：直接使用，不發網路請求
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return existing ? 'cached' : 'unavailable'
  }

  let manifest: AudioPackManifest | null
  try {
    manifest = await fetchManifest(opts.signal)
  } catch (error) {
    if ((error as Error).name === 'AbortError') return 'aborted'
    return existing ? 'cached' : 'unavailable'
  }

  const entry = manifest?.packs?.[subjectId]
  if (!entry) {
    return existing ? 'cached' : 'unavailable'
  }

  const existingVersion = existing ? inferPackVersion(existing) : 0
  if (
    existing &&
    existing.hash === entry.hash &&
    existingVersion >= (manifest?.version ?? 1)
  ) {
    return 'cached'
  }

  opts.onDownloadStart?.(entry.bytes, Boolean(existing))
  opts.onProgress?.({ loadedBytes: 0, totalBytes: entry.bytes, percent: 0 })

  try {
    const res = await fetch(`${AUDIO_BASE_PATH}/${entry.file}`, {
      signal: opts.signal,
    })
    if (!res.ok) return existing ? 'cached' : 'unavailable'

    const contentLength =
      Number(res.headers.get('content-length')) || entry.bytes
    let buffer: ArrayBuffer

    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader()
      const chunks: Uint8Array[] = []
      let loaded = 0

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (value) {
          chunks.push(value)
          loaded += value.byteLength
          const total = Math.max(contentLength, loaded)
          opts.onProgress?.({
            loadedBytes: loaded,
            totalBytes: total,
            percent: Math.min(100, Math.round((loaded / total) * 100)),
          })
        }
      }

      const merged = new Uint8Array(loaded)
      let offset = 0
      for (const chunk of chunks) {
        merged.set(chunk, offset)
        offset += chunk.byteLength
      }
      buffer = merged.buffer
    } else {
      buffer = await res.arrayBuffer()
      opts.onProgress?.({
        loadedBytes: buffer.byteLength,
        totalBytes: buffer.byteLength,
        percent: 100,
      })
    }

    const { header, payloadBlob } = parseAudioPackBuffer(buffer)
    const record: StoredAudioPack = {
      subjectId,
      version: header.version ?? manifest?.version ?? 1,
      hash: entry.hash,
      mime: header.mime,
      bytes: buffer.byteLength,
      count: entry.count,
      updatedAt: Date.now(),
      entries: header.entries,
      blob: payloadBlob,
    }
    await writePackToDB(record)
    return 'downloaded'
  } catch (error) {
    if ((error as Error).name === 'AbortError') return 'aborted'
    console.warn('[audio-pack] 下載失敗：', error)
    return existing ? 'cached' : 'unavailable'
  }
}

function revokeActiveUrl(): void {
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl)
    activeObjectUrl = null
  }
}

/** 停止正在播放的語音包音訊。 */
export function cancelAudioPackPlayback(): void {
  clearSequenceTimer()
  activePlayToken++
  if (sharedAudio) {
    sharedAudio.onplay = null
    sharedAudio.onended = null
    sharedAudio.onerror = null
    sharedAudio.pause()
    sharedAudio.removeAttribute('src')
    sharedAudio.load()
  }
  revokeActiveUrl()
}

/** 播放單一語音檔（單字發音）。播放失敗或被瀏覽器阻擋時呼叫 onError，由呼叫端改用系統語音。 */
export function playAudioClip(
  clip: Blob,
  opts: Omit<PlayAudioPackOptions, 'optionOrder'>,
): void {
  cancelAudioPackPlayback()
  const audio = getSharedAudio()
  if (!audio) {
    opts.onError?.()
    return
  }
  const token = activePlayToken
  const finish = (done?: () => void): void => {
    if (token !== activePlayToken) return
    cancelAudioPackPlayback()
    done?.()
  }
  activeObjectUrl = URL.createObjectURL(clip)
  audio.volume = 1
  audio.src = activeObjectUrl
  const { speechRate } = getSettings()
  audio.defaultPlaybackRate = speechRate
  audio.playbackRate = speechRate
  audio.onplay = () => opts.onStart?.()
  audio.onended = () => finish(opts.onEnd)
  audio.onerror = () => finish(opts.onError)
  audio.play().catch(() => finish(opts.onError))
}

// 分段播放時的自然停頓（毫秒，播放時會依朗讀語速等比縮放）
const STEM_TO_OPTIONS_GAP_MS = 220
const LETTER_TO_TEXT_GAP_MS = 80
const BETWEEN_OPTIONS_GAP_MS = 180

/**
 * 依語音包版本與選項排列，組出這題要依序播放的片段清單：
 * - v2 分段語音包（含 `<id>:q`）：題幹 → A → 對應選項 → B → 對應選項…（支援任意 optionOrder）
 * - v1 舊版語音包（僅含 `<id>`）：未洗牌時播放原單一音檔；已洗牌時回傳 null 讓呼叫端退回瀏覽器語音，避免字母對不上
 */
export function resolvePackClipSequence(
  entries: Record<string, [number, number]>,
  questionId: string,
  optionOrder?: readonly number[],
): PackClipStep[] | null {
  const stemKey = `${questionId}:q`
  if (entries[stemKey]) {
    const queue: PackClipStep[] = [{ key: stemKey, pauseBeforeMs: 0 }]

    let order: readonly number[]
    if (optionOrder) {
      order = optionOrder
    } else {
      const prefix = `${questionId}:o`
      const indexes: number[] = []
      for (const k of Object.keys(entries)) {
        if (!k.startsWith(prefix)) continue
        const n = Number(k.slice(prefix.length))
        if (Number.isInteger(n) && n >= 0) indexes.push(n)
      }
      order = indexes.sort((a, b) => a - b)
    }

    let optionSpoken = 0
    order.forEach((origIdx, displayIdx) => {
      const optKey = `${questionId}:o${origIdx}`
      if (!entries[optKey]) return
      const gap =
        optionSpoken === 0 ? STEM_TO_OPTIONS_GAP_MS : BETWEEN_OPTIONS_GAP_MS
      const letterKey = `__letter:${displayIdx}`
      if (entries[letterKey]) {
        queue.push({ key: letterKey, pauseBeforeMs: gap })
        queue.push({ key: optKey, pauseBeforeMs: LETTER_TO_TEXT_GAP_MS })
      } else {
        queue.push({ key: optKey, pauseBeforeMs: gap })
      }
      optionSpoken++
    })

    return queue
  }

  // 舊版 v1 語音包：已洗牌時絕不播放錯誤字母順序
  if (entries[questionId]) {
    if (isShuffledOrder(optionOrder)) return null
    return [{ key: questionId, pauseBeforeMs: 0 }]
  }

  return null
}

/**
 * 嘗試從本機語音包播放指定題目（支援 v2 分段隨機順序與 v1 舊版相容）。
 * 若語音包已就緒並開始播放則回傳 true；若本機沒有可用音訊則回傳 false（由呼叫端改用瀏覽器語音備援）。
 */
export async function playQuestionFromAudioPack(
  subjectId: string,
  questionId: string,
  opts: PlayAudioPackOptions = {},
): Promise<boolean> {
  const audio = getSharedAudio()
  if (!audio) return false

  clearSequenceTimer()
  const token = ++activePlayToken
  const pack = await readPackFromDB(subjectId)
  // 等待 IndexedDB 期間已被取消或換播其他題
  if (token !== activePlayToken) return true
  if (!pack) return false

  const queue = resolvePackClipSequence(
    pack.entries,
    questionId,
    opts.optionOrder,
  )
  if (!queue || queue.length === 0) return false

  // 驗證所有片段區間都合法
  for (const step of queue) {
    const span = pack.entries[step.key]
    if (!span) return false
    const [offset, length] = span
    if (length <= 0 || offset + length > pack.blob.size) return false
  }

  // 先清掉前一次的播放狀態
  audio.onplay = null
  audio.onended = null
  audio.onerror = null
  audio.pause()
  revokeActiveUrl()

  let started = false

  const finish = (kind: 'end' | 'error') => {
    if (token !== activePlayToken) return
    clearSequenceTimer()
    audio.onplay = null
    audio.onended = null
    audio.onerror = null
    revokeActiveUrl()
    if (kind === 'end') opts.onEnd?.()
    else opts.onError?.()
  }

  const playStep = async (index: number): Promise<boolean> => {
    if (token !== activePlayToken) return true
    const step = queue[index]
    const [offset, length] = pack.entries[step.key]
    const clip = pack.blob.slice(offset, offset + length, pack.mime)
    const url = URL.createObjectURL(clip)

    revokeActiveUrl()
    activeObjectUrl = url
    audio.volume = 1
    audio.src = url
    // 設定的朗讀語速（換 src 會重新載入並把 playbackRate 重設成 defaultPlaybackRate，兩個都要設）
    const speechRate = getSettings().speechRate
    audio.defaultPlaybackRate = speechRate
    audio.playbackRate = speechRate

    audio.onplay = () => {
      if (token === activePlayToken && !started) {
        started = true
        opts.onStart?.()
      }
    }
    audio.onended = () => {
      if (token !== activePlayToken) return
      if (index + 1 < queue.length) {
        const nextPause = queue[index + 1].pauseBeforeMs
        const delay =
          nextPause > 0
            ? Math.max(20, Math.round(nextPause / getSettings().speechRate))
            : 0
        if (delay > 0) {
          sequenceTimer = setTimeout(() => {
            sequenceTimer = null
            void playStep(index + 1)
          }, delay)
        } else {
          void playStep(index + 1)
        }
      } else {
        finish('end')
      }
    }
    audio.onerror = () => finish('error')

    try {
      await audio.play()
      return true
    } catch (error) {
      if (token !== activePlayToken) return true
      // 瀏覽器阻擋自動播放（NotAllowedError）：不算檔案壞掉，恢復按鈕待手動點擊即可
      if ((error as DOMException)?.name === 'NotAllowedError') {
        finish('end')
        return true
      }
      console.warn('[audio-pack] 播放失敗：', error)
      finish('error')
      return true
    }
  }

  return playStep(0)
}

/**
 * 單字語音檔的讀取：用到才下載，下載過的存在瀏覽器快取，離線也能播放。
 * 沒有語音檔的單字（少見的字、片語）由 tts.ts 改用系統語音。
 */
import { wordAudioPath } from './word-audio-path'

// 名稱不能用 practions- 開頭：Service Worker 更新時會刪除那些快取
const CACHE_NAME = 'word-audio-v1'
const TIMEOUT_MS = 2500

// 讀過的語音檔；null 表示確定沒有
const clips = new Map<string, Blob | null>()
const loading = new Map<string, Promise<Blob | null>>()

/** 已經讀進來的語音檔：null 表示沒有，undefined 表示還沒讀過。 */
export function cachedWordAudio(english: string): Blob | null | undefined {
  const path = wordAudioPath(english)
  return path ? clips.get(path) : null
}

async function fetchClip(path: string): Promise<Blob | null> {
  // 無痕模式等情況沒有快取可用，照樣從網路播放
  const cache = await globalThis.caches?.open(CACHE_NAME).catch(() => undefined)
  const saved = await cache?.match(path).catch(() => undefined)
  if (saved) return saved.blob()
  const response = await fetch(path, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  // Hosting 找不到檔案時會回傳首頁
  if (!response.headers.get('content-type')?.startsWith('audio/')) return null
  await cache?.put(path, response.clone()).catch(() => undefined)
  return response.blob()
}

/** 讀取單字的語音檔；沒有或讀取失敗時為 null（失敗的下次會再試）。 */
export function loadWordAudio(english: string): Promise<Blob | null> {
  const path = wordAudioPath(english)
  if (!path) return Promise.resolve(null)
  const known = clips.get(path)
  if (known !== undefined) return Promise.resolve(known)
  let task = loading.get(path)
  if (!task) {
    task = fetchClip(path)
      .then((clip) => {
        clips.set(path, clip)
        return clip
      })
      .catch(() => null)
      .finally(() => loading.delete(path))
    loading.set(path, task)
  }
  return task
}

/** 依序在背景先下載一批單字，之後離線也能播放。 */
export async function preloadWordAudio(
  words: string[],
  signal?: AbortSignal,
): Promise<void> {
  const queue = [...words]
  const work = async (): Promise<void> => {
    while (queue.length && !signal?.aborted) await loadWordAudio(queue.shift()!)
  }
  await Promise.all([work(), work(), work(), work()])
}

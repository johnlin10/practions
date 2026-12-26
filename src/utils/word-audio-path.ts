/**
 * 單字語音檔的路徑：App 播放時與 scripts/generate-word-audio.py 產生時共用同一個規則。
 * 沒有對應檔名（例如 C++、中文）時回傳 null，改用系統語音。
 */
export const WORD_AUDIO_DIR = '/audio/words-v1'

export function wordAudioPath(english: string): string | null {
  const text = english.normalize('NFKC').replace(/’/g, "'").trim()
  if (!/^[a-z0-9][a-z0-9 '\-.,/()&]*$/i.test(text)) return null
  const slug = text
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  // 縮寫的唸法跟同拼法的單字不同（IT、it）
  const caps = /[A-Z]{2}/.test(text) ? '_caps' : ''
  return `${WORD_AUDIO_DIR}/${slug}${caps}.m4a`
}

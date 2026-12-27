/**
 * 條款更新通知：LEGAL_UPDATED 改變後，舊使用者下次開啟時跳一次提示（只有「我知道了」）。
 * 新使用者第一次開啟不跳，直接記為已看過。需在 runMigrations 之前呼叫，
 * 才分得出是不是第一次開啟（runMigrations 會寫入 v2 → v3 遷移標記）。
 */
import { LEGAL_UPDATED } from './meta'
import { TRANSFER_V2_TO_V3_FLAG } from '@/data/migrations'
import { STORAGE_KEYS } from '@/types'
import { SETTINGS_STORAGE_KEY } from '@/types/settings'
import { readRaw, write } from '@/utils/storage'
import { showAlert } from '@/utils/dialog'

const LEGAL_SEEN_KEY = 'legalNoticeSeen'
// 開發模式的 StrictMode 會執行兩次 effect，避免排進兩個彈窗
let checked = false

export function showLegalNoticeOnce(): void {
  if (checked) return
  checked = true
  if (readRaw(LEGAL_SEEN_KEY) === JSON.stringify(LEGAL_UPDATED)) return
  const returning = [
    TRANSFER_V2_TO_V3_FLAG,
    STORAGE_KEYS.QUIZ_HISTORY,
    SETTINGS_STORAGE_KEY,
  ].some((key) => readRaw(key) !== null)
  const markSeen = () => write(LEGAL_SEEN_KEY, LEGAL_UPDATED)
  if (!returning) return markSeen()
  void showAlert(
    '新增自訂題庫的分享功能：\n\n您選擇分享題庫時，其他人會看到題庫內容與您的帳號暱稱；沒有分享的題庫與暱稱不會顯示給其他使用者。\n\n停止分享或刪除題庫後，已加入的人仍可使用最後發布的版本。分享的內容由分享者負責，不適當的內容會被移除。\n\n繼續使用 Practions 即表示您同意更新後的內容，完整條文可以在「設定」頁查看。',
    { title: '服務條款與隱私權政策已更新', confirmText: '我知道了' },
  ).then(markSeen)
}

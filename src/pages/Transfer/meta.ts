// 轉移教學頁的標題與描述：頁面元件與 vite.config.ts（產生靜態 HTML 給不跑 JS 的 bot）共用
export const TRANSFER_PATH = '/guide/transfer'
// 搬到使用指南前的網址：導向新網址，建置時也產生同樣的靜態 HTML 給連結預覽
export const TRANSFER_LEGACY_PATH = '/settings/transfer'
export const TRANSFER_TITLE = '如何轉移 Practions 測驗紀錄'
export const TRANSFER_DESCRIPTION =
  '換新手機時，把測驗紀錄從舊手機搬到新手機，iPhone 與 Android 都適用。'

// 從舊網址搬家的教學：舊網址（practions.web.app）停用後，只剩這篇的連結與匯出按鈕
export const MOVE_PATH = '/guide/move'
export const MOVE_TITLE = '從舊網址搬到 practions.app'
export const MOVE_DESCRIPTION =
  'Practions 的網址已改為 practions.app。教你把舊網址 practions.web.app 的測驗紀錄搬過來，iPhone 與 Android 都適用。'

/**
 * Practions 設定系統型別定義
 * 集中管理所有設定相關的資料結構和型別
 */

// PVQC 測驗設定介面
export interface PVQCSettings {
  // 預設題目數量（每個階段）
  defaultQuestionCount: number
  // 預設時間限制（每個階段，單位：分鐘）；自動建議開著時不用，改照題數估計
  defaultTimePerStage: number
  // 每個測驗時間依題數自動建議
  autoTime: boolean
}

// 主題：跟隨系統（自動模式），或手動指定淺色 / 深色
export type ThemeSetting = 'system' | 'light' | 'dark'

// 全站字體大小（輔助功能）：較小（87.5%）/ 預設（100%）/ 較大（125%）
export const FONT_SIZES = ['small', 'default', 'large'] as const
export type FontSizeSetting = (typeof FONT_SIZES)[number]

// 朗讀語速（倍率，1 為原本的語速）：PVQC 聽力、單字發音、朗讀題目與語音包共用
// 不再更慢：原本已經偏慢，再慢音質會變差
export const SPEECH_RATES = [0.75, 0.85, 1, 1.25, 1.5] as const
export type SpeechRate = (typeof SPEECH_RATES)[number]

// 題庫單字列表的檢視方式：遮住哪一邊、排序、分組
export const BANK_MASKS = ['none', 'chinese', 'english'] as const
export const BANK_SORTS = ['none', 'short', 'alphabet', 'random'] as const
export const BANK_GROUPS = ['none', 'twenty'] as const
// 一般題庫的選項：全部列出，或只列正確答案（點一下展開其他選項）
export const BANK_OPTIONS = ['all', 'answer'] as const
export type BankMask = (typeof BANK_MASKS)[number]
export type BankSort = (typeof BANK_SORTS)[number]
export type BankGroup = (typeof BANK_GROUPS)[number]
export type BankOptions = (typeof BANK_OPTIONS)[number]

// 聖誕彩蛋：雪量（五檔：微雪～暴雪）與風勢（五檔：無風～暴風）
export const SNOW_AMOUNTS = [
  'sparse',
  'light',
  'default',
  'heavy',
  'blizzard',
] as const
export const SNOW_WINDS = [
  'still',
  'calm',
  'breeze',
  'strong',
  'gale',
] as const
export type SnowAmount = (typeof SNOW_AMOUNTS)[number]
export type SnowWind = (typeof SNOW_WINDS)[number]

// 跨年煙火：規模（五檔）、施放量（五檔）、配色（四款）與造型（三款）
export const FIREWORK_SIZES = ['mini', 'small', 'default', 'grand', 'huge'] as const
export const FIREWORK_INTENSITIES = [
  'single',
  'light',
  'default',
  'lively',
  'festival',
] as const
export const FIREWORK_THEMES = [
  'champagne',
  'midnight',
  'crimson',
  'aurora',
] as const
export const FIREWORK_STYLES = [
  'mixed',
  'bloom',
  'starburst',
  'geometric',
] as const
export type FireworkSize = (typeof FIREWORK_SIZES)[number]
export type FireworkIntensity = (typeof FIREWORK_INTENSITIES)[number]
export type FireworkTheme = (typeof FIREWORK_THEMES)[number]
export type FireworkStyle = (typeof FIREWORK_STYLES)[number]

// 測驗頁的題數與時間：自動建議開著時時間跟著題數算，minutes 只在手動時使用
export interface QuizPlan {
  count: number
  autoTime: boolean
  minutes: number
  // 自訂單字題庫：要不要出聽力題與拼寫題，沒有設定時都出
  listening?: boolean
  spelling?: boolean
}

// 通用設定介面
export interface AppSettings {
  // PVQC 測驗設定
  pvqc: PVQCSettings
  // 主題
  theme: ThemeSetting
  // 錯題複習每次最多幾題
  reviewLimit: number
  // 測驗頁各題庫調整過的題數與時間；沒調整過的題庫用題庫預設
  quizPlans: Record<string, QuizPlan>
  // 隨手練每次幾題
  practiceLimit: number
  // 隨手練單字題庫時是否包含 Spelling（看中拼英）
  practiceSpelling: boolean
  // 單字練習每次幾個單字、其中最多幾個新單字
  wordLimit: number
  wordNewLimit: number
  // 隨手練手動選的題庫 ID；空字串表示還沒選過
  practiceSubject: string
  // 手動選題庫的時間（毫秒）：之後有作答就改用最後作答的題庫
  practiceSubjectAt: number
  // 作答設定：單選／多選題隨機排列選項順序
  shuffleOptions: boolean
  // 互動音效：錯題複習答對／答錯、完美作答時播放
  sound: boolean
  // 輔助功能：全站字體大小
  fontSize: FontSizeSetting
  // 輔助功能：作答時顯示朗讀按鈕，依序念出題目與選項
  readAloud: boolean
  // 輔助功能：開啟朗讀題目時，換題自動開始朗讀
  autoReadAloud: boolean
  // 朗讀語速倍率
  speechRate: SpeechRate
  // 題庫單字列表的檢視方式（所有單字題庫共用）
  bankMask: BankMask
  bankSort: BankSort
  bankGroup: BankGroup
  // 一般題庫的選項顯示方式（所有一般題庫共用）
  bankOptions: BankOptions
  // 有分類的題庫：依分類分成多個列表顯示（所有題庫共用）
  bankByCategory: boolean
  // 節日裝飾總開關（聖誕下雪、跨年倒數與煙火等共用，沿用原鍵名相容既有用戶設定）
  christmasSnow: boolean
  // 聖誕下雪的雪量與風勢（風越強雪越斜吹、帶陣風與略快飄動）
  snowAmount: SnowAmount
  snowWind: SnowWind
  // 跨年煙火的自訂設定
  fireworkSize: FireworkSize
  fireworkIntensity: FireworkIntensity
  fireworkTheme: FireworkTheme
  fireworkStyle: FireworkStyle
  fireworkAutoLaunch: boolean
  // 未來可以擴展更多設定分類
  // ui: UISettings
  // notifications: NotificationSettings
  // etc.
}

// 設定 Hook 的返回型別
export interface UseSettingsReturn {
  // 設定資料
  settings: AppSettings
  // 更新設定
  updateSettings: (newSettings: Partial<AppSettings>) => void
  // 重置為預設設定
  resetToDefaults: () => void
  // 檢查設定是否已修改
  isModified: boolean
}

// 預設設定值
export const DEFAULT_SETTINGS: AppSettings = {
  pvqc: {
    defaultQuestionCount: 50,
    defaultTimePerStage: 10,
    autoTime: true,
  },
  theme: 'system',
  reviewLimit: 15,
  quizPlans: {},
  practiceLimit: 20,
  practiceSpelling: false,
  wordLimit: 10,
  wordNewLimit: 5,
  practiceSubject: '',
  practiceSubjectAt: 0,
  shuffleOptions: true,
  sound: true,
  fontSize: 'default',
  readAloud: false,
  autoReadAloud: false,
  speechRate: 1,
  bankMask: 'none',
  bankSort: 'none',
  bankGroup: 'none',
  bankOptions: 'all',
  bankByCategory: false,
  christmasSnow: true,
  snowAmount: 'default',
  snowWind: 'still',
  fireworkSize: 'default',
  fireworkIntensity: 'default',
  fireworkTheme: 'champagne',
  fireworkStyle: 'mixed',
  fireworkAutoLaunch: false,
}

// 錯題複習每次題數可調整的範圍（含）與每次增減的量
export const REVIEW_LIMITS = { min: 5, max: 30, step: 5 }

// 隨手練每次題數可調整的範圍（含）與每次增減的量
export const PRACTICE_LIMITS = { min: 10, max: 50, step: 5 }

// 單字練習的選項：每次單字數、最多新單字
export const WORD_LIMITS = [5, 10, 15]
export const WORD_NEW_LIMITS = [0, 3, 5]

// PVQC 自訂測驗可調整的範圍（含）與每次增減的量（PVQC 測驗設定頁）
export const PVQC_LIMITS = {
  questionCount: { min: 5, max: 100, step: 5 },
  timePerStage: { min: 5, max: 30, step: 5 },
}

// 本地存儲鍵值
export const SETTINGS_STORAGE_KEY = 'practions_settings_v1'

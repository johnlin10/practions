/**
 * 回報與建議：類別、階段與送出時自動附上的資訊。
 * 資料存在 Firestore reports/{id}，欄位與限制以 firestore.rules 為準。
 */
import packageJson from '../../package.json'
import type { Question } from '@/types/questions'
import { isShuffledOrder, toDisplayIndex } from '@/utils/option-order'

/** 管理員 uid：只用來決定是否顯示管理員入口，真正的權限由 firestore.rules 判斷。 */
export const ADMIN_UID = 'TyiEnka3nzYShreb93mlfWBmGUG2'

/** 「我的回報」頁面 */
export const MY_REPORTS_PATH = '/settings/reports'

/** 回報內容字數上限（同 firestore.rules） */
export const FEEDBACK_MAX_LENGTH = 1000

export const FEEDBACK_CATEGORIES = [
  { id: 'question', label: '題目有誤', icon: 'quiz' },
  { id: 'feature', label: '功能異常', icon: 'build' },
  { id: 'ui', label: '畫面顯示', icon: 'palette' },
  { id: 'stats', label: '統計有誤', icon: 'bar_chart' },
  { id: 'learning', label: '學習建議', icon: 'school' },
  { id: 'other', label: '其他建議', icon: 'lightbulb' },
] as const

export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number]['id']

export type FeedbackStatus = 'new' | 'in_progress' | 'done' | 'declined'

/** 階段：admin 是管理員頁的文字，student 是同學在「我的回報」看到的 */
export const FEEDBACK_STATUSES: readonly {
  id: FeedbackStatus
  admin: string
  student: string
}[] = [
  { id: 'new', admin: '新案件', student: '已收到' },
  { id: 'in_progress', admin: '處理中', student: '處理中' },
  { id: 'done', admin: '已完成', student: '已處理' },
  { id: 'declined', admin: '不處理', student: '暫不處理' },
]

/** 題目回報的問題種類（從題目旁的小旗子回報時必選） */
export const QUESTION_ISSUES = [
  {
    id: 'answer',
    label: '答案有誤',
    icon: 'fact_check',
    placeholder: '你認為正確答案是哪個？為什麼？',
  },
  {
    id: 'typo',
    label: '文字有誤',
    icon: 'spellcheck',
    placeholder: '哪裡寫錯了？正確的應該是什麼？',
  },
  {
    id: 'unclear',
    label: '題意不清',
    icon: 'help',
    placeholder: '哪裡看不懂，或為什麼覺得不只一個答案？',
  },
  {
    id: 'media',
    label: '圖片或發音',
    icon: 'image',
    placeholder: '哪張圖片或哪個發音有問題？',
  },
  {
    id: 'content',
    label: '內容不適當',
    icon: 'block',
    placeholder: '哪些內容不適當，例如侵權、個人資料或攻擊性文字？',
  },
  {
    id: 'other',
    label: '其他問題',
    icon: 'more_horiz',
    placeholder: '發生了什麼事？',
  },
] as const

export type QuestionIssue = (typeof QUESTION_ISSUES)[number]['id']

/** 官方題庫不列「內容不適當」；別人分享的自訂題庫只列常用的四種。 */
export const issuesFor = (shared?: boolean) =>
  QUESTION_ISSUES.filter(({ id }) =>
    shared ? !['media', 'unclear'].includes(id) : id !== 'content',
  )

export const issueOf = (id: string) => QUESTION_ISSUES.find((i) => i.id === id)

/** 回報的類別文字，題目回報加上問題種類，例如「題目有誤 · 答案有誤」 */
export const reportLabel = (report: Pick<Report, 'category' | 'issue'>) =>
  [categoryOf(report.category).label, issueOf(report.issue)?.label]
    .filter(Boolean)
    .join(' · ')

/** 回覆字數上限（同 firestore.rules） */
export const REPLY_MAX_LENGTH = 2000

/** 從 Firestore 讀回來的回報 */
export interface Report extends FeedbackInput {
  id: string
  uid: string
  status: FeedbackStatus
  reply: string
  createdAt: Date
  updatedAt: Date
}

export const categoryOf = (id: FeedbackCategory) =>
  FEEDBACK_CATEGORIES.find((c) => c.id === id) ?? FEEDBACK_CATEGORIES[5]

export const statusOf = (id: FeedbackStatus) =>
  FEEDBACK_STATUSES.find((s) => s.id === id) ?? FEEDBACK_STATUSES[0]

/** 從題目點進來時帶入的題庫與題號 */
export interface FeedbackTarget {
  subjectId: string
  questionId: string
  /** 顯示在「會附上」那一行的文字，例如「AIL 證照檢定 #12」 */
  label: string
  /** 作答過才有（作答紀錄、作答結果）；題庫頁沒有 */
  answer?: AnswerSnapshot
  /** 別人分享的自訂題庫 */
  shared?: boolean
  /** 分享的題庫的作者；作者刪除題庫後沒有 */
  bankOwnerUid?: string
}

/** 回報當下同學的作答與題庫答案，例如 { answer: 'B', expected: 'A' } */
export interface AnswerSnapshot {
  answer: string
  expected: string
}

/** 題目的作答值（同 answers 的 answer） */
export type AnswerValue = string | number | number[] | boolean | undefined

const letters = (indexes: number[]) =>
  [...indexes]
    .sort((a, b) => a - b)
    .map((i) => String.fromCharCode(65 + i))
    .join(', ')

const choiceLetters = (
  indexes: number[],
  optionOrder?: readonly number[],
): string => {
  const original = letters(indexes)
  if (!isShuffledOrder(optionOrder)) return original
  const displayed = letters(
    indexes.map((i) => toDisplayIndex(i, optionOrder)),
  )
  return displayed === original ? original : `${displayed}（原 ${original}）`
}

/** 把作答與題庫答案轉成文字：選擇題用字母（洗牌時附上原題庫字母）、是非題 O／X、單字題原文。 */
export function snapshotAnswer(
  question: Question,
  answer: AnswerValue,
  optionOrder?: readonly number[],
): AnswerSnapshot {
  const text = (): string => {
    if (answer === undefined || answer === '') return '未作答'
    if (typeof answer === 'number') return choiceLetters([answer], optionOrder)
    if (Array.isArray(answer))
      return answer.length ? choiceLetters(answer, optionOrder) : '未作答'
    if (typeof answer === 'boolean') return answer ? 'O' : 'X'
    return answer
  }
  const expected = (): string => {
    switch (question.type) {
      case 'single_choice':
        return choiceLetters([question.correctIndex], optionOrder)
      case 'multiple_choice':
        return choiceLetters(question.correctIndexes, optionOrder)
      case 'true_false':
        return question.correctAnswer ? 'O' : 'X'
      case 'vocabulary':
        return `${question.english}／${question.chinese}`
    }
  }
  return {
    answer: text().slice(0, 200),
    expected: expected().slice(0, 200),
  }
}

/** 送出時寫進 Firestore 的內容（uid、階段與時間由 cloud.ts 補上） */
export interface FeedbackInput {
  category: FeedbackCategory
  /** 題目回報的問題種類；其他類別為空字串 */
  issue: QuestionIssue | ''
  message: string
  page: string
  subjectId: string
  questionId: string
  version: string
  device: string
  /** 同學的作答與題庫答案；沒有作答時為空字串 */
  answer: string
  expected: string
  /** 分享的自訂題庫的作者；其他回報沒有這個欄位 */
  bankOwnerUid?: string
}

/** 裝置描述，例如「iPhone · Safari · 主畫面 App」。 */
export function describeDevice(): string {
  const ua = navigator.userAgent
  const ipad = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1
  // Android 先判斷：iPadOS 偽裝成 Mac，要靠觸控點數認出來，但 Android 也有觸控點
  const platform = /android/i.test(ua)
    ? 'Android'
    : /iphone|ipod/i.test(ua)
      ? 'iPhone'
      : /ipad/i.test(ua) || ipad
        ? 'iPad'
        : /mac/i.test(ua)
          ? 'Mac'
          : /windows/i.test(ua)
            ? 'Windows'
            : '其他裝置'
  // 順序重要：Edge、Chrome 的 UA 也含 Safari；iOS 上的 Chrome 是 CriOS
  const browser = /line\//i.test(ua)
    ? 'LINE'
    : /instagram|fbav|fban/i.test(ua)
      ? 'IG/FB'
      : /edg/i.test(ua)
        ? 'Edge'
        : /firefox|fxios/i.test(ua)
          ? 'Firefox'
          : /chrome|crios/i.test(ua)
            ? 'Chrome'
            : /safari/i.test(ua)
              ? 'Safari'
              : '其他瀏覽器'
  const standalone =
    matchMedia('(display-mode: standalone)').matches ||
    (navigator as { standalone?: boolean }).standalone === true
  return [platform, browser, standalone ? '主畫面 App' : '瀏覽器'].join(' · ')
}

/** 組出要送出的回報。 */
export function buildFeedback(
  category: FeedbackCategory,
  message: string,
  target?: FeedbackTarget,
  issue: QuestionIssue | '' = '',
): FeedbackInput {
  return {
    category,
    issue,
    message: message.trim(),
    page: location.pathname.slice(0, 200),
    subjectId: target?.subjectId ?? '',
    questionId: target?.questionId ?? '',
    version: packageJson.version,
    device: describeDevice(),
    answer: target?.answer?.answer ?? '',
    expected: target?.answer?.expected ?? '',
    ...(target?.bankOwnerUid && { bankOwnerUid: target.bankOwnerUid }),
  }
}

/** 2026/12/13 19:24 */
export function formatDateTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

import { QuestionTypeId } from './questions'

// 測驗模式 ID
export type QuizModeId =
  | 'standard' // 標準
  | 'pvqc_write' // PVQC 測驗一：看中拼英
  | 'pvqc_read' // PVQC 測驗二：看英選中
  | 'pvqc_listen_chinese' // PVQC 測驗三：聽英選中
  | 'pvqc_listen_english' // PVQC 測驗四：聽英選英
  | 'pvqc_pronunciation' // PVQC 測驗五：看中選英發音
  | 'pvqc_read_listen' // PVQC 測驗六：看英聽選發音

// 答案類型
export type AnswerType =
  | 'text'
  | 'single_choice'
  | 'multiple_choice'
  | 'dynamic'

// 測驗模式配置
export interface QuizModeConfig {
  id: QuizModeId
  name: string
  description: string
  // 適用的題型
  compatibleQuestionTypes: QuestionTypeId[]
  // 答案類型：'dynamic' 表示根據題目類型動態決定
  answerType: AnswerType
  // 是否需要音訊
  requiresAudio: boolean
}

//* 測驗模式配置表
export const QUIZ_MODES: Record<QuizModeId, QuizModeConfig> = {
  standard: {
    id: 'standard',
    name: '標準',
    description: '',
    compatibleQuestionTypes: ['single_choice', 'multiple_choice', 'true_false'],
    answerType: 'dynamic', // 根據題目類型動態決定
    requiresAudio: false,
  },
  pvqc_write: {
    id: 'pvqc_write',
    name: 'PVQC 測驗一：寫',
    description: '看中拼英',
    compatibleQuestionTypes: ['vocabulary'],
    answerType: 'text',
    requiresAudio: false,
  },
  pvqc_read: {
    id: 'pvqc_read',
    name: 'PVQC 測驗二：讀',
    description: '看英選中',
    compatibleQuestionTypes: ['vocabulary'],
    answerType: 'text', // 提交選項內容（字符串）
    requiresAudio: false,
  },
  pvqc_listen_chinese: {
    id: 'pvqc_listen_chinese',
    name: 'PVQC 測驗三：聽',
    description: '聽英選中',
    compatibleQuestionTypes: ['vocabulary'],
    answerType: 'text', // 提交選項內容（字符串）
    requiresAudio: true,
  },
  pvqc_listen_english: {
    id: 'pvqc_listen_english',
    name: 'PVQC 測驗四：聽',
    description: '聽英選英',
    compatibleQuestionTypes: ['vocabulary'],
    answerType: 'text', // 提交選項內容（字符串）
    requiresAudio: true,
  },
  pvqc_pronunciation: {
    id: 'pvqc_pronunciation',
    name: 'PVQC 測驗五：聽',
    description: '看中選發音',
    compatibleQuestionTypes: ['vocabulary'],
    answerType: 'text', // 提交選項內容（字符串）
    requiresAudio: true,
  },
  pvqc_read_listen: {
    id: 'pvqc_read_listen',
    name: 'PVQC 測驗六：讀聽',
    description: '看英聽選發音',
    compatibleQuestionTypes: ['vocabulary'],
    answerType: 'text', // 提交選項內容（字符串）
    requiresAudio: true,
  },
}

/**
 * 即時回饋時，這題要不要按「檢查」才判斷對錯。
 * 多選、拼寫、要先聽過幾個發音再決定的題目要按「檢查」；其他點了選項就檢查。
 */
export function needsCheckButton(
  mode: QuizModeId,
  questionType: QuestionTypeId | undefined,
): boolean {
  return (
    questionType === 'multiple_choice' ||
    mode === 'pvqc_write' ||
    mode === 'pvqc_pronunciation' ||
    mode === 'pvqc_read_listen'
  )
}

// 自訂單字題庫不一定是 PVQC 的單字，作答方式直接寫出怎麼作答
const WORD_MODE_NAMES: Partial<Record<QuizModeId, string>> = {
  pvqc_write: '看中文拼寫英文',
  pvqc_read: '看英文選中文',
  pvqc_listen_chinese: '聽發音選中文',
  pvqc_listen_english: '聽發音選英文',
  pvqc_pronunciation: '看中文選發音',
  pvqc_read_listen: '看英文選發音',
}

/** 作答方式的名稱：PVQC 為「測驗一：寫」，自訂單字題庫為「看中文拼寫英文」。 */
export const modeName = (mode: QuizModeId, custom: boolean): string =>
  (custom && WORD_MODE_NAMES[mode]) ||
  QUIZ_MODES[mode].name.replace('PVQC ', '')

/** 紀錄裡的階段名稱：PVQC 後面加上作答方式，一般題庫沒有。 */
export const stageLabel = (
  mode: QuizModeId,
  custom: boolean,
): string | undefined =>
  mode === 'standard'
    ? undefined
    : custom
      ? modeName(mode, custom)
      : `${modeName(mode, custom)}（${QUIZ_MODES[mode].description}）`

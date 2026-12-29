/**
 * 自訂題庫的資料格式與檢查規則
 *
 * 建立、編輯、匯入與讀取本機資料都用這裡的規則，錯誤訊息直接顯示給使用者看。
 * - 種類建立後不能更改：「題目」可以混合單選、多選、是非；「單字」有自己的單字練習與測驗，不能混合。
 * - 題號在題庫內遞增（nextQuestionNumber），刪除後不重複使用：錯題與掌握度依題號對應，
 *   重複使用會把舊紀錄算到新題目上。
 */
import { z } from 'zod'
import type { Question } from '@/types/questions'

export const CUSTOM_BANK_LIMITS = {
  name: 30,
  description: 100,
  questions: 2000,
  // 一題的題目與所有選項（單字為英文與中文）合計字數
  questionChars: 1000,
  category: 20,
  minOptions: 2,
  maxOptions: 6,
  // 單字題庫至少要有幾個不同的單字，才湊得出選項
  minWords: 4,
}

const PREFIX = 'cb_'
const ID_LENGTH = 12
const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789'

/** 是否為自訂題庫的 ID。只看格式，不代表題庫存在。 */
export const isCustomBankId = (id: string): boolean => id.startsWith(PREFIX)

/** 產生題庫 ID：cb_ 加 12 碼亂數。登入、分享都沿用同一個 ID。 */
export function newCustomBankId(): string {
  let id = PREFIX
  while (id.length < PREFIX.length + ID_LENGTH) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1))
    // 252 以上捨棄，每個字元的機率才會相同（252 = 36 × 7）
    if (byte < 252) id += ID_CHARS[byte % ID_CHARS.length]
  }
  return id
}

const text = (message: string) => z.string().trim().min(1, message)

const questionId = z.string().regex(/^[1-9]\d{0,8}$/, '題號格式不正確')

const options = z
  .array(text('選項不能空白'))
  .min(
    CUSTOM_BANK_LIMITS.minOptions,
    `至少需要 ${CUSTOM_BANK_LIMITS.minOptions} 個選項`,
  )
  .max(
    CUSTOM_BANK_LIMITS.maxOptions,
    `最多 ${CUSTOM_BANK_LIMITS.maxOptions} 個選項`,
  )
  .refine((list) => new Set(list).size === list.length, '選項內容不能重複')

// 沒有另外存分類清單：題庫有哪些分類由題目決定（見 utils/categories.ts）
const category = z
  .string()
  .trim()
  .max(
    CUSTOM_BANK_LIMITS.category,
    `分類不能超過 ${CUSTOM_BANK_LIMITS.category} 字`,
  )
  .transform((value) => value || undefined)
  .optional()

const optionIndex = z.number().int().min(0)

/** 一題的字數：題目與所有選項合計。 */
export function questionLength(question: Question): number {
  switch (question.type) {
    case 'single_choice':
    case 'multiple_choice':
      return [question.question, ...question.options].join('').length
    case 'true_false':
      return question.question.length
    case 'vocabulary':
      return question.english.length + question.chinese.length
  }
}

/** 單一題目。未列出的欄位（例如 sameMeaning）不會存進題庫。 */
export const customQuestionSchema = z
  .discriminatedUnion('type', [
    z.object({
      type: z.literal('single_choice'),
      id: questionId,
      category,
      question: text('請輸入題目'),
      options,
      correctIndex: optionIndex,
    }),
    z.object({
      type: z.literal('multiple_choice'),
      id: questionId,
      category,
      question: text('請輸入題目'),
      options,
      correctIndexes: z
        .array(optionIndex)
        .min(1, '請選擇正確答案')
        .refine((list) => new Set(list).size === list.length, '正確答案重複')
        .transform((list) => [...list].sort((a, b) => a - b)),
    }),
    z.object({
      type: z.literal('true_false'),
      id: questionId,
      category,
      question: text('請輸入題目'),
      correctAnswer: z.boolean(),
    }),
    z.object({
      type: z.literal('vocabulary'),
      id: questionId,
      category,
      english: text('請輸入英文'),
      chinese: text('請輸入中文'),
    }),
  ])
  .superRefine((question, ctx) => {
    if (questionLength(question) > CUSTOM_BANK_LIMITS.questionChars)
      ctx.addIssue({
        code: 'custom',
        message: `題目與選項合計不能超過 ${CUSTOM_BANK_LIMITS.questionChars} 字`,
      })
    const answers =
      question.type === 'single_choice'
        ? [question.correctIndex]
        : question.type === 'multiple_choice'
          ? question.correctIndexes
          : []
    if (
      'options' in question &&
      answers.some((index) => index >= question.options.length)
    )
      ctx.addIssue({ code: 'custom', message: '正確答案不在選項中' })
  })

export const customBankSchema = z
  .object({
    id: z.string().regex(/^cb_[a-z0-9]{12}$/, '題庫 ID 格式不正確'),
    kind: z.enum(['questions', 'vocabulary']),
    name: text('請輸入題庫名稱').max(
      CUSTOM_BANK_LIMITS.name,
      `題庫名稱不能超過 ${CUSTOM_BANK_LIMITS.name} 字`,
    ),
    description: z
      .string()
      .trim()
      .max(
        CUSTOM_BANK_LIMITS.description,
        `說明不能超過 ${CUSTOM_BANK_LIMITS.description} 字`,
      ),
    // 每次儲存剛好加 1，用來發現別的分頁或裝置已經先改過
    version: z.number().int().min(1),
    nextQuestionNumber: z.number().int().min(1),
    createdAt: z.number(),
    updatedAt: z.number(),
    questions: z
      .array(customQuestionSchema)
      .max(
        CUSTOM_BANK_LIMITS.questions,
        `每個題庫最多 ${CUSTOM_BANK_LIMITS.questions.toLocaleString('en-US')} 題`,
      ),
    // 只存在本機：最後一次與哪個帳號的哪個版本相同。跟 version 不同表示有還沒同步的修改
    sync: z.object({ uid: z.string(), version: z.number().int() }).optional(),
  })
  .superRefine((bank, ctx) => {
    const seen = new Set<string>()
    bank.questions.forEach((question, index) => {
      const fail = (message: string) =>
        ctx.addIssue({ code: 'custom', message, path: ['questions', index] })
      if ((question.type === 'vocabulary') !== (bank.kind === 'vocabulary'))
        fail('單字不能與其他題型放在同一個題庫')
      if (seen.has(question.id)) fail('題號重複')
      if (Number(question.id) >= bank.nextQuestionNumber) fail('題號格式不正確')
      seen.add(question.id)
    })
  })

export type CustomBank = z.infer<typeof customBankSchema>
export type CustomBankKind = CustomBank['kind']

/** 加入的別人分享的題庫。bank.version 是發布的版本，與作者自己的版本無關。 */
export const joinedBankSchema = z.object({
  bank: customBankSchema,
  // 作者的暱稱；作者刪除題庫後為空字串
  author: z.string(),
  // 作者的 uid，回報時記下是誰的題庫；作者刪除題庫後為 null
  ownerUid: z.string().nullable(),
  // 作者已停止分享，不會再有更新
  stopped: z.boolean(),
  // 已經記在哪個帳號，停止分享後仍能從雲端取回；未登入加入的沒有
  uid: z.string().optional(),
})

export type JoinedBank = z.infer<typeof joinedBankSchema>

/** 題目夠不夠開始作答：題目至少 1 題，單字至少 minWords 個不同的英文。 */
export function isPlayable(
  bank: Pick<CustomBank, 'kind' | 'questions'>,
): boolean {
  if (bank.kind === 'questions') return bank.questions.length > 0
  const words = bank.questions.flatMap((q) =>
    q.type === 'vocabulary' ? [q.english.toLowerCase()] : [],
  )
  return new Set(words).size >= CUSTOM_BANK_LIMITS.minWords
}

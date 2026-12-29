/**
 * 自訂題庫的試算表匯入與匯出（純邏輯，不含畫面）
 *
 * 匯入：文字（試算表貼上或 CSV）→ parseTable 切成儲存格 → readRows 逐列檢查 → applyRows 併入題庫。
 * 匯出：bankToCsv，題目 ID 帶題庫 ID，重新匯入同一個題庫時更新原本的題目，匯入別的題庫時視為新題目。
 */
import {
  CUSTOM_BANK_LIMITS,
  customQuestionSchema,
  type CustomBank,
  type CustomBankKind,
} from '@/schemas/custom-bank'
import type { Question } from '@/types/questions'
import {
  emptyForm,
  optionLetter,
  parseForm,
  type FormType,
  type QuestionForm,
} from './utils'

/** 整份內容無法匯入（找不到欄位、種類不符），訊息直接顯示給使用者。 */
export class ImportError extends Error {}

export interface WordForm {
  english: string
  chinese: string
  category: string
}

export interface ImportRow {
  // 在試算表中的列號（含標題列）
  line: number
  // 對應到題庫中的題號；新題目為空字串
  id: string
  // 檢查通過時才有
  question?: Question
  // 需要修正的原因
  message?: string
  // 讀到的內容，修正時從這裡開始
  form?: QuestionForm
  word?: WordForm
}

/* ------------------------------ 儲存格 ------------------------------ */

// 試算表會改寫的內容：公式、日期（1/2）、開頭的 0、科學記號。匯出時前面加 '，匯入時拿掉
const REWRITTEN = /^(?:[=@]|[+-](?!\d+(?:\.\d+)?$)|\+|0\d|\d+[-/]\d|\d+e\d+$)/i

const unescapeCell = (cell: string): string => {
  const text = cell.trim()
  return text.startsWith("'") && REWRITTEN.test(text.slice(1))
    ? text.slice(1)
    : text
}

const escapeCell = (text: string): string => {
  const cell = REWRITTEN.test(text) ? `'${text}` : text
  return /[",\t\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell
}

/** 切成列與儲存格。第一列有 Tab 就當成試算表貼上的內容，否則當成 CSV。 */
export function parseTable(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '')
  const delimiter = /^[^\r\n]*\t/.test(text) ? '\t' : ','
  // 引號要包住整格才算；貼上的內容可能只是文字裡剛好有引號
  const quoted = new RegExp(
    `"([^"]*(?:""[^"]*)*)"(?=${delimiter}|\\r|\\n|$)`,
    'y',
  )
  const plain = new RegExp(`[^${delimiter}\\r\\n]*`, 'y')
  const rows: string[][] = [[]]
  let position = 0
  for (;;) {
    quoted.lastIndex = plain.lastIndex = position
    const match = quoted.exec(text)
    const cell = match ? match[1].replace(/""/g, '"') : plain.exec(text)![0]
    rows[rows.length - 1].push(unescapeCell(cell))
    position += match ? match[0].length : cell.length
    if (position >= text.length) return rows
    if (text[position] !== delimiter) {
      if (text.startsWith('\r\n', position)) position++
      rows.push([])
    }
    position++
  }
}

/** 讀取文字檔：依序嘗試 UTF-16（Excel 的 Unicode 文字）、UTF-8、Big5。 */
export function decodeText(buffer: ArrayBuffer): string {
  const [a, b] = new Uint8Array(buffer)
  if (a === 0xff && b === 0xfe)
    return new TextDecoder('utf-16le').decode(buffer)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    return new TextDecoder('big5').decode(buffer)
  }
}

/* ------------------------------ 欄位 ------------------------------ */

type Column =
  | 'type'
  | 'question'
  | 'answer'
  | 'id'
  | 'english'
  | 'chinese'
  | 'category'

const HEADERS: Record<Column, string[]> = {
  type: ['題型', '類型', '題目類型'],
  question: ['題目', '題幹', '問題'],
  answer: ['正確答案', '答案', '解答'],
  id: ['題目ID', 'ID'],
  english: ['英文', '英文單字', '單字'],
  chinese: ['中文', '中文意思', '意思', '翻譯'],
  category: ['分類', '題目分類'],
}

const LETTERS = Array.from({ length: CUSTOM_BANK_LIMITS.maxOptions }, (_, i) =>
  optionLetter(i),
)

// 分類排在題目 ID 後面：沒有標題列的舊內容，各欄位置才不會改變
const TEMPLATE_HEADERS: Record<CustomBankKind, string[]> = {
  questions: [
    '題型',
    '題目',
    ...LETTERS.map((letter) => `選項${letter}`),
    '正確答案',
    '題目ID',
    '分類',
  ],
  vocabulary: ['英文', '中文', '題目ID', '分類'],
}

// 範本裡的範例列，沒有刪除也不會匯入
const EXAMPLE = '（範例）'

const normalize = (text: string): string =>
  text.normalize('NFKC').replace(/\s/g, '').toUpperCase()

interface Columns {
  at: Partial<Record<Column, number>>
  // 選項在第幾欄，依 A、B、C… 排列
  options: number[]
}

function findColumns(header: string[]): Columns & { ignored: string[] } {
  const at: Columns['at'] = {}
  const options: number[] = []
  const ignored: string[] = []
  header.forEach((cell, index) => {
    const name = normalize(cell)
    if (!name) return
    const column = (Object.keys(HEADERS) as Column[]).find((key) =>
      HEADERS[key].includes(name),
    )
    const option = /^(?:選項)?\(?([A-Z])\)?$|^選項([1-9])$/.exec(name)
    if (column && at[column] === undefined) at[column] = index
    else if (option)
      options[
        option[1] ? option[1].charCodeAt(0) - 65 : Number(option[2]) - 1
      ] = index
    else ignored.push(cell)
  })
  return { at, options, ignored }
}

/** 找出每一欄的用途。沒有標題列時，欄數符合範本才照範本的順序讀取。 */
function resolveColumns(
  rows: string[][],
  first: number,
  kind: CustomBankKind,
): Columns & { ignored: string[]; hasHeader: boolean } {
  const found = findColumns(rows[first])
  const isQuestions =
    found.at.question !== undefined &&
    (found.at.answer !== undefined || found.options.length > 0)
  const isWords =
    found.at.english !== undefined && found.at.chinese !== undefined
  if (kind === 'questions') {
    if (isWords && !isQuestions)
      throw new ImportError('這份內容是單字，請匯入到單字題庫。')
    if (isQuestions) {
      if (found.at.answer === undefined)
        throw new ImportError('找不到「正確答案」欄位，請確認標題列。')
      return { ...found, hasHeader: true }
    }
    const width = Math.max(...rows.map((row) => row.length))
    const full = TEMPLATE_HEADERS.questions.length
    // 題目 ID 與分類可以省略
    if (width > full || width < full - 2)
      throw new ImportError(
        '找不到標題列。請連同「題目」、「選項A」、「正確答案」等標題一起匯入。',
      )
  } else {
    if (isQuestions && !isWords)
      throw new ImportError('這份內容是題目，請匯入到題目題庫。')
    if (isWords) return { ...found, hasHeader: true }
    if (rows.every((row) => row.length < 2))
      throw new ImportError('找不到中文欄位，每列需要有英文與中文兩欄。')
  }
  return {
    ...findColumns(TEMPLATE_HEADERS[kind]),
    ignored: [],
    hasHeader: false,
  }
}

/* ------------------------------ 逐列檢查 ------------------------------ */

const TYPE_NAMES: Record<FormType, string[]> = {
  single_choice: ['單選', '單選題', '單一選擇題', '選擇', '選擇題'],
  multiple_choice: ['多選', '多選題', '複選', '複選題'],
  true_false: ['是非', '是非題'],
}
const TRUE_ANSWERS = [
  'O',
  '○',
  '〇',
  '◯',
  'T',
  'TRUE',
  '是',
  '對',
  '正確',
  '✓',
  'V',
]
const FALSE_ANSWERS = [
  'X',
  '×',
  '✕',
  '✗',
  'F',
  'FALSE',
  '否',
  '錯',
  '錯誤',
  '非',
]

/**
 * 正確答案可能的意思：字母、第幾個選項、選項內容。
 * 不同讀法得到不同結果時全部回傳，由使用者決定，不自行猜測。
 */
function readAnswer(
  answer: string,
  options: string[],
  lettersOnly: boolean,
): number[][] {
  const code = answer.normalize('NFKC').toUpperCase().trim()
  const readings: number[][] = []
  const add = (indexes: number[]): void => {
    const sorted = [...new Set(indexes)].sort((a, b) => a - b)
    if (!readings.some((other) => String(other) === String(sorted)))
      readings.push(sorted)
  }
  if (/^[A-Z](?:[\s,、;/&]*[A-Z])*$/.test(code)) {
    const letters = [...code.replace(/[^A-Z]/g, '')].map(
      (letter) => letter.charCodeAt(0) - 65,
    )
    // 超出選項範圍的多半是文字（例如 RAM），交給選項內容比對；單一字母則照樣指出沒有這個選項
    if (letters.length === 1 || letters.every((i) => i < options.length))
      add(letters)
  }
  if (lettersOnly && readings.length > 0) return readings
  if (/^\d(?:[\s,、;/&]+\d)*$/.test(code)) {
    const numbers = (code.match(/\d/g) ?? []).map((n) => Number(n) - 1)
    if (numbers.every((i) => i >= 0 && i < options.length)) add(numbers)
  }
  const content = options.indexOf(answer)
  if (content >= 0) {
    // 單一字母不是任何選項的代號時，就是選項內容
    if (readings.length === 1 && readings[0].some((i) => i >= options.length))
      return [[content]]
    add([content])
  }
  return readings
}

const describe = (indexes: number[], options: string[], answer: string) =>
  indexes.length === 1 && options[indexes[0]] === answer
    ? `選項內容「${answer}」`
    : `選項 ${indexes.map(optionLetter).join('、')}`

function readQuestion(
  cell: (index?: number) => string,
  { at, options: columns }: Columns,
  exported: boolean,
): { form: QuestionForm; message?: string } {
  const answer = cell(at.answer)
  const typeText = cell(at.type)
  const options = Array.from(columns, (index) => cell(index))
  while (options.length > 0 && !options[options.length - 1]) options.pop()

  const named = (Object.keys(TYPE_NAMES) as FormType[]).find((key) =>
    TYPE_NAMES[key].includes(normalize(typeText)),
  )
  const all = readAnswer(answer, options, exported)
  // 單選只考慮剛好一個答案的讀法，例如選項有 A、B、O、AB 時的「AB」
  const single = all.filter((indexes) => indexes.length === 1)
  const readings = named === 'single_choice' && single.length > 0 ? single : all
  const type =
    named ??
    (options.length === 0
      ? 'true_false'
      : readings.length === 1 && readings[0].length > 1
        ? 'multiple_choice'
        : 'single_choice')

  const form: QuestionForm = { ...emptyForm(type), question: cell(at.question) }
  if (typeText && !named) return withOptions(`無法辨識題型「${typeText}」`)
  if (!form.question) return withOptions('缺少題目')
  if (type === 'true_false') {
    const code = normalize(answer)
    if (TRUE_ANSWERS.includes(code)) form.answer = true
    else if (FALSE_ANSWERS.includes(code)) form.answer = false
    else if (!answer) return { form, message: '缺少正確答案' }
    else
      return {
        form,
        message: named
          ? `正確答案「${answer}」不是 O 或 X`
          : '缺少選項；是非題的答案請填 O 或 X',
      }
    return { form }
  }
  if (options.length > CUSTOM_BANK_LIMITS.maxOptions)
    return withOptions(`最多 ${CUSTOM_BANK_LIMITS.maxOptions} 個選項`)
  if (!answer) return withOptions('缺少正確答案')
  if (readings.length === 0)
    return withOptions(`正確答案「${answer}」不在選項中`)
  if (readings.length > 1)
    return withOptions(
      `正確答案填「${answer}」，無法判斷是${readings
        .map((indexes) => describe(indexes, options, answer))
        .join(' 或')}`,
    )
  const [correct] = readings
  const missing = correct.find((index) => !options[index])
  if (missing !== undefined)
    return withOptions(`正確答案 ${optionLetter(missing)} 沒有對應的選項`)
  if (type === 'single_choice' && correct.length > 1)
    return withOptions('單選只能有一個正確答案', correct)
  return withOptions(undefined, correct)

  function withOptions(
    message?: string,
    correct: number[] = [],
  ): { form: QuestionForm; message?: string } {
    const length = Math.max(CUSTOM_BANK_LIMITS.minOptions, options.length)
    form.options = Array.from({ length }, (_, index) => ({
      text: options[index] ?? '',
      correct:
        correct.includes(index) &&
        (form.type !== 'single_choice' || index === correct[0]),
    }))
    return { form, message }
  }
}

/** 檢查單字的英文與中文。 */
export function parseWord(
  word: WordForm,
  id: string,
): { question: Question } | { message: string } {
  const result = customQuestionSchema.safeParse({
    type: 'vocabulary',
    id: id || '1',
    ...word,
  })
  return result.success
    ? { question: { ...result.data, id } }
    : { message: result.error.issues[0].message }
}

const EXPORTED_ID = /^(cb_[a-z0-9]{12})-([1-9]\d{0,8})$/

/**
 * 讀取整份內容。total 為資料列數（不含標題、空白與範例列），ignored 為沒有使用的欄位名稱。
 * 整份都無法讀取時拋出 ImportError。
 */
export function readRows(
  input: string,
  bank: Pick<CustomBank, 'id' | 'kind' | 'questions'>,
): { rows: ImportRow[]; ignored: string[] } {
  const table = parseTable(input)
  const first = table.findIndex((row) => row.some(Boolean))
  if (first < 0) throw new ImportError('沒有可以匯入的內容。')
  const columns = resolveColumns(table, first, bank.kind)
  const existing = new Map(bank.questions.map((q) => [q.id, q]))
  // 題號 → 第一次出現的列號
  const used = new Map<string, number>()
  const rows: ImportRow[] = []

  table.forEach((cells, index) => {
    if (index < first || (columns.hasHeader && index === first)) return
    if (!cells.some(Boolean)) return
    const cell = (column?: number): string =>
      column === undefined ? '' : (cells[column] ?? '')
    const { at } = columns
    if (
      cell(at.question).startsWith(EXAMPLE) ||
      cell(at.chinese).startsWith(EXAMPLE)
    )
      return

    const line = index + 1
    const exported = EXPORTED_ID.exec(cell(at.id))
    const id =
      exported?.[1] === bank.id && existing.has(exported[2]) ? exported[2] : ''
    const row: ImportRow = { line, id }
    // 內容沒有分類欄位時保留原本的分類，不會因為更新題目而清掉
    const category =
      at.category === undefined
        ? (existing.get(id)?.category ?? '')
        : cell(at.category)
    if (bank.kind === 'vocabulary') {
      row.word = {
        english: cell(at.english),
        chinese: cell(at.chinese),
        category,
      }
      Object.assign(row, parseWord(row.word, id))
    } else {
      const { form, message } = readQuestion(cell, columns, exported !== null)
      form.category = category
      row.form = form
      if (message) row.message = message
      else {
        const result = parseForm(form, id)
        if ('error' in result) row.message = result.error.message
        else row.question = result.question
      }
    }
    const before = used.get(id)
    if (id && before) {
      // 修正後當成新題目，不會有兩列更新同一題
      row.id = ''
      row.question = undefined
      row.message = `題目 ID 與第 ${before} 列相同`
    } else if (id) used.set(id, line)
    rows.push(row)
  })
  if (rows.length === 0) throw new ImportError('沒有可以匯入的內容。')
  return { rows, ignored: columns.ignored }
}

/* ------------------------------ 併入題庫 ------------------------------ */

const contentKey = (question: Question): string =>
  JSON.stringify(customQuestionSchema.parse({ ...question, id: '1' }))

/** 只有分類不同時仍是同一題，不會再新增一次。 */
const withoutCategory = (question: Question): string =>
  contentKey({ ...question, category: undefined })

/**
 * 分出新增、更新與內容相同的題目。內容相同（包含沒有改過的題目，以及重複匯入同一份內容）不會再新增一次。
 */
export function sortRows(
  rows: ImportRow[],
  questions: readonly Question[],
): { added: Question[]; updated: Question[]; same: number } {
  const byId = new Map(questions.map((q) => [q.id, contentKey(q)]))
  const contents = new Set(questions.map(withoutCategory))
  const added: Question[] = []
  const updated: Question[] = []
  let same = 0
  for (const { question } of rows) {
    if (!question) continue
    const key = contentKey(question)
    // 預覽後題目在其他分頁被刪除：改為新增
    const current = byId.get(question.id)
    if (current !== undefined && current !== key) updated.push(question)
    else if (current === key || contents.has(withoutCategory(question))) same++
    else {
      contents.add(withoutCategory(question))
      added.push({ ...question, id: '' })
    }
  }
  return { added, updated, same }
}

export function applyRows(
  rows: ImportRow[],
  questions: readonly Question[],
): Question[] {
  const { added, updated } = sortRows(rows, questions)
  const byId = new Map(updated.map((q) => [q.id, q]))
  return [...questions.map((q) => byId.get(q.id) ?? q), ...added]
}

/* ------------------------------ 匯出 ------------------------------ */

// 開頭的 BOM 讓 Excel 以 UTF-8 開啟，中文才不會變成亂碼
const toCsv = (rows: string[][]): string =>
  '\uFEFF' + rows.map((row) => row.map(escapeCell).join(',')).join('\r\n')

function questionCells(question: Question): string[] {
  if (question.type === 'vocabulary')
    return [question.english, question.chinese]
  const isChoice = question.type !== 'true_false'
  const answer =
    question.type === 'true_false'
      ? question.correctAnswer
        ? 'O'
        : 'X'
      : question.type === 'single_choice'
        ? optionLetter(question.correctIndex)
        : question.correctIndexes.map(optionLetter).join('')
  return [
    TYPE_NAMES[question.type][0],
    question.question,
    ...LETTERS.map((_, i) => (isChoice ? (question.options[i] ?? '') : '')),
    answer,
  ]
}

export const bankToCsv = (bank: CustomBank): string =>
  toCsv([
    TEMPLATE_HEADERS[bank.kind],
    ...bank.questions.map((q) => [
      ...questionCells(q),
      `${bank.id}-${q.id}`,
      q.category ?? '',
    ]),
  ])

export const templateCsv = (kind: CustomBankKind): string =>
  toCsv([
    TEMPLATE_HEADERS[kind].filter((name) => name !== '題目ID'),
    ...(kind === 'vocabulary'
      ? [['invoice', `${EXAMPLE}發票`, '商業']]
      : (
          [
            {
              type: 'single_choice',
              id: '',
              question: `${EXAMPLE}下列哪一項屬於揮發性記憶體？`,
              options: ['ROM', 'RAM', 'SSD', '光碟'],
              correctIndex: 1,
            },
            {
              type: 'multiple_choice',
              id: '',
              question: `${EXAMPLE}下列哪些屬於作業系統？`,
              options: ['Linux', 'Windows', 'Excel', 'macOS'],
              correctIndexes: [0, 1, 3],
            },
            {
              type: 'true_false',
              id: '',
              question: `${EXAMPLE}IPv4 位址的長度為 32 位元。`,
              correctAnswer: true,
            },
          ] satisfies Question[]
        ).map((q) => [...questionCells(q), '電腦概論'])),
  ])

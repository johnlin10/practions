import { describe, expect, it } from 'vitest'
import type { CustomBank } from '@/schemas/custom-bank'
import type { Question } from '@/types/questions'
import {
  applyRows,
  bankToCsv,
  decodeText,
  parseTable,
  readRows,
  sortRows,
  templateCsv,
} from '../table'

const bank = (
  questions: Question[] = [],
  kind: CustomBank['kind'] = 'questions',
  id = 'cb_aaaaaaaaaaaa',
): CustomBank =>
  ({ id, kind, name: 'x', description: '', questions }) as CustomBank

const HEAD = '題型\t題目\t選項A\t選項B\t選項C\t選項D\t正確答案'
const read = (...lines: string[]) =>
  readRows([HEAD, ...lines].join('\n'), bank()).rows
const message = (line: string) => read(line)[0].message

describe('parseTable', () => {
  it('CSV：引號、逗號、換行與 CRLF', () => {
    expect(parseTable('\uFEFFa,"b, ""c""\nd"\r\n,x\r\n')).toEqual([
      ['a', 'b, "c"\nd'],
      ['', 'x'],
      [''],
    ])
  })
  it('貼上的內容：文字裡的引號原樣保留', () => {
    expect(parseTable('"揮發性"記憶體\t他說 "好"\n"多\n行"\tb,c')).toEqual([
      ['"揮發性"記憶體', '他說 "好"'],
      ['多\n行', 'b,c'],
    ])
  })
})

it('讀取 UTF-8、Big5 與 UTF-16 的檔案', () => {
  const buffer = (...bytes: number[]) => new Uint8Array(bytes).buffer
  expect(
    decodeText(new TextEncoder().encode('題目').buffer as ArrayBuffer),
  ).toBe('題目')
  expect(decodeText(buffer(0xa4, 0xa4))).toBe('中')
  expect(decodeText(buffer(0xff, 0xfe, 0x2d, 0x4e))).toBe('中')
})

describe('readRows', () => {
  it('讀取三種題型，題型留空時依選項與答案判斷', () => {
    const rows = read(
      '單選\tQ1\tROM\tRAM\tSSD\t\tB',
      '\tQ2\ta\tb\tc\td\ta、C',
      '\tQ3\t\t\t\t\t○',
      '\tQ4\ta\tb\tc\t\t3',
      '\tQ5\tROM\tRAM\t\t\tRAM',
      '\t\t\t\t\t\t',
      '單選\tQ6\tA\tB\tO\tAB\tAB',
    )
    expect(rows.map((r) => r.message)).toEqual(Array(6).fill(undefined))
    expect(rows.map((r) => r.question)).toMatchObject([
      {
        type: 'single_choice',
        options: ['ROM', 'RAM', 'SSD'],
        correctIndex: 1,
      },
      { type: 'multiple_choice', correctIndexes: [0, 2] },
      { type: 'true_false', correctAnswer: true },
      { type: 'single_choice', correctIndex: 2 },
      { type: 'single_choice', correctIndex: 1 },
      { type: 'single_choice', correctIndex: 3 },
    ])
    // 空白列略過，但列號仍照試算表計算
    expect(rows[5].line).toBe(8)
  })

  it('答案有兩種讀法時不自行猜測', () => {
    expect(message('單選\tQ\t2\t4\t8\t10\t2')).toBe(
      '正確答案填「2」，無法判斷是選項 B 或選項內容「2」',
    )
    // 兩種讀法指向同一個選項就沒有疑問
    expect(message('單選\tQ\t1\t2\t3\t\t2')).toBeUndefined()
    // 血型：O 不是選項代號
    expect(message('單選\tQ\tA\tB\tO\tAB\tO')).toBeUndefined()
  })

  it('指出每一種問題', () => {
    expect(message('單選\t\ta\tb\t\t\tA')).toBe('缺少題目')
    expect(message('單選\tQ\ta\tb\t\t\t')).toBe('缺少正確答案')
    expect(message('單選\tQ\ta\tb\t\t\tD')).toBe('正確答案 D 沒有對應的選項')
    expect(message('單選\tQ\ta\tb\t\t\tzzz')).toBe('正確答案「zzz」不在選項中')
    expect(message('單選\tQ\ta\tb\tc\t\tAC')).toBe('單選只能有一個正確答案')
    expect(message('單選\tQ\ta\ta\t\t\tA')).toBe('選項內容不能重複')
    expect(message('單選\tQ\ta\t\t\t\tA')).toBe('至少需要 2 個選項')
    expect(message('填充\tQ\ta\tb\t\t\tA')).toBe('無法辨識題型「填充」')
    expect(message('是非\tQ\t\t\t\t\t?')).toBe('正確答案「?」不是 O 或 X')
  })

  it('超過六個選項時不會默默捨棄', () => {
    const { rows } = readRows(
      '題目,A,B,C,D,E,F,G,答案,解析\nQ,1,2,3,4,5,6,7,A,略',
      bank(),
    )
    expect(rows[0].message).toBe('最多 6 個選項')
  })

  it('整份無法讀取時說明原因；沒有使用的欄位會列出', () => {
    expect(() => readRows('', bank())).toThrow('沒有可以匯入的內容')
    expect(() => readRows('Q\ta\tb\tA', bank())).toThrow('找不到標題列')
    expect(() => readRows('英文\t中文\na\tb', bank())).toThrow('這份內容是單字')
    expect(() => readRows(HEAD, bank([], 'vocabulary'))).toThrow(
      '這份內容是題目',
    )
    expect(readRows('題目,A,B,答案,解析\nQ,1,2,A,略', bank()).ignored).toEqual([
      '解析',
    ])
  })

  it('單字可以沒有標題列', () => {
    const { rows } = readRows('invoice\t發票\nrefund', bank([], 'vocabulary'))
    expect(rows[0].question).toMatchObject({ english: 'invoice' })
    expect(rows[1].message).toBe('請輸入中文')
  })
})

describe('匯出後重新匯入', () => {
  const questions: Question[] = [
    {
      type: 'single_choice',
      id: '1',
      question: '含有 "引號"、逗號, 與\n換行',
      options: ['B', 'A', '=1+1', '0101', '1/2', '-1'],
      correctIndex: 0,
    },
    {
      type: 'multiple_choice',
      id: '4',
      question: 'Q2',
      options: ['a', 'b', 'c'],
      correctIndexes: [0, 2],
    },
    { type: 'true_false', id: '5', question: 'Q3', correctAnswer: false },
  ]
  const csv = bankToCsv(bank(questions))

  it('同一個題庫：沒有修改就沒有變動，改過的更新原題', () => {
    const { rows } = readRows(csv, bank(questions))
    expect(rows.map((r) => r.question)).toEqual(questions)
    expect(sortRows(rows, questions)).toEqual({
      added: [],
      updated: [],
      same: 3,
    })

    const edited = readRows(csv.replace('Q2', '改過'), bank(questions)).rows
    expect(applyRows(edited, questions)).toEqual([
      questions[0],
      { ...questions[1], question: '改過' },
      questions[2],
    ])
  })

  it('分類：匯出後保留，沒有分類欄位時不清掉，只改分類算更新', () => {
    const tagged = questions.map((q) => ({ ...q, category: '概念' }))
    const file = bankToCsv(bank(tagged))
    const read = (text: string) => readRows(text, bank(tagged)).rows
    expect(sortRows(read(file), tagged).same).toBe(3)
    // 沒有分類欄位的舊檔案
    expect(sortRows(read(csv.replace(',分類', ',')), tagged).same).toBe(3)
    const { added, updated } = sortRows(
      read(file.replace(/概念$/, '流程')),
      tagged,
    )
    expect([added.length, updated.map((q) => q.category)]).toEqual([
      0,
      ['流程'],
    ])
    expect(read(file.replace(/概念$/, '字'.repeat(21)))[2].message).toBe(
      '分類不能超過 20 字',
    )
  })

  it('其他題庫：題號相同也視為新題目', () => {
    const other: Question[] = [
      { type: 'true_false', id: '1', question: '別題', correctAnswer: true },
    ]
    const target = bank(other, 'questions', 'cb_bbbbbbbbbbbb')
    const { added, updated } = sortRows(readRows(csv, target).rows, other)
    expect([added.length, updated.length]).toEqual([3, 0])
    expect(added.every((q) => q.id === '')).toBe(true)
  })

  it('同一題出現兩次時，第二列需要修正', () => {
    const last = csv.split('\r\n').slice(-1)[0]
    const { rows } = readRows(`${csv}\r\n${last}`, bank(questions))
    expect(rows[3]).toMatchObject({ id: '', message: '題目 ID 與第 4 列相同' })
  })

  it('重複匯入相同內容不會再新增一次', () => {
    const { rows } = readRows('a\t甲\nb\t乙\na\t甲', bank([], 'vocabulary'))
    const first = sortRows(rows, [])
    expect([first.added.length, first.same]).toEqual([2, 1])
    const saved = first.added.map((q, i) => ({ ...q, id: String(i + 1) }))
    expect(sortRows(rows, saved)).toEqual({ added: [], updated: [], same: 3 })
  })
})

it('範本的範例列不會匯入', () => {
  expect(() => readRows(templateCsv('questions'), bank())).toThrow(
    '沒有可以匯入的內容',
  )
  expect(() =>
    readRows(templateCsv('vocabulary'), bank([], 'vocabulary')),
  ).toThrow('沒有可以匯入的內容')
})

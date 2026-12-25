import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HistoryRecord } from '@/types'
import type { Question } from '@/types/questions'

/**
 * 測試用的 IndexedDB：jsdom 沒有提供，只做 customBankStore 用到的部分。
 * 交易依序執行，abort 時還原，資料在重新載入模組後仍保留。
 */
let disk: Map<string, { id: string }>
let blocked = false

function installFakeIndexedDB(): void {
  let queue: Promise<void> = Promise.resolve()
  const request = <T>(jobs: (() => void)[], work: () => T) => {
    const req: { result?: T; onsuccess?: () => void } = {}
    jobs.push(() => {
      req.result = work()
      req.onsuccess?.()
    })
    return req
  }
  const db = {
    createObjectStore: () => {},
    close: () => {},
    transaction: () => {
      const jobs: (() => void)[] = []
      let aborted = false
      const tx = {
        error: null as Error | null,
        oncomplete: undefined as (() => void) | undefined,
        onabort: undefined as (() => void) | undefined,
        abort: () => {
          aborted = true
        },
        objectStore: () => ({
          transaction: tx,
          getAll: () =>
            request(jobs, () => structuredClone([...disk.values()])),
          get: (id: string) =>
            request(jobs, () => structuredClone(disk.get(id))),
          put: (v: { id: string }) => request(jobs, () => disk.set(v.id, v)),
          add: (v: { id: string }) => request(jobs, () => disk.set(v.id, v)),
          delete: (id: string) => request(jobs, () => disk.delete(id)),
        }),
      }
      queue = queue.then(() => {
        const before = new Map(disk)
        while (jobs.length && !aborted) jobs.shift()!()
        if (aborted) disk = before
        ;(aborted ? tx.onabort : tx.oncomplete)?.()
      })
      return tx
    },
  }
  vi.stubGlobal('indexedDB', {
    open: () => {
      const req: { result: typeof db; onsuccess?: () => void } = { result: db }
      if (!blocked) queueMicrotask(() => req.onsuccess?.())
      return req
    },
  })
  vi.stubGlobal('BroadcastChannel', undefined)
}

/** 重新載入所有模組，等於重新開啟 App。 */
async function openApp() {
  vi.resetModules()
  const store = await import('../customBankStore')
  const enrollment = await import('../enrollmentStore')
  const { findSubject, subjects } = await import('../subjects')
  const wrong = await import('../wrongQuestions')
  const insight = await import('../insight')
  return {
    ...store,
    ...enrollment,
    ...wrong,
    ...insight,
    findSubject,
    subjects,
  }
}
const ready = (app: Awaited<ReturnType<typeof openApp>>) =>
  vi.waitFor(() => expect(app.getCustomBankStatus()).toBe('ready'))

const single = (question: string, id = ''): Question => ({
  type: 'single_choice',
  id,
  question,
  options: ['甲', '乙'],
  correctIndex: 1,
})
const draft = (...questions: Question[]) => ({
  name: '會計期中考',
  description: '',
  questions,
})
const savedEnrollment = () =>
  JSON.parse(localStorage.getItem('enrollment-v1') ?? 'null')

const record = (subjectId: string, ...ids: string[]): HistoryRecord =>
  ({
    id: 'r1',
    subject: {
      id: subjectId,
      name: '會計期中考',
      baseQuestionType: 'single_choice',
    },
    recordType: 'standard',
    flowMode: 'standard',
    date: new Date('2026-12-20T10:00:00'),
    duration: 1000,
    results: {
      totalCorrect: 0,
      totalQuestions: ids.length,
      overallCorrectRate: '0',
      questionResults: ids.map((id) => ({
        questionId: id,
        question: single('題目', id),
        userAnswer: 0,
        isCorrect: false,
      })),
    },
  }) as unknown as HistoryRecord

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  disk = new Map()
  blocked = false
  installFakeIndexedDB()
})

describe('自訂題庫的儲存', () => {
  it('建立後重新開啟仍在，與官方題庫用同一個方式查詢', async () => {
    let app = await openApp()
    await ready(app)
    const bank = await app.createCustomBank(
      'questions',
      draft(single('第一題')),
    )
    expect(bank.id).toMatch(/^cb_[a-z0-9]{12}$/)

    app = await openApp()
    await ready(app)
    expect(app.findSubject(bank.id)?.questions).toEqual([single('第一題', '1')])
    expect(app.findSubject('accounting')?.name).toBeTruthy()
    // 官方題庫目錄不會混進自訂題庫
    expect(app.subjects[bank.id]).toBeUndefined()
  })

  it('刪除題目後，新題目不會重複使用舊題號', async () => {
    const app = await openApp()
    await ready(app)
    const bank = await app.createCustomBank(
      'questions',
      draft(single('一'), single('二')),
    )
    const removed = await app.updateCustomBank(
      bank.id,
      1,
      draft(bank.questions[0]),
    )
    const added = await app.updateCustomBank(
      bank.id,
      2,
      draft(...removed.questions, single('三')),
    )
    expect(added.questions.map((q) => q.id)).toEqual(['1', '3'])
    expect(added.version).toBe(3)
  })

  it('兩邊同時從同一版修改，只有先儲存的成功', async () => {
    const app = await openApp()
    await ready(app)
    const bank = await app.createCustomBank('questions', draft(single('原本')))
    const results = await Promise.allSettled([
      app.updateCustomBank(bank.id, 1, draft(single('先', '1'))),
      app.updateCustomBank(bank.id, 1, draft(single('後', '1'))),
    ])
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected'])
    expect((results[1] as PromiseRejectedResult).reason).toBeInstanceOf(
      app.CustomBankConflictError,
    )
    expect(app.findSubject(bank.id)?.questions).toEqual([single('先', '1')])
  })

  it('不符規則的內容不會存進去，原本的題庫不變', async () => {
    const app = await openApp()
    await ready(app)
    const word: Question = {
      type: 'vocabulary',
      id: '',
      english: 'invoice',
      chinese: '發票',
    }
    const invalid: Question[] = [
      word,
      { ...single('答案超出範圍'), correctIndex: 5 } as Question,
      { ...single('選項重複'), options: ['甲', '甲'] } as Question,
      single('字'.repeat(1000)),
      single('  '),
    ]
    const bank = await app.createCustomBank('questions', draft(single('原本')))
    for (const question of invalid)
      await expect(
        app.updateCustomBank(bank.id, 1, draft(question)),
      ).rejects.toThrow()
    expect(app.getCustomBank(bank.id)).toEqual(bank)
    expect([...disk.values()]).toEqual([bank])
  })

  it('格式不符的資料略過不顯示，但原樣留著', async () => {
    disk.set('cb_broken', { id: 'cb_broken' })
    const app = await openApp()
    await ready(app)
    expect(app.findSubject('cb_broken')).toBeUndefined()
    expect(disk.has('cb_broken')).toBe(true)
  })
})

describe('自訂題庫的加入清單', () => {
  it('與官方題庫一起列出，但不寫進舊版會讀取的 enrollment', async () => {
    const app = await openApp()
    await ready(app)
    const upload = vi.fn()
    app.receiveEnrollment(undefined, upload)
    app.enrollSubject('accounting')
    const { id } = await app.createCustomBank('questions', draft(single('一')))
    app.enrollSubject(id, { activate: true })

    expect(app.getEnrollment().enrolled).toEqual(['accounting', id])
    expect(app.getEnrollment().activeSubjectId).toBe(id)
    expect(JSON.stringify(savedEnrollment())).not.toContain('cb_')
    expect(savedEnrollment().activeSubjectId).toBe('accounting')
    expect(JSON.stringify(upload.mock.calls)).not.toContain('cb_')

    // 舊版把清單寫回雲端後，自訂題庫仍在
    app.receiveEnrollment(
      JSON.stringify({ ...savedEnrollment(), enrolled: ['erp_distribution'] }),
      upload,
    )
    expect(app.getEnrollment().enrolled).toEqual(['erp_distribution', id])

    app.setActiveSubject('erp_distribution')
    expect(app.getEnrollment().activeSubjectId).toBe('erp_distribution')
    app.setActiveSubject(id)
    expect(app.getEnrollment().activeSubjectId).toBe(id)
  })

  it('還在載入或讀取失敗時，不會把題庫移出清單', async () => {
    let app = await openApp()
    await ready(app)
    const { id } = await app.createCustomBank('questions', draft(single('一')))
    app.enrollSubject(id)

    vi.useFakeTimers()
    try {
      blocked = true
      app = await openApp()
      expect(app.getCustomBankStatus()).toBe('loading')
      expect(app.getEnrollment().enrolled).toEqual([id])
      vi.advanceTimersByTime(3000)
      expect(app.getCustomBankStatus()).toBe('error')
      expect(app.getEnrollment().enrolled).toEqual([])
      app.enrollSubject('accounting', { activate: true })
    } finally {
      vi.useRealTimers()
    }

    blocked = false
    app = await openApp()
    await ready(app)
    expect(app.getEnrollment().enrolled).toEqual(['accounting', id])
  })

  it('封存、解除封存與刪除', async () => {
    const app = await openApp()
    await ready(app)
    const { id } = await app.createCustomBank('questions', draft(single('一')))
    app.enrollSubject(id)
    app.archiveSubject(id)
    expect(app.getEnrollment()).toMatchObject({
      onboardingCompleted: true,
      enrolled: [],
      activeSubjectId: null,
    })
    expect(app.getEnrollment().archivedAt[id]).toBeGreaterThan(0)

    app.enrollSubject(id)
    expect(app.getEnrollment().archivedAt).toEqual({})
    await app.deleteCustomSubject(id)
    expect(app.getEnrollment().enrolled).toEqual([])
    expect(app.findSubject(id)).toBeUndefined()
    expect(localStorage.getItem('custom-banks-v1')).not.toContain(id)
    expect(disk.size).toBe(0)
  })
})

it('題目刪除後，錯題與分析略過該題', async () => {
  const app = await openApp()
  await ready(app)
  const bank = await app.createCustomBank(
    'questions',
    draft(single('一'), single('二')),
  )
  await app.updateCustomBank(bank.id, 1, draft(bank.questions[1]))
  const history = [record(bank.id, '1', '2')]
  const [group] = app.collectWrongQuestions(history)
  expect(group.items.map((item) => item.question.id)).toEqual(['2'])
  expect(app.analyzeSubject(history, bank.id)?.gate.answered).toBe(1)
})

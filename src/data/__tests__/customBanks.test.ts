import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HistoryRecord } from '@/types'
import type { CustomBank } from '@/schemas/custom-bank'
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
          clear: () => request(jobs, () => disk.clear()),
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
  const sync = await import('../customBankSync')
  const dialog = await import('@/utils/dialog')
  return {
    ...sync,
    ...dialog,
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
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response()),
  )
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

/** 帳號裡的題庫，兩台裝置共用；寫入時跟 Firestore 交易一樣比對版本。 */
function fakeAccount() {
  const banks = new Map<string, CustomBank>()
  const lists: { customBanks?: string } = {}
  const connect = (app: Awaited<ReturnType<typeof openApp>>, uid = 'alice') => {
    const remote = {
      uid,
      save: vi.fn(async (bank: CustomBank, base: number | null) => {
        if ((banks.get(bank.id)?.version ?? null) !== base)
          throw new app.CustomBankConflictError()
        const saved = structuredClone(bank)
        delete saved.sync
        banks.set(bank.id, saved)
      }),
      load: async (id: string) => structuredClone(banks.get(id) ?? null),
      remove: async (id: string) => void banks.delete(id),
    }
    app.attachBankCloud(remote)
    app.receiveCustomEnrollment(lists.customBanks, (json) => {
      lists.customBanks = json
    })
    return remote
  }
  /** 送出最新的題庫清單並等同步完成。 */
  const notify = async (app: Awaited<ReturnType<typeof openApp>>) => {
    app.receiveCloudBanks(
      [...banks.values()].map((b) => ({ ...b, count: b.questions.length })),
    )
    await app.syncBanks()
    await app.syncBanks()
  }
  return { banks, lists, connect, notify }
}

describe('自訂題庫的帳號同步', () => {
  const questions = (bank?: { questions: Question[] }) =>
    bank?.questions.map((q) => (q.type === 'single_choice' ? q.question : ''))

  /** 第一台裝置建立並同步，第二台裝置下載。回傳兩台裝置各自的資料與 App。 */
  async function twoDevices() {
    const account = fakeAccount()
    const a = await openApp()
    await ready(a)
    const bank = await a.createCustomBank('questions', draft(single('一')))
    a.enrollSubject(bank.id)
    account.connect(a)
    await account.notify(a)
    const diskA = disk
    const storageA = { ...localStorage }

    disk = new Map()
    localStorage.clear()
    const b = await openApp()
    await ready(b)
    account.connect(b)
    await account.notify(b)
    const onA = async <T>(work: () => Promise<T>): Promise<T> => {
      const [diskB, storageB] = [disk, { ...localStorage }]
      disk = diskA
      Object.assign(localStorage, storageA)
      try {
        return await work()
      } finally {
        disk = diskB
        localStorage.clear()
        Object.assign(localStorage, storageB)
      }
    }
    return { account, a, b, id: bank.id, onA }
  }

  it('登入前建立的題庫併入帳號，其他裝置登入後看得到', async () => {
    const { account, b, id } = await twoDevices()
    expect(account.banks.get(id)?.version).toBe(1)
    expect(questions(b.getCustomBank(id))).toEqual(['一'])
    expect(b.getEnrollment().enrolled).toEqual([id])
    expect(b.isBankSynced(b.getCustomBank(id)!, 'alice')).toBe(true)
  })

  it('已同步的題庫先寫雲端；雲端已有新版本時拒絕，本機不變', async () => {
    const { account, a, b, id, onA } = await twoDevices()
    await b.updateCustomBank(id, 1, draft(single('一', '1'), single('二')))
    expect(account.banks.get(id)?.version).toBe(2)

    await onA(async () => {
      await expect(a.updateCustomBank(id, 1, draft())).rejects.toThrow(
        a.CustomBankConflictError,
      )
      expect(questions(a.getCustomBank(id))).toEqual(['一'])
      await account.notify(a)
      expect(questions(a.getCustomBank(id))).toEqual(['一', '二'])
    })
  })

  it('離線或雲端寫入失敗時不能修改已同步的題庫', async () => {
    const { account, b, id } = await twoDevices()
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await expect(b.updateCustomBank(id, 1, draft())).rejects.toThrow(
      b.CustomBankOfflineError,
    )
    await expect(b.deleteCustomBank(id)).rejects.toThrow(
      b.CustomBankOfflineError,
    )
    online.mockRestore()

    // iPhone 飛航模式：onLine 仍是 true，但實際連不上，要立刻回報而不是等到逾時
    const remote = account.connect(b)
    vi.mocked(fetch).mockRejectedValue(new TypeError('Load failed'))
    await expect(b.updateCustomBank(id, 1, draft())).rejects.toThrow(
      b.CustomBankOfflineError,
    )
    expect(remote.save).not.toHaveBeenCalled()
    vi.mocked(fetch).mockResolvedValue(new Response())
    account
      .connect(b)
      .save.mockRejectedValueOnce(new Error('permission-denied'))
    await expect(b.updateCustomBank(id, 1, draft())).rejects.toThrow()
    expect(questions(b.getCustomBank(id))).toEqual(['一'])
  })

  it('登入中斷時的修改會補上傳；兩邊都改過時由使用者選擇', async () => {
    const { account, b, id } = await twoDevices()
    // 登入中斷，只存在本機，改了兩次
    b.detachBankCloud()
    await b.updateCustomBank(id, 1, draft(single('本機')))
    await b.updateCustomBank(id, 2, draft(single('本機二')))
    account.connect(b)
    await account.notify(b)
    expect(account.banks.get(id)?.version).toBe(2)
    expect(questions(account.banks.get(id))).toEqual(['本機二'])
    expect(b.isBankSynced(b.getCustomBank(id)!, 'alice')).toBe(true)

    for (const keep of ['cloud', 'local'] as const) {
      const before = account.banks.get(id)!
      b.detachBankCloud()
      await b.updateCustomBank(
        id,
        b.getCustomBank(id)!.version,
        draft(single('本機新')),
      )
      account.banks.set(id, {
        ...before,
        version: before.version + 1,
        questions: [single('雲端新', '9')],
        nextQuestionNumber: 10,
      })
      account.connect(b)
      await account.notify(b)
      // 選擇之前兩邊都不變
      expect(questions(b.getCustomBank(id))).toEqual(['本機新'])
      expect(questions(account.banks.get(id))).toEqual(['雲端新'])

      await b.resolveConflict(id, keep)
      const kept = keep === 'local' ? ['本機新'] : ['雲端新']
      expect(questions(b.getCustomBank(id))).toEqual(kept)
      expect(questions(account.banks.get(id))).toEqual(kept)
      expect(b.isBankSynced(b.getCustomBank(id)!, 'alice')).toBe(true)
      // 兩邊用過的題號都不再使用
      expect(b.getCustomBank(id)?.nextQuestionNumber).toBeGreaterThanOrEqual(10)
    }
  })

  it('在其他裝置刪除後跟著刪除；清單只是比較舊時不刪', async () => {
    const { account, a, b, id, onA } = await twoDevices()
    // 清單還沒包含剛上傳的題庫
    a.receiveCloudBanks([])
    await onA(() => a.syncBanks())
    expect(a.getCustomBank(id)).toBeDefined()

    await b.deleteCustomSubject(id)
    expect(account.banks.size).toBe(0)
    await onA(async () => {
      await account.notify(a)
      expect(a.getCustomBank(id)).toBeUndefined()
      expect(a.getEnrollment().enrolled).toEqual([])
    })
  })

  it('換成別的帳號登入時，不會把前一個帳號的題庫存進去', async () => {
    const { b, id } = await twoDevices()
    const other = fakeAccount()
    b.detachBankCloud()
    const kept = await b.createCustomBank('questions', draft(single('新')))
    other.connect(b, 'bob')
    await other.notify(b)
    expect(b.getCustomBank(id)).toBeUndefined()
    expect([...other.banks.keys()]).toEqual([kept.id])
  })

  it('登出前找出沒有存進帳號的題庫，登出後全部清除', async () => {
    const { b, id } = await twoDevices()
    expect(await b.flushBankSync('alice')).toEqual([])
    b.detachBankCloud()
    await b.updateCustomBank(id, 1, draft(single('沒上傳')))
    expect((await b.flushBankSync('alice')).map((x) => x.id)).toEqual([id])
    await b.clearCustomBanks()
    b.clearEnrollment()
    expect(disk.size).toBe(0)
    expect(b.getEnrollment().enrolled).toEqual([])
    expect(localStorage.getItem('custom-banks-v1')).toBeNull()
  })
})

it('題目依大小分塊，合起來跟原本相同', async () => {
  vi.doMock('firebase/firestore', () => ({}))
  const { CHUNK_BYTES, splitQuestions } = await import('../cloudBanks')
  const list = Array.from({ length: 1000 }, (_, i) =>
    single('題'.repeat(900), String(i + 1)),
  )
  const chunks = splitQuestions(list)
  expect(chunks.length).toBeGreaterThan(1)
  for (const chunk of chunks)
    expect(new TextEncoder().encode(chunk).length).toBeLessThanOrEqual(
      CHUNK_BYTES,
    )
  expect(chunks.flatMap((c) => JSON.parse(c))).toEqual(list)
  expect(splitQuestions([])).toEqual([])
})

// @vitest-environment node
/**
 * Firestore 安全規則測試（需要 Firestore 模擬器與 Java）：pnpm test:rules
 * 一般的 pnpm test 不會跑這份（vite.config.ts 依 FIRESTORE_EMULATOR_HOST 決定）。
 */
import { readFileSync } from 'node:fs'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore'

const ADMIN = 'TyiEnka3nzYShreb93mlfWBmGUG2'
const ALICE = 'alice'
const BOB = 'bob'

let env: RulesTestEnvironment

const db = (uid?: string) =>
  uid
    ? env.authenticatedContext(uid).firestore()
    : env.unauthenticatedContext().firestore()

const newReport = (uid: string, extra: Record<string, unknown> = {}) => ({
  uid,
  category: 'question',
  issue: 'answer',
  message: '第 3 題答案好像是 B',
  page: '/bank/ail',
  subjectId: 'ail',
  questionId: 'single-3',
  version: '3.22.0',
  device: 'iPhone · Safari',
  answer: 'B',
  expected: 'A',
  status: 'new',
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...extra,
})

// 不經過規則直接放一筆回報
async function seed(id: string, uid: string): Promise<void> {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'reports', id), {
      ...newReport(uid),
      createdAt: new Date(),
      updatedAt: new Date(),
    })
  })
}

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-practions',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  })
})

afterAll(() => env.cleanup())

beforeEach(() => env.clearFirestore())

describe('建立回報', () => {
  it('登入的同學可以建立自己的回報', async () => {
    await assertSucceeds(
      setDoc(doc(db(ALICE), 'reports', 'r1'), newReport(ALICE)),
    )
  })

  it('未登入不能建立', async () => {
    await assertFails(setDoc(doc(db(), 'reports', 'r1'), newReport(ALICE)))
  })

  it('不能冒用別人的 uid', async () => {
    await assertFails(setDoc(doc(db(ALICE), 'reports', 'r1'), newReport(BOB)))
  })

  it('不能自己設定階段', async () => {
    await assertFails(
      setDoc(
        doc(db(ALICE), 'reports', 'r1'),
        newReport(ALICE, { status: 'done' }),
      ),
    )
  })

  it('不能附帶回覆或多餘欄位', async () => {
    await assertFails(
      setDoc(
        doc(db(ALICE), 'reports', 'r1'),
        newReport(ALICE, { reply: '已修正' }),
      ),
    )
    await assertFails(
      setDoc(
        doc(db(ALICE), 'reports', 'r1'),
        newReport(ALICE, { admin: true }),
      ),
    )
  })

  it('不能偽造時間', async () => {
    await assertFails(
      setDoc(
        doc(db(ALICE), 'reports', 'r1'),
        newReport(ALICE, { createdAt: new Date('2020-01-01') }),
      ),
    )
  })

  it('類別與長度受限', async () => {
    await assertFails(
      setDoc(
        doc(db(ALICE), 'reports', 'r1'),
        newReport(ALICE, { category: 'hack' }),
      ),
    )
    await assertFails(
      setDoc(
        doc(db(ALICE), 'reports', 'r1'),
        newReport(ALICE, { message: '' }),
      ),
    )
    await assertFails(
      setDoc(
        doc(db(ALICE), 'reports', 'r1'),
        newReport(ALICE, { message: 'a'.repeat(1001) }),
      ),
    )
    await assertFails(
      setDoc(
        doc(db(ALICE), 'reports', 'r1'),
        newReport(ALICE, { issue: 'hack' }),
      ),
    )
    await assertFails(
      setDoc(
        doc(db(ALICE), 'reports', 'r1'),
        newReport(ALICE, { answer: 'a'.repeat(201) }),
      ),
    )
  })

  it('非題目回報沒有問題種類與作答', async () => {
    await assertSucceeds(
      setDoc(
        doc(db(ALICE), 'reports', 'r1'),
        newReport(ALICE, {
          category: 'ui',
          issue: '',
          subjectId: '',
          questionId: '',
          answer: '',
          expected: '',
        }),
      ),
    )
  })
})

describe('讀取回報', () => {
  beforeEach(async () => {
    await seed('a1', ALICE)
    await seed('b1', BOB)
  })

  it('同學只能讀自己的', async () => {
    await assertSucceeds(getDoc(doc(db(ALICE), 'reports', 'a1')))
    await assertFails(getDoc(doc(db(ALICE), 'reports', 'b1')))
    await assertSucceeds(
      getDocs(
        query(collection(db(ALICE), 'reports'), where('uid', '==', ALICE)),
      ),
    )
    await assertFails(getDocs(collection(db(ALICE), 'reports')))
  })

  it('未登入不能讀', async () => {
    await assertFails(getDoc(doc(db(), 'reports', 'a1')))
  })

  it('管理員可以讀全部', async () => {
    await assertSucceeds(getDocs(collection(db(ADMIN), 'reports')))
  })
})

describe('更新與刪除回報', () => {
  beforeEach(() => seed('a1', ALICE))

  it('同學不能修改自己的回報', async () => {
    await assertFails(
      updateDoc(doc(db(ALICE), 'reports', 'a1'), {
        status: 'done',
        updatedAt: serverTimestamp(),
      }),
    )
    await assertFails(
      updateDoc(doc(db(ALICE), 'reports', 'a1'), {
        message: '改內容',
        updatedAt: serverTimestamp(),
      }),
    )
  })

  it('管理員可以改階段與回覆', async () => {
    await assertSucceeds(
      updateDoc(doc(db(ADMIN), 'reports', 'a1'), {
        status: 'done',
        reply: '已修正，謝謝！',
        updatedAt: serverTimestamp(),
      }),
    )
  })

  it('管理員也不能改同學寫的內容或用不存在的階段', async () => {
    await assertFails(
      updateDoc(doc(db(ADMIN), 'reports', 'a1'), {
        message: '改內容',
        updatedAt: serverTimestamp(),
      }),
    )
    await assertFails(
      updateDoc(doc(db(ADMIN), 'reports', 'a1'), {
        status: 'whatever',
        updatedAt: serverTimestamp(),
      }),
    )
  })

  it('本人與管理員可以刪除，其他人不行', async () => {
    await assertFails(deleteDoc(doc(db(BOB), 'reports', 'a1')))
    await assertSucceeds(deleteDoc(doc(db(ALICE), 'reports', 'a1')))
    await seed('a2', ALICE)
    await assertSucceeds(deleteDoc(doc(db(ADMIN), 'reports', 'a2')))
  })
})

describe('既有資料不受影響', () => {
  it('管理員可以讀暱稱，但不能讀測驗紀錄', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'users', ALICE), { nickname: '小愛' })
      await setDoc(doc(ctx.firestore(), 'users', ALICE, 'records', 'x'), {
        date: '2026-12-13',
        data: '{}',
      })
    })
    await assertSucceeds(getDoc(doc(db(ADMIN), 'users', ALICE)))
    await assertFails(getDoc(doc(db(ADMIN), 'users', ALICE, 'records', 'x')))
    await assertFails(getDoc(doc(db(BOB), 'users', ALICE)))
  })
})

describe('個人檔案', () => {
  const alice = () => doc(db(ALICE), 'users', ALICE)

  it('可以只存 Spelling 設定，之後合併寫入暱稱不會清掉', async () => {
    await assertSucceeds(
      setDoc(alice(), { spelling: '{"pvqc_ai":true}' }, { merge: true }),
    )
    await assertSucceeds(setDoc(alice(), { nickname: '小愛' }, { merge: true }))
    const snapshot = await getDoc(alice())
    expect(snapshot.data()).toEqual({
      nickname: '小愛',
      spelling: '{"pvqc_ai":true}',
    })
  })

  it('可以只存 enrollment 設定，並與 nickname、spelling 合併寫入', async () => {
    await assertSucceeds(
      setDoc(alice(), { enrollment: '{"subjects":["ail"]}' }, { merge: true }),
    )
    await assertSucceeds(
      setDoc(
        alice(),
        { nickname: '小愛', spelling: '{"pvqc_ai":true}' },
        { merge: true },
      ),
    )
    await assertSucceeds(
      setDoc(alice(), { enrollment: 'x'.repeat(4000) }, { merge: true }),
    )
    const snapshot = await getDoc(alice())
    expect(snapshot.data()).toEqual({
      nickname: '小愛',
      spelling: '{"pvqc_ai":true}',
      enrollment: 'x'.repeat(4000),
    })
  })

  it('可以記錄看過 4.0 導覽，並與其他設定合併寫入', async () => {
    await assertSucceeds(setDoc(alice(), { nickname: '小愛' }))
    await assertSucceeds(setDoc(alice(), { tourV4: true }, { merge: true }))
    await assertFails(setDoc(alice(), { tourV4: 'yes' }, { merge: true }))
  })

  it('不能存其他欄位、非字串或太長的設定', async () => {
    await assertFails(setDoc(alice(), { nickname: '小愛', admin: true }))
    await assertFails(setDoc(alice(), { spelling: { pvqc_ai: true } }))
    await assertFails(setDoc(alice(), { spelling: 'x'.repeat(1001) }))
    await assertFails(setDoc(alice(), { nickname: 'x'.repeat(41) }))
    await assertFails(setDoc(alice(), { enrollment: { subjects: ['ail'] } }))
    await assertFails(setDoc(alice(), { enrollment: 123 }))
    await assertFails(setDoc(alice(), { enrollment: 'x'.repeat(4001) }))
  })

  it('其他人不能寫別人的個人檔案', async () => {
    await assertFails(
      setDoc(doc(db(BOB), 'users', ALICE), { spelling: '{}' }, { merge: true }),
    )
    await assertFails(
      setDoc(
        doc(db(BOB), 'users', ALICE),
        { enrollment: '{}' },
        { merge: true },
      ),
    )
  })
})

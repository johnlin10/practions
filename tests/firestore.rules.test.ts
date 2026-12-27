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
  writeBatch,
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

describe('自訂題庫', () => {
  const ID = 'cb_abcdefgh1234'
  const info = (version: number, extra: Record<string, unknown> = {}) => ({
    kind: 'questions',
    name: '會計期中考',
    description: '',
    version,
    nextQuestionNumber: 3,
    createdAt: 1798200000000,
    updatedAt: 1798200000000,
    count: 2,
    chunks: 1,
    ...extra,
  })
  /** 資訊與題目同一批次寫入；chunkVersion 可以故意填錯。 */
  const write = (
    actor: string | undefined,
    data: Record<string, unknown>,
    { owner = ALICE, id = ID, chunkVersion = data.version } = {},
  ) => {
    const store = db(actor)
    const batch = writeBatch(store)
    batch.set(doc(store, 'users', owner, 'banks', id), data)
    batch.set(doc(store, 'users', owner, 'banks', id, 'chunks', '0'), {
      version: chunkVersion,
      data: '[]',
    })
    return batch.commit()
  }

  it('本人可以建立、依序修改、讀取與刪除', async () => {
    await assertSucceeds(write(ALICE, info(5)))
    await assertSucceeds(write(ALICE, info(6, { name: '期末考' })))
    const mine = doc(db(ALICE), 'users', ALICE, 'banks', ID)
    await assertSucceeds(getDoc(mine))
    await assertSucceeds(getDocs(collection(mine, 'chunks')))
    await assertSucceeds(
      getDocs(collection(db(ALICE), 'users', ALICE, 'banks')),
    )
    await assertSucceeds(deleteDoc(doc(mine, 'chunks', '0')))
    await assertSucceeds(deleteDoc(mine))
  })

  it('版本必須剛好加 1，兩台裝置同時修改時後到的被拒絕', async () => {
    await assertSucceeds(write(ALICE, info(1)))
    await assertSucceeds(write(ALICE, info(2)))
    for (const version of [1, 2, 4])
      await assertFails(write(ALICE, info(version)))
  })

  it('不能改種類，題號不能倒退', async () => {
    await assertSucceeds(write(ALICE, info(1)))
    await assertFails(write(ALICE, info(2, { kind: 'vocabulary' })))
    await assertFails(write(ALICE, info(2, { nextQuestionNumber: 2 })))
  })

  it('題目不能單獨寫入，版本要跟題庫資訊相同', async () => {
    await assertFails(write(ALICE, info(1), { chunkVersion: 2 }))
    const chunk = doc(db(ALICE), 'users', ALICE, 'banks', ID, 'chunks', '0')
    await assertFails(setDoc(chunk, { version: 1, data: '[]' }))
    await assertSucceeds(write(ALICE, info(1)))
    await assertFails(setDoc(chunk, { version: 1, data: '[1]' }))
    await assertFails(setDoc(chunk, { version: 2, data: '[1]' }))
  })

  it('內容與 ID 受限', async () => {
    for (const extra of [
      { name: '' },
      { name: '字'.repeat(31) },
      { description: '字'.repeat(101) },
      { kind: 'other' },
      { count: 2001 },
      { chunks: 31 },
      { version: '1' },
      { published: true },
    ])
      await assertFails(write(ALICE, { ...info(1), ...extra }))
    await assertFails(write(ALICE, info(1), { id: 'ail' }))
    await assertFails(write(ALICE, info(1), { id: `${ID}x` }))
  })

  it('其他人、未登入與管理員都不能讀寫', async () => {
    await assertSucceeds(write(ALICE, info(1)))
    for (const actor of [BOB, ADMIN, undefined]) {
      const theirs = doc(db(actor), 'users', ALICE, 'banks', ID)
      await assertFails(getDoc(theirs))
      await assertFails(getDocs(collection(theirs, 'chunks')))
      await assertFails(deleteDoc(theirs))
      await assertFails(write(actor, info(2)))
    }
  })

  it('清單與其他設定合併寫入；舊版只寫 enrollment 時不會清掉', async () => {
    const profile = doc(db(ALICE), 'users', ALICE)
    await assertSucceeds(setDoc(profile, { customBanks: '{}' }))
    await assertSucceeds(setDoc(profile, { enrollment: '{}' }, { merge: true }))
    expect((await getDoc(profile)).get('customBanks')).toBe('{}')
    await assertFails(setDoc(profile, { customBanks: 1 }, { merge: true }))
    await assertFails(
      setDoc(profile, { customBanks: 'x'.repeat(10001) }, { merge: true }),
    )
  })
})

describe('分享的自訂題庫', () => {
  const ID = 'cb_abcdefgh1234'
  const at = (actor: string | undefined, ...path: string[]) =>
    doc(db(actor), 'published', ID, ...path)
  const join = (uid: string) => ({
    ref: at(uid, 'subscribers', uid),
    data: { joinedAt: serverTimestamp() },
  })
  /** 不經過規則放一個題庫，subscribers 是已經加入的人。 */
  const put = (status: string, subscribers: string[] = []) =>
    env.withSecurityRulesDisabled(async (ctx) => {
      const ref = doc(ctx.firestore(), 'published', ID)
      await setDoc(ref, { status, ownerUid: ALICE, author: '小安' })
      await setDoc(doc(ref, 'chunks', '0'), { version: 1, data: '[]' })
      for (const uid of subscribers)
        await setDoc(doc(ref, 'subscribers', uid), { joinedAt: 1 })
    })

  it('分享中：未登入也能依 ID 讀取，但不能列出別人分享的', async () => {
    await put('unlisted')
    for (const actor of [undefined, BOB, ALICE]) {
      await assertSucceeds(getDoc(at(actor)))
      await assertSucceeds(getDocs(collection(at(actor), 'chunks')))
    }
    const all = (actor?: string) => collection(db(actor), 'published')
    const mine = (actor?: string) =>
      query(all(actor), where('ownerUid', '==', ALICE))
    await assertSucceeds(getDocs(mine(ALICE)))
    for (const actor of [undefined, BOB]) {
      await assertFails(getDocs(all(actor)))
      await assertFails(getDocs(mine(actor)))
    }
  })

  it('停止分享後：只有加入過的人與作者能讀，不能再加入', async () => {
    await put('frozen', [BOB])
    for (const actor of [ALICE, BOB]) {
      await assertSucceeds(getDoc(at(actor)))
      await assertSucceeds(getDocs(collection(at(actor), 'chunks')))
    }
    for (const actor of [undefined, 'carol']) {
      await assertFails(getDoc(at(actor)))
      await assertFails(getDocs(collection(at(actor), 'chunks')))
    }
    const carol = join('carol')
    await assertFails(setDoc(carol.ref, carol.data))
  })

  it('不存在或已刪除時讀得到狀態', async () => {
    await assertSucceeds(getDoc(at(BOB)))
    await put('removed')
    await assertSucceeds(getDoc(at(BOB)))
  })

  it('只能加入與移除自己，其他人看不到誰加入', async () => {
    await put('unlisted')
    const bob = join(BOB)
    await assertSucceeds(setDoc(bob.ref, bob.data))
    await assertSucceeds(setDoc(bob.ref, bob.data))
    await assertFails(setDoc(at(ALICE, 'subscribers', BOB), bob.data))
    await assertFails(setDoc(bob.ref, { ...bob.data, name: 'x' }))
    await assertFails(getDoc(at(ALICE, 'subscribers', BOB)))
    await assertFails(getDocs(collection(at(ALICE), 'subscribers')))
    await assertFails(deleteDoc(at(ALICE, 'subscribers', BOB)))
    await assertSucceeds(deleteDoc(bob.ref))
  })

  it('任何人都不能直接寫入，包括作者與管理員', async () => {
    await put('unlisted')
    for (const actor of [ALICE, BOB, ADMIN, undefined]) {
      await assertFails(updateDoc(at(actor), { name: 'x' }))
      await assertFails(deleteDoc(at(actor)))
      await assertFails(
        setDoc(at(actor, 'chunks', '0'), { version: 2, data: '[]' }),
      )
    }
  })

  it('回報要記下正確的作者；沒有這個欄位的舊版照常送出', async () => {
    await put('unlisted')
    const send = (extra: Record<string, unknown>) =>
      setDoc(
        doc(collection(db(BOB), 'reports')),
        newReport(BOB, { subjectId: ID, issue: 'content', ...extra }),
      )
    await assertSucceeds(send({ bankOwnerUid: ALICE }))
    await assertSucceeds(send({}))
    await assertFails(send({ bankOwnerUid: BOB }))
    await assertFails(send({ bankOwnerUid: ALICE, subjectId: 'ail' }))
  })
})

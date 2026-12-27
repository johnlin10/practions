// @vitest-environment node
/**
 * 分享自訂題庫的 Cloud Functions 測試，跟規則測試一起跑：pnpm test:rules
 */
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app'
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
} from 'firebase/auth'
import {
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore'
import {
  connectFunctionsEmulator,
  getFunctions,
  httpsCallable,
} from 'firebase/functions'

const apps: FirebaseApp[] = []
let seq = 0

/** 建立一個登入中的使用者。 */
async function user(nickname?: string) {
  const name = `u${Date.now()}${seq++}`
  const app = initializeApp({ projectId: 'demo-practions', apiKey: 'x' }, name)
  apps.push(app)
  const auth = getAuth(app)
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  const db = getFirestore(app)
  connectFirestoreEmulator(db, '127.0.0.1', 8080)
  const functions = getFunctions(app, 'asia-east1')
  connectFunctionsEmulator(functions, '127.0.0.1', 5001)
  const { uid } = (
    await createUserWithEmailAndPassword(auth, `${name}@example.com`, 'secret1')
  ).user
  const setNickname = (value: string) =>
    setDoc(doc(db, 'users', uid), { nickname: value }, { merge: true })
  if (nickname) await setNickname(nickname)

  const bankDoc = (id: string) => doc(db, 'users', uid, 'banks', id)
  return {
    uid,
    db,
    setNickname,
    save: (id: string, version: number, questions: unknown[]) => {
      const batch = writeBatch(db)
      batch.set(bankDoc(id), {
        kind: 'questions',
        name: '計算機概論',
        description: '',
        version,
        nextQuestionNumber: 100,
        createdAt: 1,
        updatedAt: 1,
        count: questions.length,
        chunks: 1,
      })
      batch.set(doc(bankDoc(id), 'chunks', '0'), {
        version,
        data: JSON.stringify(questions),
      })
      return batch.commit()
    },
    removeBank: async (id: string) => {
      const batch = writeBatch(db)
      batch.delete(doc(bankDoc(id), 'chunks', '0'))
      batch.delete(bankDoc(id))
      await batch.commit()
    },
    publish: (bankId: string, version: number | null) =>
      httpsCallable(functions, 'publishBank')({ bankId, version }),
    adminRemove: (bankId: string) =>
      httpsCallable(functions, 'removeBank')({ bankId }),
    join: (id: string) =>
      setDoc(doc(db, 'published', id, 'subscribers', uid), {
        joinedAt: serverTimestamp(),
      }),
    leave: (id: string) =>
      deleteDoc(doc(db, 'published', id, 'subscribers', uid)),
    read: async (id: string) => (await getDoc(doc(db, 'published', id))).data(),
    questions: async (id: string) =>
      (await getDocs(collection(db, 'published', id, 'chunks'))).docs.flatMap(
        (d) => JSON.parse(d.get('data')) as unknown[],
      ),
  }
}

const newId = () =>
  `cb_${(Date.now().toString(36) + (seq++).toString(36)).padStart(12, '0').slice(-12)}`
const question = (id: string, text = '題目') => ({
  type: 'true_false',
  id,
  question: text,
  correctAnswer: true,
})

/** 觸發是非同步的，等到符合為止。 */
const until = (check: () => Promise<void>) =>
  vi.waitFor(check, { timeout: 15_000, interval: 200 })

afterAll(() => Promise.all(apps.map((app) => deleteApp(app))))

describe('分享自訂題庫', { timeout: 30_000 }, () => {
  it('分享、更新、停止、重新分享；已加入的人保留最後發布的版本', async () => {
    const [author, friend, stranger] = await Promise.all([
      user('小安'),
      user(),
      user(),
    ])
    const id = newId()
    await author.save(id, 1, [question('1')])
    await author.publish(id, 1)
    expect(await friend.read(id)).toMatchObject({
      status: 'unlisted',
      author: '小安',
      ownerUid: author.uid,
      version: 1,
      sourceVersion: 1,
      count: 1,
    })
    await friend.join(id)

    // 修改後還沒發布，別人看到的不變
    await author.save(id, 2, [question('1', '改過'), question('2')])
    expect(await friend.questions(id)).toHaveLength(1)
    await author.publish(id, 2)
    expect(await friend.questions(id)).toHaveLength(2)

    await author.publish(id, null)
    expect(await friend.read(id)).toMatchObject({ status: 'frozen', count: 2 })
    expect(await friend.questions(id)).toHaveLength(2)
    await expect(stranger.read(id)).rejects.toThrow()
    await expect(stranger.join(id)).rejects.toThrow()

    await author.publish(id, 2)
    expect(await stranger.read(id)).toMatchObject({
      status: 'unlisted',
      version: 3,
    })
  })

  it('沒有人加入時停止分享，內容真正刪除，之後仍可重新分享', async () => {
    const author = await user('小安')
    const id = newId()
    await author.save(id, 1, [question('1')])
    await author.publish(id, 1)
    await author.publish(id, null)
    expect(await author.read(id)).toEqual({
      status: 'frozen',
      ownerUid: author.uid,
      version: 1,
    })
    expect(await author.questions(id)).toEqual([])
    await author.publish(id, 1)
    expect(await author.read(id)).toMatchObject({
      status: 'unlisted',
      version: 2,
    })
  })

  it('作者刪除題庫後切斷關聯，最後一個人移除後只留標記', async () => {
    const [author, friend] = await Promise.all([user('小安'), user()])
    const id = newId()
    await author.save(id, 1, [question('1')])
    await author.publish(id, 1)
    await friend.join(id)
    await author.removeBank(id)
    await until(async () =>
      expect(await friend.read(id)).toMatchObject({
        status: 'frozen',
        ownerUid: null,
        author: '',
        count: 1,
      }),
    )
    expect(await friend.questions(id)).toHaveLength(1)
    await friend.leave(id)
    await until(async () =>
      expect(await friend.read(id)).toEqual({ status: 'deleted' }),
    )
    // 其他人不能用同一個 ID 分享，讓舊連結指向別的題庫
    await friend.setNickname('阿明')
    await friend.save(id, 1, [question('1')])
    await expect(friend.publish(id, 1)).rejects.toThrow('無法分享')
  })

  it('改暱稱後，已分享的題庫跟著更新', async () => {
    const author = await user('小安')
    const id = newId()
    await author.save(id, 1, [question('1')])
    await author.publish(id, 1)
    for (const [nickname, shown] of [
      ['安安', '安安'],
      ['Practions 官方', ''],
      ['小安', '小安'],
    ]) {
      await author.setNickname(nickname)
      await until(async () =>
        expect((await author.read(id))?.author).toBe(shown),
      )
    }
  })

  it('不符合條件時不能分享', async () => {
    const [author, other] = await Promise.all([user(), user('阿明')])
    const id = newId()
    await author.save(id, 1, [question('1')])
    await expect(author.publish(id, 1)).rejects.toThrow('請先設定暱稱')
    await author.setNickname('Ｐｒａｃｔｉｏｎｓ')
    await expect(author.publish(id, 1)).rejects.toThrow('官方')
    await author.setNickname('小安')
    await expect(author.publish(id, 2)).rejects.toThrow('新的修改')
    await expect(other.publish(id, 1)).rejects.toThrow('找不到')
    await expect(author.publish('ail', 1)).rejects.toThrow('不正確')
    await expect(author.adminRemove(id)).rejects.toThrow('管理員')
    await author.save(id, 2, [{ ...question('1'), correctAnswer: 'yes' }])
    await expect(author.publish(id, 2)).rejects.toThrow('不完整')
    await author.save(id, 3, [question('1'), question('1')])
    await expect(author.publish(id, 3)).rejects.toThrow('不完整')
    expect(await author.read(id)).toBeUndefined()
  })
})

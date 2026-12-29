/**
 * 自訂題庫的分享（published 只有這裡能寫，讀取權限在 firestore.rules）
 *
 * - publishBank：作者開始分享、發布更新或停止分享
 * - removeBank：管理員完全移除，包括停止分享後保留的版本
 * - onBankDeleted：作者刪除題庫（含刪除帳號）後收回分享。用觸發而不是由 App 呼叫，
 *   還沒更新到 v4.6 的裝置刪除題庫時也會生效
 * - onProfileChange：暱稱變更時更新已分享的題庫
 * - onSubscriberRemoved：停止分享的題庫沒有人使用時，刪除保留的題目
 *
 * published/{bankId}.status：
 *   unlisted 以連結分享；frozen 已停止分享，只有加入過的人能讀；
 *   deleted 作者已刪除、也沒有人使用；removed 由管理員移除。後兩者不留內容，只避免 ID 被重複使用
 */
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'
import { setGlobalOptions } from 'firebase-functions'
import {
  onDocumentDeleted,
  onDocumentWritten,
} from 'firebase-functions/firestore'
import { HttpsError, onCall } from 'firebase-functions/https'

initializeApp()
const db = getFirestore()

// 與 Firestore 同一個區域
setGlobalOptions({ region: 'asia-east1', maxInstances: 10 })

// 同 src/data/feedback.ts 與 firestore.rules
const ADMIN_UID = 'TyiEnka3nzYShreb93mlfWBmGUG2'
const MAX_SHARED = 20
const MAX_QUESTIONS = 2000
const MAX_CHARS = 1000
const MAX_CATEGORY = 20
const ID = /^cb_[a-z0-9]{12}$/

const CALL = {
  // 模擬器沒有 App Check
  enforceAppCheck: !process.env.FUNCTIONS_EMULATOR,
  memory: '512MiB',
}
// 觸發失敗時自動重試；內容都可以重複執行
const TRIGGER = { retry: true }

const published = (id) => db.doc(`published/${id}`)

const fail = (code, message) => {
  throw new HttpsError(code, message)
}

const isText = (value) => typeof value === 'string' && value.trim() !== ''
const isIndex = (value, options) =>
  Number.isInteger(value) && value >= 0 && value < options.length

/** 題目格式，規則同 src/schemas/custom-bank.ts。分享出去前擋掉會讓別人的 App 讀不到的內容。 */
function isValidQuestion(q, kind) {
  if (!q || typeof q !== 'object') return false
  if (typeof q.id !== 'string' || !/^[1-9]\d{0,8}$/.test(q.id)) return false
  if ((q.type === 'vocabulary') !== (kind === 'vocabulary')) return false
  if (
    q.category !== undefined &&
    (typeof q.category !== 'string' || q.category.length > MAX_CATEGORY)
  )
    return false
  if (q.type === 'vocabulary')
    return (
      isText(q.english) &&
      isText(q.chinese) &&
      q.english.length + q.chinese.length <= MAX_CHARS
    )
  if (!isText(q.question)) return false
  if (q.type === 'true_false')
    return (
      typeof q.correctAnswer === 'boolean' && q.question.length <= MAX_CHARS
    )
  const { options } = q
  if (
    !Array.isArray(options) ||
    options.length < 2 ||
    options.length > 6 ||
    !options.every(isText) ||
    [q.question, ...options].join('').length > MAX_CHARS
  )
    return false
  if (q.type === 'single_choice') return isIndex(q.correctIndex, options)
  return (
    q.type === 'multiple_choice' &&
    Array.isArray(q.correctIndexes) &&
    q.correctIndexes.length > 0 &&
    q.correctIndexes.every((index) => isIndex(index, options))
  )
}

function isValidContent(chunks, info) {
  try {
    const questions = chunks.flatMap((data) => JSON.parse(data))
    return (
      questions.length === info.count &&
      questions.length > 0 &&
      questions.length <= MAX_QUESTIONS &&
      new Set(questions.map((q) => q?.id)).size === questions.length &&
      questions.every((q) => isValidQuestion(q, info.kind))
    )
  } catch {
    return false
  }
}

const nicknameOf = (snapshot) => {
  const value = snapshot?.get('nickname')
  return typeof value === 'string' ? value.trim() : ''
}

/** 會被誤認為官方的暱稱。 */
const isReserved = (nickname, uid) =>
  uid !== ADMIN_UID && /practions|官方/i.test(nickname.normalize('NFKC'))

/** 刪除題目分塊（交易內，要在所有讀取之後）。 */
const deleteChunks = (tx, id, count, from = 0) => {
  for (let n = from; n < count; n++)
    tx.delete(published(id).collection('chunks').doc(String(n)))
}

/**
 * 停止分享。還有人在使用就保留最後發布的版本，沒有人使用就刪除內容。
 * deleted：作者已刪除題庫，保留的版本不再與作者有關聯。
 */
function freeze(id, uid, deleted) {
  return db.runTransaction(async (tx) => {
    const ref = published(id)
    const doc = await tx.get(ref)
    if (!doc.exists || doc.get('ownerUid') !== uid) return
    const { status, chunks = 0, version } = doc.data()
    if (status === 'removed') {
      if (deleted) tx.update(ref, { ownerUid: null })
      return
    }
    const users = await tx.get(ref.collection('subscribers').limit(1))
    if (!users.empty) {
      tx.update(ref, {
        status: 'frozen',
        ...(deleted && { ownerUid: null, author: '' }),
      })
      return
    }
    deleteChunks(tx, id, chunks)
    // 只是停止分享時留下擁有者，之後才能用同一個連結重新分享
    tx.set(
      ref,
      deleted
        ? { status: 'deleted' }
        : { status: 'frozen', ownerUid: uid, version },
    )
  })
}

/** 開始分享或發布更新：把作者的版本複製到 published。 */
function publish(id, uid, expected) {
  return db.runTransaction(async (tx) => {
    const ref = published(id)
    const source = db.doc(`users/${uid}/banks/${id}`)
    const [info, current, profile, { docs }, shared] = await Promise.all([
      tx.get(source),
      tx.get(ref),
      tx.get(db.doc(`users/${uid}`)),
      tx.get(source.collection('chunks')),
      tx.get(
        db
          .collection('published')
          .where('ownerUid', '==', uid)
          .where('status', 'in', ['public', 'unlisted'])
          .select(),
      ),
    ])
    if (!info.exists)
      fail('not-found', '帳號裡找不到這個題庫，請先等待同步完成。')
    if (current.get('status') === 'removed')
      fail('permission-denied', '這個題庫已由 Practions 移除，無法分享。')
    if (current.exists && current.get('ownerUid') !== uid)
      fail('already-exists', '無法分享這個題庫，請匯出題目後建立新的題庫。')
    const bank = info.data()
    if (bank.version !== expected)
      fail('aborted', '題庫剛有新的修改，請稍後再試一次。')
    const author = nicknameOf(profile)
    if (!author) fail('failed-precondition', '請先設定暱稱再分享。')
    if (isReserved(author, uid))
      fail(
        'failed-precondition',
        '目前的暱稱可能會被誤認為官方帳號，請到個人中心修改後再分享。',
      )
    if (shared.docs.filter((d) => d.id !== id).length >= MAX_SHARED)
      fail('resource-exhausted', `每個帳號最多同時分享 ${MAX_SHARED} 個題庫。`)
    const chunks = docs
      .sort((a, b) => Number(a.id) - Number(b.id))
      .map((d) => d.get('data'))
    if (
      chunks.length !== bank.chunks ||
      docs.some((d) => d.get('version') !== bank.version) ||
      !isValidContent(chunks, bank)
    )
      fail('failed-precondition', '題庫內容不完整，無法分享。')

    const version = (current.get('version') ?? 0) + 1
    tx.set(ref, {
      ownerUid: uid,
      author,
      status: 'unlisted',
      kind: bank.kind,
      name: bank.name,
      description: bank.description,
      version,
      // 作者的版本，用來判斷有沒有還沒發布的修改
      sourceVersion: bank.version,
      count: bank.count,
      chunks: chunks.length,
      updatedAt: Date.now(),
    })
    chunks.forEach((data, n) =>
      tx.set(ref.collection('chunks').doc(String(n)), { version, data }),
    )
    deleteChunks(tx, id, current.get('chunks') ?? 0, chunks.length)
  })
}

/** version：作者目前的版本，與帳號裡的不同就不發布；null 表示停止分享。 */
export const publishBank = onCall(CALL, async ({ auth, data }) => {
  if (!auth) fail('unauthenticated', '請先登入。')
  const { bankId, version } = data ?? {}
  if (!ID.test(bankId) || !(version === null || Number.isInteger(version)))
    fail('invalid-argument', '題庫資料不正確。')
  if (version === null) await freeze(bankId, auth.uid, false)
  else await publish(bankId, auth.uid, version)
})

export const removeBank = onCall(CALL, async ({ auth, data }) => {
  if (auth?.uid !== ADMIN_UID) fail('permission-denied', '只有管理員可以移除。')
  const id = data?.bankId
  if (!ID.test(id)) fail('invalid-argument', '題庫資料不正確。')
  await db.runTransaction(async (tx) => {
    const doc = await tx.get(published(id))
    if (!doc.exists) fail('not-found', '找不到這個題庫。')
    deleteChunks(tx, id, doc.get('chunks') ?? 0)
    // 留下擁有者，作者的題庫設定才能說明原因
    tx.set(published(id), {
      status: 'removed',
      ownerUid: doc.get('ownerUid') ?? null,
    })
  })
})

export const onBankDeleted = onDocumentDeleted(
  { ...TRIGGER, document: 'users/{uid}/banks/{bankId}' },
  async ({ params: { uid, bankId } }) => {
    // 刪除後又重新上傳（另一台裝置還有未同步的修改）：題庫還在，不收回
    if ((await db.doc(`users/${uid}/banks/${bankId}`).get()).exists) return
    await freeze(bankId, uid, true)
    const reports = await db
      .collection('reports')
      .where('bankOwnerUid', '==', uid)
      .where('subjectId', '==', bankId)
      .get()
    const writer = db.bulkWriter()
    reports.forEach((d) => void writer.update(d.ref, { bankOwnerUid: '' }))
    await writer.close()
  },
)

export const onProfileChange = onDocumentWritten(
  { ...TRIGGER, document: 'users/{uid}' },
  async ({ data, params: { uid } }) => {
    if (nicknameOf(data.before) === nicknameOf(data.after)) return
    // 用目前的暱稱，不用事件裡的：連續修改時事件不保證依順序到達
    const nickname = nicknameOf(await db.doc(`users/${uid}`).get())
    const author = isReserved(nickname, uid) ? '' : nickname
    const { docs } = await db
      .collection('published')
      .where('ownerUid', '==', uid)
      .get()
    const batch = db.batch()
    docs
      .filter((d) => typeof d.get('author') === 'string')
      .forEach((d) => batch.update(d.ref, { author }))
    await batch.commit()
  },
)

export const onSubscriberRemoved = onDocumentDeleted(
  { ...TRIGGER, document: 'published/{bankId}/subscribers/{uid}' },
  async ({ params: { bankId } }) => {
    const doc = await published(bankId).get()
    if (doc.get('status') !== 'frozen') return
    // 沒有人使用時才會刪除內容；作者已刪除的 ownerUid 為 null
    const owner = doc.get('ownerUid')
    await freeze(bankId, owner, owner === null)
  },
)

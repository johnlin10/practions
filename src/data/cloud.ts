/**
 * Firebase 登入與雲端紀錄（動態載入，只在登入過或按下登入時才下載）
 *
 * 紀錄存在 users/{uid}/records/{recordId}，資料仍由 historyStore 管理，
 * 這裡只負責登入狀態，以及把 Firestore 接成 historyStore 的 CloudSink。
 * Firestore 開啟 IndexedDB 離線快取：離線也能讀，交卷的寫入會排隊到上線後送出。
 */
import { initializeApp } from 'firebase/app'
import {
  ReCaptchaEnterpriseProvider,
  initializeAppCheck,
} from 'firebase/app-check'
import {
  GoogleAuthProvider,
  connectAuthEmulator,
  deleteUser,
  getAuth,
  getRedirectResult,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
} from 'firebase/auth'
import {
  clearIndexedDbPersistence,
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  getDocsFromServer,
  initializeFirestore,
  onSnapshot,
  orderBy,
  persistentLocalCache,
  persistentMultipleTabManager,
  query,
  serverTimestamp,
  setDoc,
  terminate,
  waitForPendingWrites,
  where,
  writeBatch,
  updateDoc,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore'
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions'
import { STORAGE_KEYS } from '@/types'
import { remove, write } from '@/utils/storage'
import {
  attachCloud,
  detachCloud,
  receiveCloud,
  syncLocalToCloud,
  type CloudEntry,
  type CloudSink,
} from './historyStore'
import { NICKNAME_MAX_LENGTH, patchAuthState, setAuthState } from './authStore'
import type { FeedbackInput, FeedbackStatus, Report } from './feedback'
import { clearSpelling, receiveSpelling } from './spelling'
import {
  attachEnrollmentCloud,
  clearEnrollment,
  detachEnrollmentCloud,
  getListedCustomIds,
  receiveCustomEnrollment,
  receiveEnrollment,
} from './enrollmentStore'
import { bankRemote, removeAllBanks, watchBanks } from './cloudBanks'
import {
  callShared,
  fetchShared as fetchSharedFrom,
  joinShared as joinSharedAs,
  leaveShared as leaveSharedAs,
  loadShared as loadSharedFrom,
  watchShares,
} from './cloudShared'
import { clearCustomBanks, getCustomBank } from './customBankStore'
import { receiveShares, syncJoinedBanks } from './sharedBanks'
import {
  attachBankCloud,
  detachBankCloud,
  failCloudBanks,
  receiveCloudBanks,
} from './customBankSync'
import {
  checkConnection,
  isOnline,
  onConnectionChange,
} from '@/utils/connection'
import { detachTourCloud, receiveTourSeen } from './tourStore'

// 本機測試：VITE_FIREBASE_EMULATOR=1 時改連 Firebase 模擬器，不會碰到正式資料
const emulated = import.meta.env.DEV && import.meta.env.VITE_FIREBASE_EMULATOR

const app = initializeApp({
  apiKey: 'AIzaSyBomeNW605CZk-RN7LSQ7krjNfPUXaiLGo',
  // 部署後用目前網域：登入流程同源，Safari 擋第三方儲存時整頁導向登入才能運作
  // （Firebase Hosting 在每個網域都提供 /__/auth/handler）
  authDomain:
    location.hostname === 'localhost'
      ? 'practions-22f27.firebaseapp.com'
      : location.host,
  projectId: emulated ? 'demo-practions' : 'practions-22f27',
  appId: '1:980630113104:web:f9c23048e14dc032b9ba55',
})

// App Check 的 reCAPTCHA Enterprise 網站金鑰（公開資訊，只能在登記的網域使用）。
// 沒有填就不啟用，分享用的 Cloud Functions 會拒絕請求；Firestore 目前只觀察、不強制
const APP_CHECK_KEY = '6Lexo1EuAAAAAGhPJLSjzPYdhY7hI4sVY77GJwS6'
if (APP_CHECK_KEY && !emulated) {
  // 本機開發：在主控台登記瀏覽器 console 印出的偵錯憑證
  if (import.meta.env.DEV)
    Object.assign(self, { FIREBASE_APPCHECK_DEBUG_TOKEN: true })
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(APP_CHECK_KEY),
    isTokenAutoRefreshEnabled: true,
  })
}

const auth = getAuth(app)
const functions = getFunctions(app, 'asia-east1')
const db = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager(),
  }),
})

if (emulated) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099')
  connectFirestoreEmulator(db, '127.0.0.1', 8080)
  connectFunctionsEmulator(functions, '127.0.0.1', 5001)
}

// 單次批次上限 500 筆；刪除只有 id，以筆數分批（寫入由 historyStore 依大小分好批）
const BATCH_SIZE = 100

let unsubscribe: Unsubscribe | null = null
let unsubscribeProfile: Unsubscribe | null = null
let unsubscribeBanks: Unsubscribe | null = null
let unsubscribeShares: Unsubscribe | null = null
let started = false
// 正在整頁導向登入：Firebase 啟動時回報的「未登入」不能清掉導向前寫入的旗標
let redirecting = false
// 最近一次雲端快照的狀態：fromCache 表示資料還沒跟伺服器確認過
let lastMeta = { fromCache: true, hasPendingWrites: false }

/** 依快照狀態與網路狀態更新同步狀態。 */
function updateSync(): void {
  if (!unsubscribe) return
  const { fromCache, hasPendingWrites } = lastMeta
  if (!isOnline()) patchAuthState({ sync: 'offline' })
  // 還沒跟伺服器確認過（剛開啟、正在重新連線）或有紀錄在上傳
  else if (fromCache || hasPendingWrites) patchAuthState({ sync: 'syncing' })
  else patchAuthState({ sync: 'synced' })
}

function recordsOf(uid: string) {
  return collection(db, 'users', uid, 'records')
}

function profileDoc(uid: string) {
  return doc(db, 'users', uid)
}

function sinkFor(uid: string): CloudSink {
  return {
    save: (entries: CloudEntry[]) => {
      const batch = writeBatch(db)
      entries.forEach(({ id, date, data }) =>
        batch.set(doc(recordsOf(uid), id), { date, data }),
      )
      return batch.commit()
    },
    remove: async (ids: string[]) => {
      const commits: Promise<void>[] = []
      for (let i = 0; i < ids.length; i += BATCH_SIZE) {
        const batch = writeBatch(db)
        ids
          .slice(i, i + BATCH_SIZE)
          .forEach((id) => batch.delete(doc(recordsOf(uid), id)))
        commits.push(batch.commit())
      }
      await Promise.all(commits)
    },
  }
}

/** 登入後把本機紀錄併入雲端；失敗時保留本機存檔，下次開啟再試。 */
async function syncLocal(): Promise<void> {
  try {
    await syncLocalToCloud()
  } catch (error) {
    console.error('[cloud] 本機紀錄同步失敗，保留本機存檔：', error)
  }
}

/** 停止監聽雲端資料。 */
function stopWatching(): void {
  unsubscribe?.()
  unsubscribe = null
  unsubscribeProfile?.()
  unsubscribeProfile = null
  unsubscribeBanks?.()
  unsubscribeBanks = null
  detachBankCloud()
  unsubscribeShares?.()
  unsubscribeShares = null
  receiveShares(new Map())
}

/** 開始監聽登入狀態（可重複呼叫）。 */
export function start(): void {
  if (started) return
  started = true

  getRedirectResult(auth).catch((error) => {
    console.error('[cloud] 導向登入失敗：', error)
    patchAuthState({ error: '登入失敗，請再試一次' })
  })

  // 網路斷線或恢復時 Firestore 不一定立刻通知，自己再更新一次
  onConnectionChange(updateSync)
  for (const event of ['online', 'offline'])
    window.addEventListener(event, () => {
      updateSync()
      if (auth.currentUser) void checkConnection()
    })

  onAuthStateChanged(auth, (user) => {
    stopWatching()

    if (!user) {
      if (!redirecting) remove(STORAGE_KEYS.SIGNED_IN)
      detachCloud()
      detachEnrollmentCloud()
      detachTourCloud()
      setAuthState({ status: 'guest' })
      return
    }

    write(STORAGE_KEYS.SIGNED_IN, true)
    setAuthState({
      status: 'signed-in',
      uid: user.uid,
      email: user.email ?? '',
      displayName: user.displayName ?? undefined,
      photoURL: user.photoURL ?? undefined,
      sync: navigator.onLine ? 'syncing' : 'offline',
    })
    attachCloud(sinkFor(user.uid))
    attachEnrollmentCloud()

    unsubscribeProfile = onSnapshot(
      profileDoc(user.uid),
      (snapshot) => {
        const data = snapshot.exists() ? snapshot.data() : undefined
        const raw = data?.nickname
        const nickname = typeof raw === 'string' ? raw.trim() : ''
        patchAuthState({ nickname })
        // 報考 Spelling 的設定：合併寫入，不動到暱稱
        receiveSpelling(data?.spelling, (spelling) => {
          setDoc(profileDoc(user.uid), { spelling }, { merge: true }).catch(
            (error) => console.warn('[cloud] 儲存 Spelling 設定失敗：', error),
          )
        })
        // 看過 4.0 導覽：要在題庫清單之前，題庫清單到了就會判斷要不要出現導覽
        receiveTourSeen(data?.tourV4, () => {
          setDoc(profileDoc(user.uid), { tourV4: true }, { merge: true }).catch(
            (error) => console.warn('[cloud] 儲存導覽紀錄失敗：', error),
          )
        })
        // 已加入的題庫與當前題庫：合併寫入，不動到暱稱與 Spelling
        receiveEnrollment(data?.enrollment, (enrollment) => {
          setDoc(profileDoc(user.uid), { enrollment }, { merge: true }).catch(
            (error) => console.warn('[cloud] 儲存題庫清單失敗：', error),
          )
        })
        // 離線且沒有快取：還不知道帳號裡有什麼，等連線後再合併，避免蓋掉雲端的清單
        if (!data && snapshot.metadata.fromCache) return
        // 自訂題庫的清單另外存一欄，舊版才不會把不認得的題庫濾掉
        receiveCustomEnrollment(data?.customBanks, (customBanks) => {
          setDoc(profileDoc(user.uid), { customBanks }, { merge: true }).catch(
            (error) => console.warn('[cloud] 儲存自訂題庫清單失敗：', error),
          )
        })
      },
      (error) => {
        // 讀取失敗（例如規則尚未部署）時不影響測驗紀錄同步，維持 Google 顯示名稱
        console.warn('[cloud] 讀取個人資料失敗：', error)
        detachEnrollmentCloud()
        detachTourCloud()
      },
    )

    attachBankCloud(bankRemote(db, user.uid))
    unsubscribeBanks = watchBanks(
      db,
      user.uid,
      (banks) => {
        receiveCloudBanks(banks)
        void syncJoinedBanks()
      },
      failCloudBanks,
    )
    unsubscribeShares = watchShares(db, user.uid, receiveShares, (error) =>
      console.warn('[cloud] 讀取分享狀態失敗：', error),
    )

    let first = true
    unsubscribe = onSnapshot(
      query(recordsOf(user.uid), orderBy('date')),
      // 含 metadata 變化：寫入被伺服器確認時也會通知，用來顯示同步狀態
      { includeMetadataChanges: true },
      (snapshot) => {
        receiveCloud(snapshot.docs.map((d) => d.get('data') as string))
        // 原本連著、現在變成快取資料：可能斷線了，實際確認一次
        if (snapshot.metadata.fromCache && !lastMeta.fromCache)
          void checkConnection()
        lastMeta = snapshot.metadata
        updateSync()
        if (first) {
          first = false
          void syncLocal()
        }
      },
      (error) => {
        // 讀不到雲端時改回本機，這段期間的新紀錄下次登入會同步
        console.error('[cloud] 讀取雲端紀錄失敗：', error)
        detachCloud()
        patchAuthState({ error: '無法讀取雲端紀錄，紀錄暫存在這台裝置' })
      },
    )
  })
}

// 主畫面 App（standalone）的彈出視窗回不到 App
function isStandalone(): boolean {
  return (
    matchMedia('(display-mode: standalone)').matches ||
    (navigator as { standalone?: boolean }).standalone === true
  )
}

/**
 * 登入失敗的訊息。Firebase 登入前會檢查網域是否已授權，並記住第一次的結果（含失敗）：
 * 連線失敗後，就算恢復網路，之後每次登入都會失敗，要重新開啟頁面才會再檢查。
 */
function signInError(error: unknown): Error {
  const network =
    (error as { code?: string }).code === 'auth/network-request-failed'
  return Object.assign(
    new Error(
      network
        ? '無法連線到 Google，請確認網路後重新開啟 App 再登入'
        : '登入失敗，請再試一次',
    ),
    { cause: error },
  )
}

/** 使用 Google 登入：一般瀏覽器用彈出視窗，主畫面 App 用整頁導向。 */
export async function signIn(): Promise<void> {
  start()
  const provider = new GoogleAuthProvider()
  const standalone = isStandalone()
  const redirect = async (): Promise<void> => {
    // 導向回來時才會載入 Firebase 接手登入結果；取消登入時會在 start() 清掉
    redirecting = true
    write(STORAGE_KEYS.SIGNED_IN, true)
    try {
      await signInWithRedirect(auth, provider)
    } catch (error) {
      redirecting = false
      remove(STORAGE_KEYS.SIGNED_IN)
      console.error('[cloud] 登入失敗：', error)
      throw signInError(error)
    }
  }
  // 已經是登入狀態（例如導向登入剛完成）就不再登入一次
  await auth.authStateReady()
  if (auth.currentUser) return
  if (standalone) return redirect()
  try {
    await signInWithPopup(auth, provider)
  } catch (error) {
    const code = (error as { code?: string }).code
    if (code === 'auth/popup-blocked') return redirect()
    if (
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request'
    )
      return
    console.error('[cloud] 登入失敗：', error)
    throw signInError(error)
  }
}

/** 等尚未上傳的紀錄送出；5 秒內送不完就丟出錯誤。 */
async function flushPendingWrites(message: string): Promise<void> {
  const timeout = new Promise<'timeout'>((resolve) =>
    setTimeout(() => resolve('timeout'), 5000),
  )
  if ((await Promise.race([waitForPendingWrites(db), timeout])) === 'timeout') {
    throw new Error(message)
  }
}

/** 清除這個瀏覽器的雲端快取並重新整理（terminate 後 Firestore 無法再使用）。 */
async function resetAndReload(): Promise<void> {
  await terminate(db)
  // ponytail: 其他分頁開著時無法清除快取，資料仍受登入規則保護；要徹底清除需關閉其他分頁
  await clearIndexedDbPersistence(db).catch(() => {})
  location.reload()
}

/** 更新使用者在 Practions 的暱稱（留空表示恢復為 Google 帳號名稱）。 */
export async function updateNickname(rawNickname: string): Promise<void> {
  const user = auth.currentUser
  if (!user) throw new Error('請先登入')
  if (!navigator.onLine) throw new Error('目前沒有網路，請連上網路後再修改暱稱')
  const nickname = rawNickname.trim()
  if (nickname.length > NICKNAME_MAX_LENGTH) {
    throw new Error(`暱稱最多 ${NICKNAME_MAX_LENGTH} 個字`)
  }
  try {
    // 合併寫入：同一份文件還存著報考 Spelling 的設定
    await setDoc(profileDoc(user.uid), { nickname }, { merge: true })
    patchAuthState({ nickname })
  } catch (error) {
    console.error('[cloud] 更新暱稱失敗：', error)
    throw Object.assign(new Error('儲存暱稱失敗，請稍後再試'), {
      cause: error,
    })
  }
}

/* ------------------------------ 分享的自訂題庫 ------------------------------ */

const currentUid = (): string => {
  if (!auth.currentUser) throw new Error('請先登入')
  return auth.currentUser.uid
}

export const fetchShared = (id: string) => fetchSharedFrom(db, id)
export const loadShared = (id: string) => loadSharedFrom(db, id)
export const joinShared = async (id: string): Promise<void> =>
  joinSharedAs(db, id, currentUid())
export const leaveShared = async (id: string): Promise<void> =>
  leaveSharedAs(db, id, currentUid())

/** 開始分享或發布更新；version 為 null 時停止分享。 */
export const publishBank = (
  bankId: string,
  version: number | null,
): Promise<void> => callShared(functions, 'publishBank', { bankId, version })

/** 管理員：完全移除分享的題庫，包括停止分享後保留的版本。 */
export const removeSharedBank = (bankId: string): Promise<void> =>
  callShared(functions, 'removeBank', { bankId })

/**
 * 送出回報。離線時寫入會排隊到上線後送出，回傳 'queued'；
 * 線上時等伺服器確認（規則拒絕會丟出錯誤）。
 */
export async function submitFeedback(
  input: FeedbackInput,
): Promise<'sent' | 'queued'> {
  const user = auth.currentUser
  if (!user) throw new Error('請先登入')
  const pending = setDoc(doc(collection(db, 'reports')), {
    ...input,
    uid: user.uid,
    status: 'new',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
  if (!navigator.onLine) {
    pending.catch((error) => console.error('[cloud] 回報送出失敗：', error))
    return 'queued'
  }
  try {
    await pending
    return 'sent'
  } catch (error) {
    console.error('[cloud] 回報送出失敗：', error)
    throw Object.assign(new Error('送出失敗，請稍後再試'), { cause: error })
  }
}

/** Firestore 文件轉成 Report；伺服器時間還沒回來（剛寫入）時用現在時間。 */
function toReport(id: string, data: Record<string, unknown>): Report {
  const time = (value: unknown) =>
    (value as Timestamp | null)?.toDate?.() ?? new Date()
  return {
    ...(data as Omit<Report, 'id' | 'createdAt' | 'updatedAt'>),
    id,
    // Beta 5 之前的回報沒有這幾個欄位
    issue:
      typeof data.issue === 'string' ? (data.issue as Report['issue']) : '',
    answer: typeof data.answer === 'string' ? data.answer : '',
    expected: typeof data.expected === 'string' ? data.expected : '',
    reply: typeof data.reply === 'string' ? data.reply : '',
    createdAt: time(data.createdAt),
    updatedAt: time(data.updatedAt),
  }
}

/** 同學：即時監聽自己的回報（新的在前）。回傳取消監聽的函式。 */
export function watchMyReports(
  uid: string,
  onChange: (reports: Report[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(
      collection(db, 'reports'),
      where('uid', '==', uid),
      orderBy('createdAt', 'desc'),
    ),
    (snapshot) => onChange(snapshot.docs.map((d) => toReport(d.id, d.data()))),
    onError,
  )
}

/** 管理員：即時監聽全部回報（新的在前）。回傳取消監聽的函式。 */
export function watchAllReports(
  onChange: (reports: Report[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'reports'), orderBy('createdAt', 'desc')),
    (snapshot) => onChange(snapshot.docs.map((d) => toReport(d.id, d.data()))),
    onError,
  )
}

/** 管理員：更新回報的階段與回覆。 */
export async function updateReport(
  id: string,
  patch: { status: FeedbackStatus; reply: string },
): Promise<void> {
  if (!navigator.onLine) throw new Error('目前沒有網路，請連上網路後再儲存')
  try {
    await updateDoc(doc(db, 'reports', id), {
      ...patch,
      updatedAt: serverTimestamp(),
    })
  } catch (error) {
    console.error('[cloud] 更新回報失敗：', error)
    throw Object.assign(new Error('儲存失敗，請稍後再試'), { cause: error })
  }
}

/** 管理員：刪除回報。 */
export async function deleteReport(id: string): Promise<void> {
  if (!navigator.onLine) throw new Error('目前沒有網路，請連上網路後再刪除')
  await deleteDoc(doc(db, 'reports', id))
}

/** 管理員：讀取回報者的暱稱（沒設定暱稱的不會出現在結果裡）。 */
export async function getNicknames(
  uids: string[],
): Promise<Map<string, string>> {
  const entries = await Promise.all(
    uids.map(async (uid) => {
      const snapshot = await getDoc(profileDoc(uid)).catch(() => null)
      const nickname = snapshot?.get('nickname')
      return [uid, typeof nickname === 'string' ? nickname.trim() : ''] as const
    }),
  )
  return new Map(entries.filter(([, nickname]) => nickname))
}

/** 登出並清除這個瀏覽器的雲端快取，共用電腦的下一位使用者看不到紀錄。 */
export async function signOut(): Promise<void> {
  // 尚未上傳的紀錄會隨快取一起清掉，先確認都送出了
  await flushPendingWrites('還有紀錄尚未上傳到雲端，請連上網路後再登出')
  stopWatching()
  await firebaseSignOut(auth)
  clearSpelling()
  clearEnrollment()
  await clearCustomBanks()
  await resetAndReload()
}

// Firebase 刪除帳號要求最近登入過（約 5 分鐘內）
const RECENT_LOGIN_MS = 5 * 60 * 1000

/**
 * 刪除帳號：雲端紀錄、回報、Firebase 帳號、這台裝置上的紀錄全部清除，完成後重新整理。
 * 先確認身分再刪除，避免紀錄刪了帳號卻刪不掉。使用者取消確認身分時回傳 false。
 */
export async function deleteAccount(): Promise<boolean> {
  const user = auth.currentUser
  if (!user) throw new Error('請先登入')
  if (!navigator.onLine) throw new Error('請連上網路後再刪除帳號')

  const lastSignIn = Date.parse(user.metadata.lastSignInTime ?? '')
  if (!(Date.now() - lastSignIn < RECENT_LOGIN_MS)) {
    // ponytail: 主畫面 App 無法用彈出視窗確認身分，請使用者重新登入；要免重登需改用導向並在回來後接續刪除
    if (isStandalone()) {
      throw new Error(
        '為了確認是您本人，請先登出再重新登入，然後在 5 分鐘內刪除帳號。',
      )
    }
    try {
      await reauthenticateWithPopup(user, new GoogleAuthProvider())
    } catch (error) {
      const code = (error as { code?: string }).code
      if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      )
        return false
      if (code === 'auth/user-mismatch')
        throw Object.assign(new Error('請選擇目前登入的 Google 帳號'), {
          cause: error,
        })
      console.error('[cloud] 確認身分失敗：', error)
      throw Object.assign(new Error('無法確認身分，請再試一次'), {
        cause: error,
      })
    }
  }

  try {
    // 排隊中的寫入先送出，再以伺服器上的資料為準刪除全部紀錄
    await flushPendingWrites('還有紀錄尚未上傳，請確認網路連線後再試一次')
    const snapshot = await getDocsFromServer(recordsOf(user.uid))
    await sinkFor(user.uid).remove(snapshot.docs.map((d) => d.id))
    // 加入的別人的題庫：留著紀錄的話，作者停止分享後內容不會真正刪除
    await Promise.all(
      getListedCustomIds()
        .filter((id) => !getCustomBank(id))
        .map((id) => leaveSharedAs(db, id, user.uid)),
    )
    // 自訂題庫：先停止同步，否則會把刪除當成其他裝置的修改
    unsubscribeBanks?.()
    unsubscribeBanks = null
    detachBankCloud()
    await removeAllBanks(db, user.uid)
    // 回報也一併刪除
    const reports = await getDocsFromServer(
      query(collection(db, 'reports'), where('uid', '==', user.uid)),
    )
    await Promise.all(reports.docs.map((d) => deleteDoc(d.ref)))
    // 先停止監聽，否則會把導覽紀錄寫回剛刪除的文件
    stopWatching()
    await deleteDoc(profileDoc(user.uid)).catch(() => {})
    await deleteUser(user)
  } catch (error) {
    console.error('[cloud] 刪除帳號失敗：', error)
    throw Object.assign(new Error('刪除帳號失敗，請再試一次'), { cause: error })
  }

  remove(STORAGE_KEYS.QUIZ_HISTORY)
  remove(STORAGE_KEYS.QUESTION_SNAPSHOTS)
  remove(STORAGE_KEYS.SIGNED_IN)
  clearSpelling()
  clearEnrollment()
  await clearCustomBanks()
  await resetAndReload()
  return true
}

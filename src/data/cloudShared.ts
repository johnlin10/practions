/**
 * 分享的自訂題庫在 Firestore 的讀寫（只由 cloud.ts 載入）
 *
 * published/{bankId} 只有 Cloud Functions 能寫（functions/index.js），這裡負責讀取、加入與呼叫 Functions。
 */
import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocsFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore'
import { httpsCallable, type Functions } from 'firebase/functions'
import { joinedBankSchema, type JoinedBank } from '@/schemas/custom-bank'
import type { Question } from '@/types/questions'
import type { Share, SharedInfo } from './sharedBanks'

const publishedDoc = (db: Firestore, id: string) => doc(db, 'published', id)

/** 讀取分享的題庫資訊（不含題目）。 */
export async function fetchShared(
  db: Firestore,
  id: string,
): Promise<SharedInfo> {
  let data: Record<string, unknown> | undefined
  try {
    data = (await getDocFromServer(publishedDoc(db, id))).data()
  } catch (error) {
    // 已停止分享，而且沒有加入過
    if ((error as { code?: string }).code === 'permission-denied')
      return { status: 'stopped' }
    throw error
  }
  if (data?.status === 'removed') return { status: 'removed' }
  // 沒有題目：從沒分享過、作者已刪除，或停止分享時沒有人加入
  if (!data?.chunks)
    return { status: 'stopped', deleted: data?.status === 'deleted' }
  return {
    status: data.status === 'frozen' ? 'stopped' : 'active',
    version: data.version as number,
    author: data.author as string,
    ownerUid: data.ownerUid as string | null,
    readable: true,
  }
}

/** 讀取分享的題庫，包含全部題目。 */
export async function loadShared(
  db: Firestore,
  id: string,
): Promise<JoinedBank> {
  const [info, { docs }] = await Promise.all([
    getDocFromServer(publishedDoc(db, id)),
    getDocsFromServer(collection(publishedDoc(db, id), 'chunks')),
  ])
  const data = info.data()
  // 兩次讀取之間作者又發布了更新：題目與資訊對不上，下次再讀
  if (
    !data?.chunks ||
    docs.length !== data.chunks ||
    docs.some((d) => d.get('version') !== data.version)
  )
    throw new Error('題庫正在更新')
  const questions = docs
    .sort((a, b) => Number(a.id) - Number(b.id))
    .flatMap((d) => JSON.parse(d.get('data') as string) as Question[])
  return joinedBankSchema.parse({
    bank: {
      ...data,
      id,
      questions,
      createdAt: data.updatedAt,
      nextQuestionNumber: Math.max(0, ...questions.map((q) => +q.id)) + 1,
    },
    author: data.author,
    ownerUid: data.ownerUid,
    stopped: data.status === 'frozen',
  })
}

const subscriberDoc = (db: Firestore, id: string, uid: string) =>
  doc(publishedDoc(db, id), 'subscribers', uid)

/** 記下加入了這個題庫，停止分享後才能繼續從雲端讀取。 */
export const joinShared = (db: Firestore, id: string, uid: string) =>
  setDoc(subscriberDoc(db, id, uid), { joinedAt: serverTimestamp() })

export const leaveShared = (db: Firestore, id: string, uid: string) =>
  deleteDoc(subscriberDoc(db, id, uid))

/** 即時監聽自己分享的題庫。 */
export function watchShares(
  db: Firestore,
  uid: string,
  onChange: (shares: Map<string, Share>) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'published'), where('ownerUid', '==', uid)),
    (snapshot) =>
      onChange(
        new Map(
          snapshot.docs.map((d) => [
            d.id,
            {
              status: d.get('status') as Share['status'],
              sourceVersion: d.get('sourceVersion') as number | undefined,
            },
          ]),
        ),
      ),
    onError,
  )
}

/** 呼叫 Cloud Functions。Functions 自己寫的訊息是中文，其他（斷線、逾時）換成一般說明。 */
export async function callShared(
  functions: Functions,
  name: 'publishBank' | 'removeBank',
  data: { bankId: string; version?: number | null },
): Promise<void> {
  try {
    await httpsCallable(functions, name, { timeout: 30_000 })(data)
  } catch (error) {
    console.error(`[cloud] ${name} 失敗：`, error)
    const { message } = error as Error
    throw Object.assign(
      new Error(
        /[\u4e00-\u9fff]/.test(message)
          ? message
          : '目前無法連線，請稍後再試一次。',
      ),
      { cause: error },
    )
  }
}

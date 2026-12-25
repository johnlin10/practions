/**
 * 自訂題庫在 Firestore 的讀寫（只由 cloud.ts 載入）
 *
 * users/{uid}/banks/{bankId} 存資訊與版本號，題目依大小分塊放在 chunks/{n}。
 * 用交易寫入：先讀伺服器上的版本，與預期不同就不寫；交易不會離線排隊，
 * 所以不會在很久之後才送出，蓋掉其他裝置的修改。
 */
import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  onSnapshot,
  runTransaction,
  writeBatch,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore'
import { customBankSchema, type CustomBank } from '@/schemas/custom-bank'
import type { Question } from '@/types/questions'
import { CustomBankConflictError } from './customBankStore'
import type { BankRemote, CloudBank } from './customBankSync'

// Firestore 單份文件上限 1 MiB，留空間給其他欄位
export const CHUNK_BYTES = 600 * 1024
// 網路不穩時交易會一直重試，超過就先回報失敗
const TIMEOUT_MS = 20_000

/** 題目依實際位元組數分塊，每塊是 JSON 陣列。 */
export function splitQuestions(questions: readonly Question[]): string[] {
  const encoder = new TextEncoder()
  const chunks: string[][] = []
  let size = Infinity
  for (const question of questions) {
    const json = JSON.stringify(question)
    const bytes = encoder.encode(json).length + 1
    if (size + bytes > CHUNK_BYTES) {
      chunks.push([])
      size = 2
    }
    chunks[chunks.length - 1].push(json)
    size += bytes
  }
  return chunks.map((items) => `[${items.join(',')}]`)
}

/** expired：逾時後為 true，還在重試的寫入要停下來，否則回報失敗後又存進去。 */
function withTimeout<T>(
  work: (expired: () => boolean) => Promise<T>,
): Promise<T> {
  let done = false
  let timer: ReturnType<typeof setTimeout>
  return Promise.race([
    work(() => done),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        done = true
        reject(new Error('連線逾時'))
      }, TIMEOUT_MS)
    }),
  ]).finally(() => clearTimeout(timer))
}

const banksOf = (db: Firestore, uid: string) =>
  collection(db, 'users', uid, 'banks')

export function bankRemote(db: Firestore, uid: string): BankRemote {
  const bankDoc = (id: string) => doc(banksOf(db, uid), id)
  const chunksOf = (id: string) => collection(bankDoc(id), 'chunks')

  return {
    uid,
    save: (bank, base) =>
      withTimeout((expired) =>
        runTransaction(db, async (tx) => {
          const snapshot = await tx.get(bankDoc(bank.id))
          if (expired()) throw new Error('連線逾時')
          const current = snapshot.exists() ? snapshot.get('version') : null
          if (current !== base) throw new CustomBankConflictError()
          const chunks = splitQuestions(bank.questions)
          const { kind, name, description, version } = bank
          const { nextQuestionNumber, createdAt, updatedAt } = bank
          tx.set(bankDoc(bank.id), {
            kind,
            name,
            description,
            version,
            nextQuestionNumber,
            createdAt,
            updatedAt,
            count: bank.questions.length,
            chunks: chunks.length,
          })
          chunks.forEach((data, n) =>
            tx.set(doc(chunksOf(bank.id), String(n)), { version, data }),
          )
          const old = snapshot.exists() ? (snapshot.get('chunks') as number) : 0
          for (let n = chunks.length; n < old; n++)
            tx.delete(doc(chunksOf(bank.id), String(n)))
        }),
      ),
    load: (id) =>
      withTimeout(async (): Promise<CustomBank | null> => {
        const snapshot = await getDocFromServer(bankDoc(id))
        if (!snapshot.exists()) return null
        const info = snapshot.data()
        const { docs } = await getDocsFromServer(chunksOf(id))
        // 兩次讀取之間又有新版本：題目與資訊對不上，等下一次通知再讀
        if (
          docs.length !== info.chunks ||
          docs.some((d) => d.get('version') !== info.version)
        )
          throw new Error('題庫正在更新')
        const questions = docs
          .sort((a, b) => Number(a.id) - Number(b.id))
          .flatMap((d) => JSON.parse(d.get('data') as string) as unknown[])
        return customBankSchema.parse({ ...info, id, questions })
      }),
    remove: (id) =>
      withTimeout(async () => {
        const { docs } = await getDocsFromServer(chunksOf(id))
        const batch = writeBatch(db)
        docs.forEach((d) => batch.delete(d.ref))
        batch.delete(bankDoc(id))
        await batch.commit()
      }),
  }
}

/** 即時監聽帳號裡的題庫資訊。只回報伺服器確認過的內容。 */
export function watchBanks(
  db: Firestore,
  uid: string,
  onChange: (banks: CloudBank[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    banksOf(db, uid),
    { includeMetadataChanges: true },
    (snapshot) => {
      if (snapshot.metadata.fromCache) return
      onChange(
        snapshot.docs.map((d) => ({
          id: d.id,
          version: d.get('version') as number,
          nextQuestionNumber: d.get('nextQuestionNumber') as number,
          count: d.get('count') as number,
          updatedAt: d.get('updatedAt') as number,
        })),
      )
    },
    onError,
  )
}

/** 刪除帳號：刪除雲端的所有自訂題庫。 */
export async function removeAllBanks(
  db: Firestore,
  uid: string,
): Promise<void> {
  const { docs } = await getDocsFromServer(banksOf(db, uid))
  const { remove } = bankRemote(db, uid)
  for (const { id } of docs) await remove(id)
}

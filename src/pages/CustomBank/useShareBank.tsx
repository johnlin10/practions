import React, { useState } from 'react'
import Modal from '@/components/Modal/Modal'
import {
  NICKNAME_MAX_LENGTH,
  signIn,
  updateNickname,
  useAuth,
} from '@/data/authStore'
import type { BankSyncStatus } from '@/data/customBankSync'
import {
  isSharing,
  loadShareDiff,
  publishBank,
  shareUrl,
  stopSharing,
  useShares,
  type ShareDiff,
} from '@/data/sharedBanks'
import {
  CUSTOM_BANK_LIMITS,
  isPlayable,
  type CustomBank,
} from '@/schemas/custom-bank'
import { showAlert, showConfirm } from '@/utils/dialog'
import '../Me/Me.scss'

type Step = 'nickname' | 'confirm' | 'publish'

interface ShareBank {
  sharing: boolean
  // 有修改還沒發布
  dirty: boolean
  // 狀態列：發布更新
  openPublish: () => void
  // 設定頁的「分享」
  section: React.ReactElement
  modals: React.ReactElement
}

const alertError = (title: string, error: unknown): void =>
  void showAlert((error as Error).message, { title })

/** 分享連結：手機打開系統的分享選單，不支援時改為複製。 */
export async function sendBankLink(
  bank: Pick<CustomBank, 'id' | 'name'>,
): Promise<void> {
  const url = shareUrl(bank.id)
  if (!navigator.share) return copyLink(url)
  try {
    await navigator.share({ title: bank.name, url })
  } catch (error) {
    // 使用者關閉分享選單
    if ((error as Error).name !== 'AbortError') await copyLink(url)
  }
}

async function copyLink(url: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(url)
    await showAlert('可以貼到聊天室或作業公告，知道連結的人都能加入。', {
      title: '已複製連結',
    })
  } catch {
    // 瀏覽器不允許寫入剪貼簿
    await showAlert(url, { title: '請手動複製連結' })
  }
}

/**
 * [hook] useShareBank
 * 作者分享題庫的操作：設定暱稱、確認、發布更新與停止分享，供編輯題庫頁使用
 */
export function useShareBank(
  bank: CustomBank | undefined,
  syncStatus: BankSyncStatus,
): ShareBank {
  const auth = useAuth()
  const share = useShares().get(bank?.id ?? '')
  const sharing = isSharing(share)
  const dirty = sharing && share?.sourceVersion !== bank?.version
  // 關閉時只改 open，保留內容播放關閉動畫
  const [step, setStep] = useState<Step>('confirm')
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [nickname, setNickname] = useState('')
  const [error, setError] = useState('')
  const [diff, setDiff] = useState<ShareDiff>()
  // 剛複製連結：按鈕短暫顯示已複製
  const [copied, setCopied] = useState(false)

  const show = (next: Step): void => {
    setStep(next)
    setError('')
    setOpen(true)
  }
  const close = (): void => {
    if (!busy) setOpen(false)
  }

  /** 開始分享與發布更新前的檢查，不能進行時說明原因。 */
  const canPublish = (): boolean => {
    if (!bank) return false
    const reason = !isPlayable(bank)
      ? bank.kind === 'vocabulary'
        ? `至少需要 ${CUSTOM_BANK_LIMITS.minWords} 個不同的單字才能分享。`
        : '新增題目後才能分享。'
      : syncStatus === 'offline' || syncStatus === 'waiting'
        ? '連上網路後再試一次。'
        : syncStatus === 'conflict'
          ? '這個題庫在其他裝置也有修改，請先選擇要保留的版本。'
          : syncStatus !== 'synced'
            ? '題庫尚未同步到帳號，請稍後再試一次。'
            : ''
    if (reason) void showAlert(reason, { title: '目前無法分享' })
    return !reason
  }

  const start = async (): Promise<void> => {
    if (auth.status === 'guest') {
      // 登入後題庫要先同步，由使用者再按一次
      await showConfirm(
        '登入後，題庫會保存到帳號，並可以用連結分享給其他人。',
        {
          title: '分享題庫需要登入',
          confirmText: 'Google 登入',
          onConfirm: () =>
            void signIn().catch((e) => alertError('無法登入', e)),
        },
      )
      return
    }
    if (!canPublish()) return
    setNickname('')
    show(auth.nickname?.trim() ? 'confirm' : 'nickname')
  }

  const saveNickname = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault()
    if (busy || !nickname.trim()) return
    setBusy(true)
    try {
      await updateNickname(nickname)
      show('confirm')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const openPublish = async (): Promise<void> => {
    if (!bank || !canPublish()) return
    setDiff(undefined)
    show('publish')
    try {
      setDiff(await loadShareDiff(bank))
    } catch (e) {
      console.warn('[useShareBank] 讀取已發布的版本失敗：', e)
      setOpen(false)
      void showAlert('請確認網路後再試一次。', {
        title: '無法讀取已發布的版本',
      })
    }
  }

  const publish = async (): Promise<void> => {
    if (!bank || busy) return
    setBusy(true)
    try {
      await publishBank(bank)
      setOpen(false)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const stop = async (): Promise<void> => {
    if (!bank) return
    const ok = await showConfirm(
      '連結會立即失效，其他人無法再加入。已加入的人仍可使用最後發布的版本，但不會再收到更新。\n\n之後可以重新分享，連結不變。',
      {
        title: '要停止分享這個題庫嗎？',
        confirmText: '停止分享',
        danger: true,
      },
    )
    if (!ok) return
    setBusy(true)
    try {
      await stopSharing(bank.id)
    } catch (e) {
      alertError('題庫仍在分享', e)
    } finally {
      setBusy(false)
    }
  }

  const copy = async (): Promise<void> => {
    if (!bank) return
    try {
      await navigator.clipboard.writeText(shareUrl(bank.id))
    } catch {
      return copyLink(shareUrl(bank.id))
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const icon = (name: string): React.ReactElement => (
    <span
      className="material-symbols-rounded custom-bank-icon"
      aria-hidden="true"
    >
      {name}
    </span>
  )

  const section = (
    <>
      <section className="custom-bank-group has-title">
        <h5>分享</h5>
        {share?.status === 'removed' ? (
          <div className="custom-bank-row">
            <span className="custom-bank-row-main">
              <strong>無法分享</strong>
              <span className="custom-bank-meta">
                這個題庫已由 Practions 移除，如有疑問請到「設定」回報
              </span>
            </span>
          </div>
        ) : sharing && bank ? (
          <>
            <button
              type="button"
              className="custom-bank-row"
              onClick={() => void copy()}
            >
              <span className="custom-bank-row-main">
                <strong aria-live="polite">
                  {copied ? '已複製連結' : '複製連結'}
                </strong>
                <span className="custom-bank-meta">
                  {shareUrl(bank.id).replace(/^https?:\/\//, '')}
                </span>
              </span>
              {icon(copied ? 'check' : 'content_copy')}
            </button>
            <button
              type="button"
              className="custom-bank-row"
              onClick={() => void sendBankLink(bank)}
            >
              <span className="custom-bank-row-main">
                <strong>分享連結</strong>
              </span>
              {icon('ios_share')}
            </button>
            <button
              type="button"
              className="custom-bank-row danger"
              disabled={busy}
              onClick={() => void stop()}
            >
              <span className="custom-bank-row-main">
                <strong>停止分享</strong>
              </span>
            </button>
          </>
        ) : (
          <button
            type="button"
            className="custom-bank-row"
            onClick={() => void start()}
          >
            <span className="custom-bank-row-main">
              <strong>以連結分享</strong>
              <span className="custom-bank-meta">目前只有你能使用這個題庫</span>
            </span>
            {icon('chevron_right')}
          </button>
        )}
      </section>
      {sharing && (
        <p className="custom-bank-note">
          知道連結的人可以查看並加入，不會出現在探索題庫。加入的人會看到你的帳號暱稱「
          {auth.nickname?.trim() || '未設定暱稱'}」，可在個人中心修改。
        </p>
      )}
    </>
  )

  const failed = error && (
    <p className="custom-bank-error" role="alert">
      {error}
    </p>
  )
  const cancel = (
    <button type="button" disabled={busy} onClick={close}>
      取消
    </button>
  )
  const unit = bank?.kind === 'vocabulary' ? '單字' : '題目'
  const unchanged =
    diff && !diff.info && !(diff.added + diff.changed + diff.deleted)

  const modals = (
    <>
      <Modal
        open={open && step === 'nickname'}
        onClose={close}
        title="設定帳號暱稱"
        actions={
          <>
            <button
              type="submit"
              form="share-nickname-form"
              className="nickname-save-btn"
              disabled={busy || !nickname.trim()}
            >
              {busy ? '儲存中' : '儲存並繼續'}
            </button>
            {cancel}
          </>
        }
      >
        <form
          id="share-nickname-form"
          className="nickname-form"
          onSubmit={(e) => void saveNickname(e)}
        >
          <label htmlFor="share-nickname" className="nickname-label">
            在 Practions 顯示的暱稱
          </label>
          {/* 不用 Google 名稱當提示文字，避免誤以為會顯示本名 */}
          <input
            id="share-nickname"
            type="text"
            className="nickname-input"
            placeholder="輸入暱稱"
            maxLength={NICKNAME_MAX_LENGTH}
            value={nickname}
            disabled={busy}
            onChange={(e) => setNickname(e.target.value)}
          />
          <div className="nickname-meta">
            <span className="nickname-hint">
              這會設定你的 Practions
              帳號暱稱，之後可在個人中心修改。加入題庫的人會看到這個暱稱。
            </span>
            <span className="nickname-count">
              {nickname.trim().length}/{NICKNAME_MAX_LENGTH}
            </span>
          </div>
          {error && (
            <p className="nickname-error" role="alert">
              {error}
            </p>
          )}
        </form>
      </Modal>

      <Modal
        open={open && step === 'confirm'}
        onClose={close}
        title="分享這個題庫"
        actions={
          <>
            <button
              type="button"
              className="custom-bank-primary"
              disabled={busy}
              onClick={() => void publish()}
            >
              {busy ? '建立中' : '建立連結'}
            </button>
            {cancel}
          </>
        }
      >
        <div className="custom-bank-form">
          <p>
            會使用你的帳號暱稱「<strong>{auth.nickname}</strong>」分享「
            {bank?.name}」。
          </p>
          <ul className="custom-bank-points">
            <li>知道連結的人都能查看並加入，不需要登入。</li>
            <li>停止分享或刪除後，已加入的人仍可使用最後發布的版本。</li>
            <li>請勿放入個人資料，或沒有權利分享的內容。</li>
          </ul>
          {failed}
        </div>
      </Modal>

      <Modal
        open={open && step === 'publish'}
        onClose={close}
        title="發布更新"
        actions={
          <>
            <button
              type="button"
              className="custom-bank-primary"
              disabled={busy || !diff}
              onClick={() => void publish()}
            >
              {busy ? '發布中' : '發布'}
            </button>
            {cancel}
          </>
        }
      >
        <div className="custom-bank-form">
          <div className="custom-bank-stats" aria-busy={!diff}>
            {(
              [
                ['新增', diff?.added],
                ['修改', diff?.changed],
                ['刪除', diff?.deleted],
              ] as const
            ).map(([label, count]) => (
              <div key={label}>
                <strong>{count ?? '–'}</strong>
                {label}
              </div>
            ))}
          </div>
          <p>
            {unchanged
              ? `${unit}與已發布的版本相同。`
              : `${diff?.info ? '題庫名稱或說明也有修改。' : ''}發布後，已加入的人下次連上網路時會收到這些修改。`}
          </p>
          {failed}
        </div>
      </Modal>
    </>
  )

  return {
    sharing,
    dirty,
    openPublish: () => void openPublish(),
    section,
    modals,
  }
}

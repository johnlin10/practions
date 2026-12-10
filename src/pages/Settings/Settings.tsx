import React, { useRef, useState } from 'react'
import './Settings.scss'
import packageJson from '../../../package.json'
import { useQuizHistory } from '@/hooks/useQuizHistory'
import { downloadBackup, importBackup } from '@/utils/backup'
import { updateSettings, useSettingsStore } from '@/data/settingsStore'
import {
  deleteAccount,
  isLegacySite,
  resolveAccountName,
  signIn,
  signOut,
  useAuth,
} from '@/data/authStore'
import { useHistoryReady } from '@/data/historyStore'
import { useLearningStats } from '@/data/stats'
import { showAlert, showConfirm } from '@/utils/dialog'
import { applyUpdate, useNewVersion } from '@/utils/serviceWorker'
import { GUIDE_PATH } from '@/pages/Guide/meta'
import { INSTALL_PATH } from '@/pages/Install/meta'
import { TRANSFER_PATH } from '@/pages/Transfer/meta'
import { LEARNING_PATH } from '@/pages/Learning/meta'
import {
  getSystemTheme,
  useResolvedTheme,
  type ResolvedTheme,
} from '@/utils/theme'
import SlideLink from '@/components/SlideLink/SlideLink'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import Modal from '@/components/Modal/Modal'
import SegmentedControl from '@/components/SegmentedControl/SegmentedControl'
import type { FontSizeSetting } from '@/types/settings'
import { findSubject } from '@/data/subjects'
import {
  deleteAllAudioPacks,
  deleteAudioPack,
  formatBytes,
  useDownloadedAudioPacks,
} from '@/utils/audio-pack'

const THEME_OPTIONS: { value: ResolvedTheme; label: string; icon: string }[] = [
  { value: 'light', label: '淺色', icon: 'light_mode' },
  { value: 'dark', label: '深色', icon: 'dark_mode' },
]

const FONT_SIZE_OPTIONS: { value: FontSizeSetting; label: string }[] = [
  { value: 'small', label: '較小' },
  { value: 'default', label: '預設' },
  { value: 'large', label: '較大' },
]

// 帳號列的同步狀態
const SYNC_LABELS = {
  synced: { icon: 'check', label: '已同步' },
  syncing: { icon: 'sync', label: '同步中' },
  offline: { icon: 'cloud_off', label: '離線' },
} as const

/** Google 標誌（官方配色） */
function GoogleIcon(): React.ReactElement {
  return (
    <svg className="google-icon" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  )
}

/**
 * Settings component
 * 設定頁面，包含測驗記錄管理和開發資訊
 */
function Settings(): React.ReactElement {
  // 進出二級畫面時左右淡入淡出
  const slideTo = useSlideNavigate()
  // 測驗紀錄（由資料層提供，清除後即時反映，無需 reload）
  const { history, clearHistory: clearAllHistory } = useQuizHistory()
  const hasHistory = history.length > 0

  // 主題：自動模式跟隨系統；關閉時沿用當下的深淺色，之後記住使用者的選擇
  const appSettings = useSettingsStore()
  const isAutoTheme = appSettings.theme === 'system'
  const resolvedTheme = useResolvedTheme()

  // 已下載的語音包（關閉朗讀功能不刪除，一律可在此管理）
  const downloadedPacks = useDownloadedAudioPacks()
  const [audioPacksOpen, setAudioPacksOpen] = useState(false)
  const totalAudioBytes = downloadedPacks.reduce((sum, p) => sum + p.bytes, 0)

  const handleDeleteAudioPack = async (subjectId: string): Promise<void> => {
    await deleteAudioPack(subjectId)
    if (downloadedPacks.length <= 1) setAudioPacksOpen(false)
  }

  const handleDeleteAllAudioPacks = async (): Promise<void> => {
    await deleteAllAudioPacks()
    setAudioPacksOpen(false)
  }

  const handleAutoThemeChange = (
    e: React.ChangeEvent<HTMLInputElement>,
  ): void => {
    updateSettings({ theme: e.target.checked ? 'system' : getSystemTheme() })
  }

  // 帳號：登入後測驗紀錄改存雲端
  const auth = useAuth()
  const historyReady = useHistoryReady()
  const learningStats = useLearningStats()
  // 有新版時為新版的版本號（取得前為空字串）
  const newVersion = useNewVersion()
  const signedIn = auth.status === 'signed-in'
  const accountName = resolveAccountName(auth)
  const showEmailSub = Boolean(auth.email && accountName !== auth.email)
  const showStreakMetric = learningStats.currentStreak > 3
  const [authBusy, setAuthBusy] = useState<boolean>(false)
  const [avatarFailed, setAvatarFailed] = useState<boolean>(false)

  const handleSignIn = async (): Promise<void> => {
    if (authBusy || auth.status !== 'guest') return
    setAuthBusy(true)
    try {
      await signIn()
    } catch (error) {
      void showAlert((error as Error).message)
    } finally {
      setAuthBusy(false)
    }
  }

  const handleSignOut = async (): Promise<void> => {
    if (authBusy) return
    const ok = await showConfirm('測驗紀錄會保留在雲端，下次登入即可看到。', {
      title: '確定要登出嗎？',
      confirmText: '登出',
    })
    if (!ok) return
    setAuthBusy(true)
    try {
      await signOut()
    } catch (error) {
      void showAlert((error as Error).message)
      setAuthBusy(false)
    }
  }

  const handleDeleteAccount = async (): Promise<void> => {
    if (authBusy) return
    const ok = await showConfirm(
      `您在 Practions 的帳號與所有雲端測驗紀錄${
        hasHistory ? `（${history.length} 筆）` : ''
      }都會永久刪除，這台裝置上的紀錄也會一併清除，且無法復原。\n\n需要保留紀錄的話，請先匯出測驗紀錄。`,
      {
        title: '確定要刪除帳號嗎？',
        confirmText: '刪除帳號',
        danger: true,
      },
    )
    if (!ok) return
    setAuthBusy(true)
    try {
      // 成功時會重新整理頁面；取消確認身分時恢復按鈕
      if (!(await deleteAccount())) setAuthBusy(false)
    } catch (error) {
      void showAlert((error as Error).message)
      setAuthBusy(false)
    }
  }

  const clearHistory = async (): Promise<void> => {
    const ok = await showConfirm(
      signedIn
        ? '雲端與所有裝置上的紀錄都會一併刪除，且無法復原。'
        : '清除後無法復原。',
      {
        title: `確定要清除 ${history.length} 筆測驗紀錄嗎？`,
        confirmText: '清除',
        danger: true,
      },
    )
    if (ok) clearAllHistory()
  }

  const handleClearHistoryClick = (): void => {
    if (!hasHistory) return
    void clearHistory()
  }

  const handleExportClick = (): void => {
    if (hasHistory) void downloadBackup()
  }

  const importInputRef = useRef<HTMLInputElement>(null)
  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0]
    // 清空讓同一個檔案可以再選一次
    e.target.value = ''
    if (file) void importBackup(file)
  }

  const openLink = (url: string): void => {
    window.open(url, '_blank')
  }

  const openEmail = (email: string): void => {
    window.open(`mailto:${email}`, '_blank')
  }

  return (
    <div className="page">
      <div className="page-container">
        <h1>設定</h1>

        <div className="settings-list">
          <div className="settings-list-group has-title">
            <h5>帳號</h5>
            {isLegacySite ? (
              <>
                {/* 先說明為什麼，再依順序列出動作：先轉移紀錄，再前往新網址 */}
                <div className="settings-list-group-item notice">
                  <p>
                    <span
                      className="material-symbols-outlined icon"
                      aria-hidden="true"
                    >
                      info
                    </span>
                    <span>
                      網址已改為
                      practions.app，登入功能只在新網址提供。請先轉移測驗紀錄，再到新網址登入。
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  className="settings-list-group-item action"
                  onClick={() => slideTo(TRANSFER_PATH)}
                >
                  <p>
                    <span
                      className="material-symbols-outlined icon"
                      aria-hidden="true"
                    >
                      swap_horiz
                    </span>
                    如何轉移資料
                  </p>
                  <span
                    className="material-symbols-rounded icon"
                    aria-hidden="true"
                  >
                    chevron_right
                  </span>
                </button>
                <button
                  type="button"
                  className="settings-list-group-item action"
                  onClick={() => openLink('https://practions.app')}
                >
                  <p>
                    <span
                      className="material-symbols-outlined icon"
                      aria-hidden="true"
                    >
                      open_in_new
                    </span>
                    前往新網址 practions.app
                  </p>
                </button>
              </>
            ) : signedIn ? (
              <>
                <div className="settings-list-group-item account-profile">
                  <div className="account-identity">
                    {auth.photoURL && !avatarFailed ? (
                      <img
                        className="avatar"
                        src={auth.photoURL}
                        alt=""
                        // Google 頭像帶 Referer 時可能被拒
                        referrerPolicy="no-referrer"
                        onError={() => setAvatarFailed(true)}
                      />
                    ) : (
                      <span
                        className="material-symbols-outlined avatar-icon"
                        aria-hidden="true"
                      >
                        account_circle
                      </span>
                    )}
                    <div className="account-names">
                      <span className="account-name" title={accountName}>
                        {accountName}
                      </span>
                      {showEmailSub && (
                        <span className="account-sub" title={auth.email}>
                          {auth.email}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="sync-pill">
                    <span
                      className="material-symbols-outlined icon"
                      aria-hidden="true"
                    >
                      {SYNC_LABELS[auth.sync ?? 'syncing'].icon}
                    </span>
                    {SYNC_LABELS[auth.sync ?? 'syncing'].label}
                  </span>
                </div>
                {historyReady && (
                  <div className="settings-list-group-item account-stats">
                    <div className="account-stat">
                      <span className="account-stat-value">
                        {learningStats.totalAnswered.toLocaleString()}
                        <small>題</small>
                      </span>
                      <span className="account-stat-label">累計作答</span>
                    </div>
                    <div className="account-stat">
                      <span className="account-stat-value">
                        {learningStats.averageQuizScore !== null ? (
                          <>
                            {learningStats.averageQuizScore}
                            <small>%</small>
                          </>
                        ) : (
                          '—'
                        )}
                      </span>
                      <span className="account-stat-label">測驗平均</span>
                    </div>
                    <div
                      className={`account-stat${showStreakMetric ? ' hot' : ''}`}
                    >
                      <span className="account-stat-value">
                        {showStreakMetric
                          ? learningStats.currentStreak
                          : learningStats.activeDays}
                        <small>天</small>
                      </span>
                      <span className="account-stat-label">
                        {showStreakMetric ? '連續練習' : '練習天數'}
                      </span>
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  className="settings-list-group-item action"
                  onClick={() => slideTo('/settings/stats')}
                >
                  <p>
                    <span
                      className="material-symbols-outlined icon"
                      aria-hidden="true"
                    >
                      bar_chart
                    </span>
                    學習統計
                  </p>
                  <span
                    className="material-symbols-rounded icon"
                    aria-hidden="true"
                  >
                    chevron_right
                  </span>
                </button>
                <button
                  type="button"
                  className={`settings-list-group-item action ${
                    authBusy ? 'disabled' : ''
                  }`}
                  disabled={authBusy}
                  onClick={handleSignOut}
                >
                  <p>
                    <span
                      className="material-symbols-outlined icon"
                      aria-hidden="true"
                    >
                      logout
                    </span>
                    登出
                  </p>
                </button>
              </>
            ) : (
              <button
                type="button"
                className={`settings-list-group-item action ${
                  auth.status !== 'guest' || authBusy ? 'disabled' : ''
                }`}
                disabled={auth.status !== 'guest' || authBusy}
                onClick={handleSignIn}
              >
                <p>
                  <GoogleIcon />
                  {auth.status === 'checking'
                    ? '正在確認登入狀態'
                    : '使用 Google 登入'}
                </p>
              </button>
            )}
            {auth.error && (
              <div className="settings-list-group-item">
                <p className="info">{auth.error}</p>
              </div>
            )}
          </div>
          {!isLegacySite && !signedIn && (
            <p className="settings-list-note">
              登入後，測驗紀錄會自動同步到雲端，換裝置也看得到。登入即表示同意
              <SlideLink to="/settings/terms">服務條款</SlideLink>與
              <SlideLink to="/settings/privacy">隱私權政策</SlideLink>。
            </p>
          )}

          <div className="settings-list-group has-title">
            <h5>主題設定</h5>
            <label className="settings-list-group-item action">
              <p>自動模式</p>
              <input
                type="checkbox"
                role="switch"
                className="switch"
                checked={isAutoTheme}
                onChange={handleAutoThemeChange}
              />
            </label>
            {THEME_OPTIONS.map(({ value, label, icon }) => (
              <label
                key={value}
                className={`settings-list-group-item action ${
                  isAutoTheme ? 'disabled' : ''
                }`}
              >
                <p>
                  <span
                    className="material-symbols-outlined icon"
                    aria-hidden="true"
                  >
                    {icon}
                  </span>
                  {label}
                </p>
                <input
                  type="radio"
                  name="theme"
                  className="visually-hidden"
                  checked={resolvedTheme === value}
                  disabled={isAutoTheme}
                  onChange={() => updateSettings({ theme: value })}
                />
                {resolvedTheme === value && (
                  <span
                    className="material-symbols-rounded icon selected"
                    aria-hidden="true"
                  >
                    check
                  </span>
                )}
              </label>
            ))}
          </div>

          <div className="settings-list-group has-title">
            <h5>練習</h5>
            <label className="settings-list-group-item action">
              <p>互動音效</p>
              <input
                type="checkbox"
                role="switch"
                className="switch"
                checked={appSettings.sound}
                onChange={(e) => updateSettings({ sound: e.target.checked })}
              />
            </label>
          </div>

          <div className="settings-list-group has-title">
            <h5>輔助功能</h5>
            <div className="settings-list-group-item font-size-item">
              <p>字體大小</p>
              <SegmentedControl
                label="字體大小"
                value={appSettings.fontSize}
                onChange={(fontSize) => updateSettings({ fontSize })}
                options={FONT_SIZE_OPTIONS}
              />
            </div>
            <label className="settings-list-group-item action">
              <p>朗讀題目</p>
              <input
                type="checkbox"
                role="switch"
                className="switch"
                checked={appSettings.readAloud}
                onChange={(e) =>
                  updateSettings({ readAloud: e.target.checked })
                }
              />
            </label>
            {appSettings.readAloud && (
              <label className="settings-list-group-item action">
                <p>自動朗讀</p>
                <input
                  type="checkbox"
                  role="switch"
                  className="switch"
                  checked={appSettings.autoReadAloud}
                  onChange={(e) =>
                    updateSettings({ autoReadAloud: e.target.checked })
                  }
                />
              </label>
            )}
            {(appSettings.readAloud || downloadedPacks.length > 0) && (
              <button
                type="button"
                className={`settings-list-group-item action${
                  downloadedPacks.length === 0 ? ' disabled' : ''
                }`}
                disabled={downloadedPacks.length === 0}
                onClick={() => setAudioPacksOpen(true)}
              >
                <p>已下載的語音包</p>
                {downloadedPacks.length > 0 ? (
                  <p className="info">
                    {downloadedPacks.length} 個題庫 ·{' '}
                    {formatBytes(totalAudioBytes)}
                    <span
                      className="material-symbols-rounded icon"
                      aria-hidden="true"
                    >
                      chevron_right
                    </span>
                  </p>
                ) : (
                  <p className="info">進入測驗時自動下載</p>
                )}
              </button>
            )}
          </div>
          <p className="settings-list-note">
            作答單選、多選與是非題時，顯示朗讀按鈕並念出題目與文字選項。語音包會在進入該題庫測驗時自動下載，關閉功能不會刪除已下載的語音包。
          </p>

          <div className="settings-list-group has-title">
            <h5>測驗與練習紀錄</h5>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={handleImportFile}
            />
            <button
              type="button"
              className={`settings-list-group-item action ${
                !hasHistory ? 'disabled' : ''
              }`}
              disabled={!hasHistory}
              onClick={handleExportClick}
            >
              <p>
                <span
                  className="material-symbols-outlined icon"
                  aria-hidden="true"
                >
                  download
                </span>
                匯出紀錄
              </p>
            </button>
            <button
              type="button"
              className="settings-list-group-item action"
              onClick={() => importInputRef.current?.click()}
            >
              <p>
                <span
                  className="material-symbols-outlined icon"
                  aria-hidden="true"
                >
                  upload
                </span>
                匯入紀錄
              </p>
            </button>
            <button
              type="button"
              className={`settings-list-group-item action ${
                !hasHistory ? 'disabled' : ''
              }`}
              disabled={!hasHistory}
              onClick={handleClearHistoryClick}
            >
              <p>
                <span
                  className="material-symbols-outlined icon"
                  aria-hidden="true"
                >
                  delete
                </span>
                清除紀錄
              </p>
              {!hasHistory ? (
                <p className="info">沒有測驗或練習紀錄</p>
              ) : (
                <p className="info">{history.length} 筆紀錄</p>
              )}
            </button>
          </div>

          <div className="settings-list-group has-title">
            <h5>
              {/* 使用指南是獨立的頁面，不是設定的下一層 */}
              <SlideLink
                className="settings-title-link no-style"
                to={GUIDE_PATH}
                direction="jump"
              >
                使用指南
                <span className="material-symbols-rounded" aria-hidden="true">
                  chevron_right
                </span>
              </SlideLink>
            </h5>
            <button
              type="button"
              className="settings-list-group-item action"
              onClick={() => slideTo(INSTALL_PATH)}
            >
              <p>
                <span
                  className="material-symbols-outlined icon"
                  aria-hidden="true"
                >
                  add_to_home_screen
                </span>
                加入主畫面
              </p>
              <span
                className="material-symbols-rounded icon"
                aria-hidden="true"
              >
                chevron_right
              </span>
            </button>
            <button
              type="button"
              className="settings-list-group-item action"
              onClick={() => slideTo(TRANSFER_PATH)}
            >
              <p>
                <span
                  className="material-symbols-outlined icon"
                  aria-hidden="true"
                >
                  swap_horiz
                </span>
                如何轉移資料
              </p>
              <span
                className="material-symbols-rounded icon"
                aria-hidden="true"
              >
                chevron_right
              </span>
            </button>
            <button
              type="button"
              className="settings-list-group-item action"
              onClick={() => slideTo(LEARNING_PATH)}
            >
              <p>
                <span
                  className="material-symbols-outlined icon"
                  aria-hidden="true"
                >
                  school
                </span>
                Practions 如何幫你記住
              </p>
              <span
                className="material-symbols-rounded icon"
                aria-hidden="true"
              >
                chevron_right
              </span>
            </button>
          </div>

          {newVersion !== null && (
            <div className="settings-list-group has-title">
              <h5>更新</h5>
              <div className="settings-list-group-item">
                <p>
                  <span className="update-badge" aria-hidden="true">
                    <span className="material-symbols-rounded">
                      arrow_upward
                    </span>
                  </span>
                  {newVersion ? `新版本 ${newVersion}` : '有新版本'}
                </p>
                <button
                  className="settings-action-button primary"
                  onClick={applyUpdate}
                >
                  更新
                </button>
              </div>
            </div>
          )}

          <div className="settings-list-group has-title">
            <h5>開發資訊</h5>
            <div className="settings-list-group-item">
              <p>版本</p>
              <p className="info">{packageJson.version}</p>
            </div>
            <button
              type="button"
              className="settings-list-group-item action"
              onClick={() => slideTo('/settings/changelog')}
            >
              <p>更新紀錄</p>
              <span
                className="material-symbols-rounded icon"
                aria-hidden="true"
              >
                chevron_right
              </span>
            </button>
            <button
              type="button"
              className="settings-list-group-item action"
              onClick={() => openLink('https://github.com/johnlin10/practions')}
            >
              <p>開放原始碼</p>
              <span
                className="material-symbols-rounded icon"
                aria-hidden="true"
              >
                arrow_outward
              </span>
            </button>
            <button
              type="button"
              className="settings-list-group-item action"
              onClick={() => openLink('https://github.com/johnlin10')}
            >
              <p>開發者</p>
              <p className="info">John Lin</p>
            </button>
            <button
              type="button"
              className="settings-list-group-item action"
              onClick={() => openEmail('support@practions.app')}
            >
              <p>支援</p>
              <p className="info">support@practions.app</p>
            </button>
          </div>
          <div className="settings-list-group has-title">
            <h5>條款與政策</h5>
            <button
              type="button"
              className="settings-list-group-item action"
              onClick={() => slideTo('/settings/terms')}
            >
              <p>服務條款</p>
              <span
                className="material-symbols-rounded icon"
                aria-hidden="true"
              >
                chevron_right
              </span>
            </button>
            <button
              type="button"
              className="settings-list-group-item action"
              onClick={() => slideTo('/settings/privacy')}
            >
              <p>隱私權政策</p>
              <span
                className="material-symbols-rounded icon"
                aria-hidden="true"
              >
                chevron_right
              </span>
            </button>
          </div>
          {/* 不常用的操作放最下面，避免太顯眼 */}
          {signedIn && (
            <div className="settings-list-group has-title">
              <h5>帳號管理</h5>
              <button
                type="button"
                className={`settings-list-group-item action ${
                  authBusy ? 'disabled' : ''
                }`}
                disabled={authBusy}
                onClick={handleDeleteAccount}
              >
                <p>
                  <span
                    className="material-symbols-outlined icon"
                    aria-hidden="true"
                  >
                    person_remove
                  </span>
                  刪除帳號
                </p>
              </button>
            </div>
          )}
        </div>

        <Modal
          open={audioPacksOpen}
          onClose={() => setAudioPacksOpen(false)}
          title="已下載的語音包"
          actions={
            <>
              {downloadedPacks.length > 1 && (
                <button
                  className="audio-pack-clear-all"
                  onClick={() => void handleDeleteAllAudioPacks()}
                >
                  全部刪除
                </button>
              )}
              <button onClick={() => setAudioPacksOpen(false)}>完成</button>
            </>
          }
        >
          <div className="audio-pack-scroll">
            <div className="audio-pack-list">
              {downloadedPacks.map((pack) => {
                const name = findSubject(pack.subjectId)?.name ?? pack.subjectId
                return (
                  <div key={pack.subjectId} className="audio-pack-item">
                    <div className="audio-pack-meta">
                      <p className="audio-pack-name">{name}</p>
                      <p className="audio-pack-size">
                        {pack.count} 題 · {formatBytes(pack.bytes)}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="audio-pack-delete"
                      aria-label={`刪除 ${name} 語音包`}
                      onClick={() => void handleDeleteAudioPack(pack.subjectId)}
                    >
                      <span
                        className="material-symbols-outlined"
                        aria-hidden="true"
                      >
                        delete
                      </span>
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        </Modal>

        <div className="copyright">
          <p>
            © 2025–{new Date().getFullYear()} Practions. All rights reserved.
          </p>
        </div>
      </div>
    </div>
  )
}

export default Settings

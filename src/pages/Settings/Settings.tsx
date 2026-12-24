import React, { useRef, useState } from 'react'
import './Settings.scss'
import packageJson from '../../../package.json'
import { useQuizHistory } from '@/hooks/useQuizHistory'
import { downloadBackup, importBackup } from '@/utils/backup'
import { updateSettings, useSettingsStore } from '@/data/settingsStore'
import { deleteAccount, signOut, useAuth } from '@/data/authStore'
import { showAlert, showConfirm } from '@/utils/dialog'
import { applyUpdate, useNewVersion } from '@/utils/serviceWorker'
import { GUIDE_PATH } from '@/pages/Guide/meta'
import { INSTALL_PATH } from '@/pages/Install/meta'
import { TRANSFER_PATH, MOVE_PATH } from '@/pages/Transfer/meta'
import { LEARNING_PATH } from '@/pages/Learning/meta'
import {
  getSystemTheme,
  useResolvedTheme,
  type ResolvedTheme,
} from '@/utils/theme'
import { isSnowSeason } from '@/utils/snow'
import { playSwitchSound } from '@/utils/sound'
import SlideLink from '@/components/SlideLink/SlideLink'
import { replayTour } from '@/data/tourStore'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import Modal from '@/components/Modal/Modal'
import { openFeedback } from '@/utils/feedbackModal'
import { MY_REPORTS_PATH } from '@/data/feedback'
import { hasNewUpdate, readSeenAt, useMyReports } from '@/data/myReports'
import Switch from '@/components/Switch/Switch'
import Slider from '@/components/Slider/Slider'
import { DebugSettingsSection } from 'virtual:debug-ui'
import {
  DEFAULT_SETTINGS,
  SPEECH_RATES,
  type FontSizeSetting,
  type SnowAmount,
  type SnowWind,
  type SpeechRate,
} from '@/types/settings'
import { findSubject } from '@/data/subjects'
import { deleteSubjectHistory } from '@/data/historyStore'
import { clearSubjectSpelling } from '@/data/spelling'
import {
  clearAllArchivedSubjects,
  clearArchivedSubject,
  useEnrollment,
} from '@/data/enrollmentStore'
import {
  AUDIO_PACK_FORMAT_VERSION,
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

const SPEECH_RATE_OPTIONS: { value: SpeechRate; label: string }[] =
  SPEECH_RATES.map((value) => ({ value, label: `${value}×` }))

const SNOW_AMOUNT_OPTIONS: { value: SnowAmount; label: string }[] = [
  { value: 'sparse', label: '微雪' },
  { value: 'light', label: '小雪' },
  { value: 'default', label: '適中' },
  { value: 'heavy', label: '大雪' },
  { value: 'blizzard', label: '暴雪' },
]

const SNOW_WIND_OPTIONS: { value: SnowWind; label: string }[] = [
  { value: 'still', label: '無風' },
  { value: 'calm', label: '微風' },
  { value: 'breeze', label: '和風' },
  { value: 'strong', label: '強風' },
  { value: 'gale', label: '暴風' },
]

/**
 * Settings component
 * 設定頁面，包含偏好設定、測驗紀錄管理和開發資訊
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
  const snowSeason = isSnowSeason()
  const isSnowDefault =
    appSettings.snowAmount === DEFAULT_SETTINGS.snowAmount &&
    appSettings.snowWind === DEFAULT_SETTINGS.snowWind

  // 已下載的語音包（關閉朗讀功能不刪除，一律可在此管理）
  const downloadedPacks = useDownloadedAudioPacks()
  const [audioPacksOpen, setAudioPacksOpen] = useState(false)
  // 清除單一題庫紀錄的彈窗
  const [subjectDeleteOpen, setSubjectDeleteOpen] = useState(false)
  const enrollment = useEnrollment()

  const subjectRecordCounts = (() => {
    const counts = new Map<
      string,
      { id: string; name: string; count: number }
    >()
    for (const record of history) {
      const resolved = findSubject(record.subject?.id ?? '')
      const id = resolved?.id ?? record.subject?.id
      if (!id) continue
      const existing = counts.get(id)
      if (existing) existing.count += 1
      else {
        counts.set(id, {
          id,
          name: resolved?.name ?? record.subject?.name ?? id,
          count: 1,
        })
      }
    }
    return [...counts.values()]
  })()

  const handleDeleteSubjectRecords = async (
    id: string,
    name: string,
    count: number,
  ): Promise<void> => {
    const ok = await showConfirm(
      signedIn
        ? `將永久刪除「${name}」在雲端與所有裝置上的 ${count} 筆紀錄與掌握度，且無法復原。`
        : `將永久刪除「${name}」的 ${count} 筆紀錄與掌握度，清除後無法復原。`,
      {
        title: `確定要清除「${name}」的紀錄嗎？`,
        confirmText: '永久清除',
        danger: true,
      },
    )
    if (!ok) return
    deleteSubjectHistory(id)
    clearSubjectSpelling(id)
    clearArchivedSubject(id)
    if (subjectRecordCounts.length <= 1) setSubjectDeleteOpen(false)
  }
  // 回報有上次看過之後的新回覆或進度
  const { reports: myReports } = useMyReports()
  const totalAudioBytes = downloadedPacks.reduce((sum, p) => sum + p.bytes, 0)

  const handleDeleteAudioPack = async (subjectId: string): Promise<void> => {
    await deleteAudioPack(subjectId)
    if (downloadedPacks.length <= 1) setAudioPacksOpen(false)
  }

  const handleDeleteAllAudioPacks = async (): Promise<void> => {
    await deleteAllAudioPacks()
    setAudioPacksOpen(false)
  }

  const handleAutoThemeChange = (enabled: boolean): void => {
    updateSettings({ theme: enabled ? 'system' : getSystemTheme() })
  }

  // 帳號：登入狀態用於清除紀錄提示與底部帳號管理（退出登錄、刪除帳號）
  const auth = useAuth()
  const hasNewReply = Boolean(
    auth.uid &&
    myReports?.some((report) =>
      hasNewUpdate(report, readSeenAt(auth.uid as string)),
    ),
  )
  // 有新版時為新版的版本號（取得前為空字串）
  const newVersion = useNewVersion()
  const signedIn = auth.status === 'signed-in'
  const [authBusy, setAuthBusy] = useState<boolean>(false)

  const handleSignOut = async (): Promise<void> => {
    if (authBusy) return
    const ok = await showConfirm('測驗紀錄會保留在雲端，下次登入即可看到。', {
      title: '確定要退出登錄嗎？',
      confirmText: '退出登錄',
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
    if (ok) {
      clearAllHistory()
      clearAllArchivedSubjects()
    }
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
        <h1>
          <SlideLink direction="pop" className="pre-path no-style" to="/me">
            個人中心 /
          </SlideLink>{' '}
          設定
        </h1>

        <div className="settings-list">
          <div className="settings-list-group has-title">
            <h5>主題設定</h5>
            <label className="settings-list-group-item action">
              <p>自動模式</p>
              <Switch checked={isAutoTheme} onChange={handleAutoThemeChange} />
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
          {snowSeason && (
            <>
              <div className="settings-list-group continued">
                <label className="settings-list-group-item action">
                  <p>聖誕彩蛋</p>
                  <Switch
                    checked={appSettings.christmasSnow}
                    onChange={(christmasSnow) =>
                      updateSettings({ christmasSnow })
                    }
                  />
                </label>
                {appSettings.christmasSnow && (
                  <>
                    <div className="settings-list-group-item font-size-item">
                      <p>雪量</p>
                      <Slider
                        label="雪量"
                        value={appSettings.snowAmount}
                        onChange={(snowAmount) =>
                          updateSettings({ snowAmount })
                        }
                        options={SNOW_AMOUNT_OPTIONS}
                        showFill={false}
                      />
                    </div>
                    <div className="settings-list-group-item font-size-item">
                      <p>風勢</p>
                      <Slider
                        label="風勢"
                        value={appSettings.snowWind}
                        onChange={(snowWind) => updateSettings({ snowWind })}
                        options={SNOW_WIND_OPTIONS}
                        showFill={false}
                      />
                    </div>
                    <div className="settings-list-group-item">
                      <p>重置設定</p>
                      <button
                        type="button"
                        onClick={() =>
                          updateSettings({
                            snowAmount: DEFAULT_SETTINGS.snowAmount,
                            snowWind: DEFAULT_SETTINGS.snowWind,
                          })
                        }
                        disabled={isSnowDefault}
                      >
                        恢復預設
                      </button>
                    </div>
                  </>
                )}
              </div>
              <p className="settings-list-note">
                十二月限定彩蛋，開啟系統「減少動態效果」時會自動停用。
              </p>
            </>
          )}

          <div className="settings-list-group has-title">
            <h5>作答</h5>
            <label className="settings-list-group-item action">
              <p>隨機排列選項</p>
              <Switch
                checked={appSettings.shuffleOptions}
                onChange={(shuffleOptions) =>
                  updateSettings({ shuffleOptions })
                }
              />
            </label>
          </div>
          <p className="settings-list-note">
            測驗、隨手練與錯題複習的單選、多選題會打亂選項順序，錯題再練一次時會重新洗牌；「以上皆是／以上皆非」等選項會固定在最後。歷史紀錄會還原作答當下的排列。
          </p>

          <div className="settings-list-group has-title">
            <h5>音效</h5>
            <label
              className="settings-list-group-item action"
              data-sound="none"
            >
              <p>互動音效</p>
              <Switch
                checked={appSettings.sound}
                onChange={(enabled) => {
                  updateSettings({ sound: enabled })
                  if (enabled) playSwitchSound(true)
                }}
              />
            </label>
          </div>
          <p className="settings-list-note">
            互動音效會跟隨系統靜音模式靜音，且不會中斷背景播放的媒體。
          </p>

          <div className="settings-list-group has-title">
            <h5>輔助功能</h5>
            <div className="settings-list-group-item font-size-item">
              <p>字體大小</p>
              <Slider
                label="字體大小"
                value={appSettings.fontSize}
                onChange={(fontSize) => updateSettings({ fontSize })}
                options={FONT_SIZE_OPTIONS}
                showFill={false}
              />
            </div>
          </div>
          {/* 同屬輔助功能：不另加標題，跟上方字體大小只隔一小段 */}
          <div className="settings-list-group continued">
            <label className="settings-list-group-item action">
              <p>朗讀題目</p>
              <Switch
                checked={appSettings.readAloud}
                onChange={(readAloud) => updateSettings({ readAloud })}
              />
            </label>
            {appSettings.readAloud && (
              <label className="settings-list-group-item action">
                <p>自動朗讀</p>
                <Switch
                  checked={appSettings.autoReadAloud}
                  onChange={(autoReadAloud) =>
                    updateSettings({ autoReadAloud })
                  }
                />
              </label>
            )}
            <div className="settings-list-group-item font-size-item">
              <p>朗讀語速</p>
              <Slider
                label="朗讀語速"
                value={appSettings.speechRate}
                onChange={(speechRate) => updateSettings({ speechRate })}
                options={SPEECH_RATE_OPTIONS}
                showFill={false}
              />
            </div>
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
            朗讀語速會套用到 PVQC
            聽力、單字發音與朗讀題目。朗讀題目開啟後，作答單選、多選與是非題時會顯示朗讀按鈕並念出題目與文字選項。語音包會在進入該題庫測驗時自動下載與更新（已完整支援隨機排列選項），關閉功能不會刪除已下載的語音包。
          </p>

          <div className="settings-list-group has-title">
            <h5>資料</h5>
            <button
              type="button"
              className="settings-list-group-item action"
              onClick={() =>
                slideTo('/subjects', 'up', { state: { from: '/settings' } })
              }
            >
              <p>
                <span
                  className="material-symbols-outlined icon"
                  aria-hidden="true"
                >
                  library_books
                </span>
                我的題庫
              </p>
              <p className="info">
                {enrollment.enrolled.length > 0
                  ? `${enrollment.enrolled.length} 個進行中`
                  : '尚未加入'}
                <span
                  className="material-symbols-rounded icon"
                  aria-hidden="true"
                >
                  chevron_right
                </span>
              </p>
            </button>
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
            {subjectRecordCounts.length > 0 && (
              <button
                type="button"
                className="settings-list-group-item action"
                onClick={() => setSubjectDeleteOpen(true)}
              >
                <p>
                  <span
                    className="material-symbols-outlined icon"
                    aria-hidden="true"
                  >
                    folder_delete
                  </span>
                  清除單一題庫紀錄
                </p>
                <p className="info">{subjectRecordCounts.length} 個題庫</p>
              </button>
            )}
          </div>

          <Modal
            open={subjectDeleteOpen}
            onClose={() => setSubjectDeleteOpen(false)}
            title="清除單一題庫紀錄"
            actions={
              <button type="button" onClick={() => setSubjectDeleteOpen(false)}>
                完成
              </button>
            }
          >
            <div className="settings-subject-delete-list">
              <p className="settings-subject-delete-hint">
                此處會永久刪除該題庫的所有測驗與練習紀錄（不同於「封存」只移出清單）。
              </p>
              <div className="settings-subject-delete-group">
                {subjectRecordCounts.map(({ id, name, count }) => {
                  const isArchived = !enrollment.enrolled.includes(id)
                  return (
                    <div key={id} className="settings-subject-delete-row">
                      <div className="settings-subject-delete-info">
                        <strong>
                          {name}
                          {isArchived ? '（已封存）' : ''}
                        </strong>
                        <span>{count} 筆紀錄</span>
                      </div>
                      <button
                        type="button"
                        className="settings-subject-delete-btn"
                        onClick={() =>
                          void handleDeleteSubjectRecords(id, name, count)
                        }
                      >
                        清除
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>
          </Modal>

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
              onClick={() => slideTo(MOVE_PATH)}
            >
              <p>
                <span
                  className="material-symbols-outlined icon"
                  aria-hidden="true"
                >
                  move_up
                </span>
                從舊網址搬過來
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
            <button
              type="button"
              className="settings-list-group-item action"
              onClick={() => {
                replayTour()
                slideTo('/practice')
              }}
            >
              <p>
                <span
                  className="material-symbols-outlined icon"
                  aria-hidden="true"
                >
                  tour
                </span>
                重新觀看 4.0 新功能導覽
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
            <h5>意見回饋</h5>
            <button
              type="button"
              className="settings-list-group-item action"
              onClick={() => openFeedback()}
            >
              <p>
                <span
                  className="material-symbols-outlined icon"
                  aria-hidden="true"
                >
                  feedback
                </span>
                回報問題或建議
              </p>
              <span
                className="material-symbols-rounded icon"
                aria-hidden="true"
              >
                chevron_right
              </span>
            </button>
            {/* 看自己回報的處理進度；有新回覆時顯示小圓點 */}
            {auth.status === 'signed-in' && (
              <button
                type="button"
                className="settings-list-group-item action"
                aria-label={hasNewReply ? '我的回報（有新回覆）' : '我的回報'}
                onClick={() => slideTo(MY_REPORTS_PATH)}
              >
                <p>
                  <span
                    className="material-symbols-outlined icon"
                    aria-hidden="true"
                  >
                    inbox
                  </span>
                  我的回報
                  {hasNewReply && (
                    <span className="reply-dot" aria-hidden="true" />
                  )}
                </p>
                <span
                  className="material-symbols-rounded icon"
                  aria-hidden="true"
                >
                  chevron_right
                </span>
              </button>
            )}
          </div>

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
          </div>
          {/* 同屬開發資訊：不另加標題，跟上方版本與更新紀錄只隔一小段 */}
          <div className="settings-list-group continued">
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
                onClick={handleSignOut}
              >
                <p>
                  <span
                    className="material-symbols-outlined icon"
                    aria-hidden="true"
                  >
                    logout
                  </span>
                  退出登錄
                </p>
              </button>
              <button
                type="button"
                className={`settings-list-group-item action danger ${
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
          {DebugSettingsSection && <DebugSettingsSection />}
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
                const isLegacy = pack.version < AUDIO_PACK_FORMAT_VERSION
                return (
                  <div key={pack.subjectId} className="audio-pack-item">
                    <div className="audio-pack-meta">
                      <p className="audio-pack-name">{name}</p>
                      <p className="audio-pack-size">
                        {pack.count} 題 · {formatBytes(pack.bytes)}
                        {isLegacy ? ' · 舊版（下次測驗自動更新）' : ''}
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

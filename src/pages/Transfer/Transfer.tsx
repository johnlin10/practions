import React, { useRef } from 'react'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import SlideLink from '@/components/SlideLink/SlideLink'
import './Transfer.scss'
import {
  TRANSFER_TITLE,
  TRANSFER_DESCRIPTION,
  MOVE_TITLE,
  MOVE_DESCRIPTION,
} from './meta'
import { INSTALL_PATH } from '@/pages/Install/meta'
import { GUIDE_PATH } from '@/pages/Guide/meta'
import { useQuizHistory } from '@/hooks/useQuizHistory'
import { usePageMeta } from '@/hooks/usePageMeta'
import { downloadBackup, importBackup } from '@/utils/backup'

/**
 * [component] PlatformNotes
 * iPhone 與 Android 操作不同的地方，兩者並列說明
 */
function PlatformNotes({
  ios,
  android,
}: {
  ios: string
  android: string
}): React.ReactElement {
  return (
    <ul className="transfer-platforms">
      <li>
        <span className="material-symbols-rounded">phone_iphone</span>
        <span>
          <strong>iPhone</strong>
          {ios}
        </span>
      </li>
      <li>
        <span className="material-symbols-rounded">android</span>
        <span>
          <strong>Android</strong>
          {android}
        </span>
      </li>
    </ul>
  )
}

/**
 * [page] Transfer component
 * 教學頁面：把測驗紀錄搬到新的 Practions，只能用備份檔搬
 * - phone：換新手機，從舊手機搬過來
 * - move：從舊網址（practions.web.app）搬到 practions.app；兩個網址的紀錄分開保存，
 *   主畫面 App 也與瀏覽器分開。舊網址只剩匯出按鈕（LegacySite），所以第一步不放匯出按鈕
 */
function Transfer({
  variant,
}: {
  variant: 'phone' | 'move'
}): React.ReactElement {
  const move = variant === 'move'
  const slideTo = useSlideNavigate()
  const { history } = useQuizHistory()
  const importInputRef = useRef<HTMLInputElement>(null)
  usePageMeta(
    move ? MOVE_TITLE : TRANSFER_TITLE,
    move ? MOVE_DESCRIPTION : TRANSFER_DESCRIPTION,
  )

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0]
    // 清空讓同一個檔案可以再選一次
    e.target.value = ''
    if (file) void importBackup(file)
  }

  return (
    <div className="page">
      <div className="page-container">
        <SlideLink
          direction="pop"
          className="pre-path no-style"
          to={GUIDE_PATH}
        >
          使用指南 /
        </SlideLink>
        <h1>{move ? '從舊網址搬過來' : '轉移測驗紀錄'}</h1>
        <p>
          {move
            ? 'Practions 的網址已改為 practions.app，舊網址 practions.web.app 已停止使用。原本在舊網址的測驗紀錄存在那個網址裡，不會自動搬過來，請依照以下步驟轉移。'
            : '測驗紀錄存在這台手機的 Practions 裡。換新手機時，請依照以下步驟把紀錄搬過去。'}
        </p>

        <ol className="transfer-steps">
          <li>
            <h3>{move ? '在舊網址匯出紀錄' : '在舊手機匯出紀錄'}</h3>
            <p>
              {move
                ? '開啟 practions.web.app，或之前加入主畫面的舊 Practions，畫面會顯示「Practions 已搬到新網址」，點「匯出測驗紀錄」把備份檔存到手機。如果先跳出「Practions 有新版本」，請點「立即更新」。'
                : '在舊手機開啟 Practions，到「個人」右上角的「設定」點「匯出紀錄」，或直接點下面的按鈕，再把備份檔傳到新手機，例如用 AirDrop、LINE 或雲端硬碟。'}
            </p>
            <PlatformNotes
              ios="在跳出的分享選單點「儲存到檔案」"
              android="備份檔會直接存到「下載」資料夾"
            />
            {!move && (
              <button
                className="transfer-button primary"
                disabled={history.length === 0}
                onClick={() => void downloadBackup()}
              >
                <span className="material-symbols-outlined">download</span>
                {history.length > 0
                  ? `匯出 ${history.length} 筆測驗紀錄`
                  : '這裡沒有測驗紀錄'}
              </button>
            )}
          </li>
          <li>
            <h3>{move ? '安裝新的 Practions' : '在新手機安裝 Practions'}</h3>
            <p>開啟 practions.app，加入主畫面。</p>
            <PlatformNotes ios="使用 Safari 開啟" android="使用 Chrome 開啟" />
            <button
              className="transfer-button"
              onClick={() => slideTo(INSTALL_PATH, 'jump')}
            >
              <span className="material-symbols-outlined">
                add_to_home_screen
              </span>
              查看加入主畫面教學
            </button>
          </li>
          <li>
            <h3>在新的 Practions 匯入紀錄</h3>
            <p>
              從主畫面開啟新的
              Practions，到「個人」右上角的「設定」點「匯入紀錄」，或直接點下面的按鈕，選擇剛剛儲存的備份檔。已經有的紀錄不會重複匯入。
            </p>
            <PlatformNotes
              ios="備份檔在「檔案」App 裡"
              android="備份檔在「下載」資料夾裡"
            />
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={handleImportFile}
            />
            <button
              className="transfer-button"
              onClick={() => importInputRef.current?.click()}
            >
              <span className="material-symbols-outlined">upload</span>
              匯入測驗紀錄
            </button>
          </li>
          {move && (
            <li>
              <h3>刪除舊的 App</h3>
              <p>
                確認紀錄都出現在新的 Practions
                之後，就可以把舊的主畫面圖示刪除。
              </p>
            </li>
          )}
        </ol>

        <p className="transfer-note">
          <span className="material-symbols-rounded">cloud_sync</span>
          登入 Google
          帳號後，測驗紀錄會自動同步到雲端，換手機時登入同一個帳號就能看到，不用手動轉移。
        </p>
      </div>
    </div>
  )
}

export default Transfer

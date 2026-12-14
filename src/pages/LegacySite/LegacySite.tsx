import React, { useEffect } from 'react'
import './LegacySite.scss'
import Logo from '@/components/Logo/Logo'
import { MOVE_PATH } from '@/pages/Transfer/meta'
import { useQuizHistory } from '@/hooks/useQuizHistory'
import { downloadBackup } from '@/utils/backup'
import { applyUpdate, useNewVersion } from '@/utils/serviceWorker'

const NEW_SITE = 'https://practions.app'

/**
 * [page] LegacySite component
 * 舊網址（practions.web.app 等）停用後唯一的畫面：取代整個 App，只留品牌、搬家提示、
 * 搬家教學的連結與匯出測驗紀錄。紀錄分網址保存，所以不直接轉址，讓還沒搬的人能把紀錄帶走
 */
function LegacySite(): React.ReactElement {
  const { history } = useQuizHistory()
  const newVersion = useNewVersion()

  useEffect(() => {
    document.title = 'Practions 已搬到 practions.app'
    // 讓搜尋引擎不再收錄舊網址
    const robots = document.createElement('meta')
    robots.name = 'robots'
    robots.content = 'noindex'
    document.head.append(robots)
  }, [])

  // 這個畫面沒有作答中的內容，有新版就直接更新，不用詢問
  useEffect(() => {
    if (newVersion !== null) applyUpdate()
  }, [newVersion])

  return (
    <main className="legacy-site">
      <Logo className="legacy-site-logo" />
      <h1>Practions 已搬到新網址</h1>
      <p>
        這個網址已停止使用，請改用 <strong>practions.app</strong>
        。原本在這裡的測驗紀錄不會自動帶過去，請先匯出備份檔，再到新網址匯入。
      </p>
      <div className="legacy-site-actions">
        <button
          className="primary"
          disabled={history.length === 0}
          onClick={() => void downloadBackup()}
        >
          <span className="material-symbols-outlined">download</span>
          {history.length > 0
            ? `匯出 ${history.length} 筆測驗紀錄`
            : '這裡沒有測驗紀錄'}
        </button>
        {/* 開新分頁：舊網址的畫面留著，看完教學還能回來匯出 */}
        <button onClick={() => window.open(NEW_SITE + MOVE_PATH, '_blank')}>
          <span className="material-symbols-outlined">menu_book</span>
          查看搬家教學
        </button>
        <button onClick={() => window.open(NEW_SITE, '_blank')}>
          <span className="material-symbols-outlined">open_in_new</span>
          前往 practions.app
        </button>
      </div>
    </main>
  )
}

export default LegacySite

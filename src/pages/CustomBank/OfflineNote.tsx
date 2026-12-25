import React from 'react'

/** [component] OfflineNote：輸入途中離線時的說明，內容留在畫面上 */
function OfflineNote(): React.ReactElement {
  return (
    <div className="custom-bank-status warn">
      <span className="material-symbols-rounded" aria-hidden="true">
        cloud_off
      </span>
      <span>目前離線，連上網路後才能儲存；請先不要離開此頁面</span>
    </div>
  )
}

export default OfflineNote

import React from 'react'
import SlideLink from '@/components/SlideLink/SlideLink'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import { usePageMeta } from '@/hooks/usePageMeta'
// 步驟、按鈕與附註的樣式同轉移教學
import '../Transfer/Transfer.scss'
import { GUIDE_PATH, SHARE_GUIDE_DESCRIPTION, SHARE_GUIDE_TITLE } from './meta'

/**
 * [page] ShareGuide component
 * 教學頁面：建立自訂題庫、以連結分享、發布更新與停止分享
 */
function ShareGuide(): React.ReactElement {
  const slideTo = useSlideNavigate()
  usePageMeta(SHARE_GUIDE_TITLE, SHARE_GUIDE_DESCRIPTION)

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
        <h1>分享自訂題庫</h1>
        <p>
          自己建立的題庫可以用連結分享給同學。知道連結的人不需要登入就能查看並加入。
        </p>

        <ol className="transfer-steps">
          <li>
            <h3>建立題庫</h3>
            <p>
              在「我的題庫」的「探索題庫」選擇「建立自訂題庫」，可以逐題新增，也可以從試算表貼上或匯入
              CSV 檔案。
            </p>
            <button
              className="transfer-button"
              onClick={() => slideTo('/subjects', 'up')}
            >
              <span className="material-symbols-outlined">library_books</span>
              前往我的題庫
            </button>
          </li>
          <li>
            <h3>建立分享連結</h3>
            <p>
              登入後，在題庫編輯頁的「設定」點「以連結分享」，確認後就能複製或分享連結。加入的人會看到你的帳號暱稱，尚未設定時會先請你設定。
            </p>
          </li>
          <li>
            <h3>同學打開連結加入</h3>
            <p>
              打開連結可以先查看題目，再點「加入我的題庫」開始練習。建議登入後再加入，更換裝置時才能取回題庫。
            </p>
          </li>
          <li>
            <h3>修改後發布更新</h3>
            <p>
              修改題庫後，點編輯頁上方的「發布更新」，已加入的人才會收到新的內容。
            </p>
          </li>
          <li>
            <h3>停止分享</h3>
            <p>
              在「設定」點「停止分享」後，連結會立即失效。已加入的人仍可使用最後發布的版本，但不會再收到更新。
            </p>
          </li>
        </ol>

        <p className="transfer-note">
          <span className="material-symbols-rounded">flag</span>
          分享的題庫由使用者自行建立。發現題目有誤或內容不適當時，可以在題庫資訊頁回報。
        </p>
      </div>
    </div>
  )
}

export default ShareGuide

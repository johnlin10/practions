import React from 'react'
import SlideLink from '@/components/SlideLink/SlideLink'
import './Legal.scss'
import {
  TERMS_TITLE,
  TERMS_DESCRIPTION,
  PRIVACY_PATH,
  LEGAL_UPDATED,
  CONTACT_EMAIL,
} from './meta'
import { usePageMeta } from '@/hooks/usePageMeta'

/**
 * [component] TermsContent
 * 服務條款內文：頁面與新手引導的底部彈出視窗共用；privacyLink 可換成不離開目前畫面的連結
 */
export function TermsContent({
  privacyLink,
}: {
  privacyLink?: React.ReactNode
}): React.ReactElement {
  return (
    <>
      <p>使用 Practions 即表示您同意以下條款，如果不同意，請停止使用。</p>
      <p className="legal-updated">最後更新：{LEGAL_UPDATED}</p>

      <div className="legal">
        <section>
          <h2>服務內容</h2>
          <p>
            Practions 是免費提供的題庫練習工具，涵蓋 PVQC
            與多個課程的題庫，並提供隨手練、錯題複習、掌握度與輔助朗讀等練習功能。不登入就能使用；登入
            Google
            帳號後，可以在不同裝置同步測驗與練習紀錄，並查看個人學習統計與自訂顯示暱稱。個人資料的處理方式請見
            {privacyLink ?? (
              <SlideLink to={PRIVACY_PATH} direction="jump">
                隱私權政策
              </SlideLink>
            )}
            。
          </p>
        </section>

        <section>
          <h2>非官方服務</h2>
          <p>
            Practions 不是 PVQC、AIL
            等證照的主辦或發證單位，也不是學校或任何考試機構的官方服務。部分題庫由授課老師提供，但練習成績不會計入課程成績，也不代表正式考試的結果。
          </p>
        </section>

        <section>
          <h2>題庫內容</h2>
          <ul>
            <li>
              題庫由老師與同學提供。Practions
              會盡力確認內容正確，但不保證每一題的題目與答案都正確，或與正式考試一致。
            </li>
            <li>
              發現題目或答案有誤，歡迎登入後到「設定」點「回報問題或建議」，或來信回報。
            </li>
            <li>
              題目的著作權屬於原作者。如果您是權利人，並認為內容侵害了您的權利，請來信告知，Practions
              會盡快確認並處理。
            </li>
            <li>題庫只供個人學習練習，請勿用於商業用途。</li>
          </ul>
        </section>

        <section>
          <h2>分享自訂題庫</h2>
          <ul>
            <li>
              您可以用連結分享自己建立的題庫。知道連結的人都能查看並加入，也會看到您的帳號暱稱。
            </li>
            <li>
              您保有題庫內容的權利，並同意 Practions
              為了提供分享功能，保存內容並顯示給查看與加入的人。
            </li>
            <li>
              您要對分享的內容負責，請確認有權利分享，且不含個人資料、違法、攻擊性或不適當的內容。
            </li>
            <li>
              停止分享或刪除題庫後，連結會立即失效，但已加入的人仍可使用最後發布的版本。
            </li>
            <li>
              分享的題庫由使用者自行建立，Practions
              不會事先審核，也不保證內容正確。發現內容有誤或不適當時，可以在題庫中回報。
            </li>
            <li>
              Practions
              可以移除違反條款或收到侵權通知的題庫。移除後，已加入的人也無法繼續使用，作者不能再分享這個題庫。
            </li>
          </ul>
        </section>

        <section>
          <h2>考試期間鎖定</h2>
          <p>
            為了避免正式考試時查閱答案，Practions
            可以在考試期間暫時鎖定該科目，鎖定期間無法查看這個科目的題庫、進行測驗或查看相關的測驗紀錄，時間一過會自動解鎖。
          </p>
        </section>

        <section>
          <h2>帳號</h2>
          <p>
            Practions 使用 Google
            帳號登入，請自行保管好帳號安全。每個帳號只能存取自己的測驗紀錄。
          </p>
        </section>

        <section>
          <h2>使用規範</h2>
          <p>使用 Practions 時，請勿：</p>
          <ul>
            <li>攻擊、干擾或試圖破壞 Practions 的服務</li>
            <li>試圖存取其他使用者的資料</li>
            <li>分享侵害他人權利、含有他人個人資料，或違法、不適當的內容</li>
            <li>使用自動化程式大量存取網站或下載題庫</li>
          </ul>
          <p>違反以上規範時，Practions 可以停止該帳號的使用。</p>
        </section>

        <section>
          <h2>服務變更與停止</h2>
          <p>
            Practions
            可能隨時調整功能，或暫停、停止服務。停止服務前會盡量提前公告，讓您有時間匯出您的資料。
          </p>
        </section>

        <section>
          <h2>免責聲明</h2>
          <p>
            Practions
            依現況提供，不保證服務不會中斷或沒有錯誤，建議定期匯出測驗紀錄備份。錯題、掌握度、學習統計與練習成績只供練習參考，不代表考試結果。因使用
            Practions
            造成的損失，包括紀錄遺失、題目錯誤或考試結果，在法律允許的範圍內，Practions
            不負賠償責任。
          </p>
        </section>

        <section>
          <h2>條款更新</h2>
          <p>
            條款有變更時，會更新本頁上方的日期；變更後繼續使用
            Practions，即表示您同意更新後的條款。
          </p>
        </section>

        <section>
          <h2>準據法</h2>
          <p>本條款依中華民國法律解釋與適用。</p>
        </section>

        <section>
          <h2>聯絡方式</h2>
          <p>
            對這份條款有任何問題，請來信{' '}
            <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>。
          </p>
        </section>
      </div>
    </>
  )
}

/**
 * [page] Terms component
 * 服務條款：服務內容、非官方聲明、題庫來源與著作權、考試期間鎖定、使用規範與免責
 */
function Terms(): React.ReactElement {
  usePageMeta(TERMS_TITLE, TERMS_DESCRIPTION)

  return (
    <div className="page">
      <div className="page-container">
        <h1>
          <SlideLink
            direction="pop"
            className="pre-path no-style"
            to="/settings"
          >
            設定 /
          </SlideLink>{' '}
          服務條款
        </h1>
        <TermsContent />
      </div>
    </div>
  )
}

export default Terms

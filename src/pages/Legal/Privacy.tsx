import React from 'react'
import SlideLink from '@/components/SlideLink/SlideLink'
import './Legal.scss'
import {
  PRIVACY_TITLE,
  PRIVACY_DESCRIPTION,
  LEGAL_UPDATED,
  CONTACT_EMAIL,
} from './meta'
import { usePageMeta } from '@/hooks/usePageMeta'

/**
 * [component] PrivacyContent
 * 隱私權政策內文：頁面與新手引導的底部彈出視窗共用
 */
export function PrivacyContent(): React.ReactElement {
  return (
    <>
      <p>
        Practions 是免費提供的題庫練習工具，涵蓋 PVQC
        與多個課程的題庫。這份政策說明 Practions
        會收集哪些資料、怎麼使用，以及您可以怎麼管理自己的資料。
      </p>
      <p className="legal-updated">最後更新：{LEGAL_UPDATED}</p>

      <div className="legal">
        <section>
          <h2>不登入也能使用</h2>
          <p>
            未登入時，測驗紀錄、自訂題庫與設定只存在您這台裝置的瀏覽器裡，不會傳到任何伺服器。清除瀏覽器資料或刪除主畫面
            App 時，這些資料也會一起消失。
          </p>
        </section>

        <section>
          <h2>登入後收集的資料</h2>
          <p>使用 Google 帳號登入時，Practions 會取得並保存：</p>
          <ul>
            <li>
              Google 帳號的名稱、email 與大頭貼，由 Google
              提供，用來顯示您登入的是哪個帳號
            </li>
            <li>
              您在「個人中心」頁面自行設定的 Practions
              暱稱（選填，用於介面顯示與跨裝置同步；分享自訂題庫時，其他人會看到這個暱稱。不會變更您的
              Google 帳號）
            </li>
            <li>
              練習設定，包括加入的題庫、目前練習的題庫、是否報考 PVQC Spelling
              選考，以及是否看過新功能導覽，用來在換裝置登入時保留這些設定
            </li>
            <li>
              測驗與練習紀錄，包括一般測驗、PVQC
              測驗、隨手練與錯題複習的作答題目與答案、分數和作答時間
            </li>
            <li>
              您建立的自訂題庫，包括題庫的名稱、說明、題目或單字，以及建立與修改的時間
            </li>
            <li>
              您加入的別人分享的題庫，以及加入的時間，用來在作者停止分享後仍能提供題庫給您。作者看不到有誰加入
            </li>
            <li>
              您主動送出的回報與建議，包括您選的類別、寫的說明，以及送出時自動附上的頁面、題庫與題號、裝置類型（例如
              iPhone · Safari）和 Practions 版本
            </li>
          </ul>
          <p>
            錯題、掌握度與學習統計是在您的裝置上從測驗與練習紀錄計算出來的，Practions
            不會另外收集或保存這些資料。
          </p>
          <p>
            Practions 不會取得您的 Google 密碼，也不會讀取 Gmail、雲端硬碟等其他
            Google 服務的內容。
          </p>
        </section>

        <section>
          <h2>分享自訂題庫</h2>
          <p>
            自訂題庫預設只有您本人能查看。您選擇以連結分享時，以下內容會公開給知道連結的人，不需要登入就能查看：
          </p>
          <ul>
            <li>題庫的名稱、說明、題目或單字，以及最後更新的時間</li>
            <li>
              您在 Practions 設定的帳號暱稱。不會顯示您的 Google 名稱、email
              或大頭貼
            </li>
          </ul>
          <p>
            之後的修改要由您選擇「發布更新」才會公開。您可以隨時停止分享或刪除題庫，連結會立即失效；但為了不影響別人的練習，已加入的人仍可使用最後發布的版本，直到所有人都移除為止。刪除題庫或帳號後，這個版本不會再顯示您的暱稱，也不再與您的帳號關聯。
          </p>
          <p>
            其他人對您分享的題庫送出的回報由 Practions
            處理，回報內容可能提供給您，但不會透露回報者的身分。
          </p>
        </section>

        <section>
          <h2>資料的用途</h2>
          <p>
            這些資料只用來讓您在不同裝置看到同一份測驗紀錄與自訂題庫，讓您分享題庫，以及處理您的回報並回覆處理進度。Practions
            不會把資料用於廣告，除了您選擇分享的內容，不會出售或提供給他人，也不會用來分析您的個人行為。
          </p>
        </section>

        <section>
          <h2>資料存放在哪裡</h2>
          <p>
            登入後的資料存放在 Google Firebase（Authentication、Cloud Firestore
            與 Cloud Functions），伺服器位於台灣（asia-east1
            區域）。資料庫規則限定只有您本人登入後，才能讀取與修改自己的資料，您選擇分享的題庫除外；您送出的回報只有您本人與
            Practions
            開發者看得到，開發者處理回報時會看到您的暱稱，但看不到您的測驗紀錄與沒有分享的自訂題庫。
          </p>
          <p>
            Practions 使用 Google Firebase 提供登入、資料儲存與網站託管。
            網站的字型與圖示由 Practions 自行提供，不會連線到 Google Fonts。
          </p>
          <p>
            為了防止自動程式濫用分享功能，登入或打開分享的題庫時會使用 Google
            提供的 Firebase App Check 與 reCAPTCHA Enterprise，由 Google
            分析瀏覽器與裝置資訊，判斷是否為正常使用。
          </p>
          <p>
            使用 Firebase 時，Google 會依{' '}
            <a
              href="https://policies.google.com/privacy?hl=zh-TW"
              target="_blank"
              rel="noreferrer"
            >
              Google 隱私權政策
            </a>{' '}
            處理連線資訊，例如 IP 位址。
          </p>
          <p>
            「朗讀題目」輔助功能使用的是預先製作並存放於 Practions
            的題庫語音包，會在您開啟功能並進入該題庫時下載至裝置播放，不涉及個人資料傳送；若裝置離線且尚未下載語音包，才會暫時改用瀏覽器內建語音朗讀。
          </p>
          <p>
            PVQC
            聽力題的語音由瀏覽器內建的語音功能播放。部分瀏覽器提供的線上語音（例如
            Chrome 的 Google 語音、Edge
            的線上自然語音）會把要朗讀的英文單字傳給瀏覽器廠商合成聲音，傳送的只有單字，不包含您的個人資料。
          </p>
        </section>

        <section>
          <h2>Cookie 與追蹤</h2>
          <p>
            Practions 沒有使用分析工具、廣告或追蹤用的
            Cookie。瀏覽器的儲存空間只用來保存您的設定、測驗與練習紀錄、自訂題庫、登入狀態、已下載的題庫語音包（可於設定頁隨時刪除），以及離線使用時需要的網站檔案。
          </p>
        </section>

        <section>
          <h2>保存期間</h2>
          <p>
            資料會保存到您自行刪除，或 Practions
            停止服務為止。停止服務前會提前公告，讓您有時間匯出您的資料。
          </p>
        </section>

        <section>
          <h2>您的權利</h2>
          <p>依照個人資料保護法，您可以隨時：</p>
          <ul>
            <li>
              查看：在「紀錄」與「個人中心」頁面查看您的所有紀錄與學習統計
            </li>
            <li>
              修改暱稱：登入後可在「個人中心」頁面隨時修改或清除在 Practions
              顯示的暱稱
            </li>
            <li>
              查看回報：登入後在「設定」的「我的回報」查看您送出的回報、處理進度與回覆
            </li>
            <li>匯出：到「設定」點「匯出紀錄」，下載完整的備份檔</li>
            <li>
              匯出自訂題庫：在題庫編輯頁的「設定」點「匯出題目」或「匯出單字」，下載可以用試算表開啟的檔案
            </li>
            <li>匯入：到「設定」點「匯入紀錄」，把備份檔的紀錄加回來</li>
            <li>
              刪除單筆紀錄：在「紀錄」頁面把紀錄向左滑，登入時會一併刪除雲端上的這筆紀錄
            </li>
            <li>
              刪除所有紀錄：到「設定」點「清除紀錄」，登入時會一併刪除雲端上的紀錄
            </li>
            <li>
              刪除自訂題庫：在題庫編輯頁的「設定」點「刪除題庫」，登入時會一併刪除帳號中的這個題庫；分享中的題庫也會停止分享
            </li>
            <li>
              停止分享：在題庫編輯頁的「設定」點「停止分享」，連結會立即失效
            </li>
            <li>
              移除加入的題庫：在題庫資訊頁點「移除題庫」，會一併刪除加入的紀錄
            </li>
            <li>
              刪除帳號：登入後到「設定」點「刪除帳號」，會永久刪除您在 Practions
              的帳號、自訂暱稱、練習設定、自訂題庫、所有雲端測驗紀錄與您送出的回報，這台裝置上的資料也會一併清除，刪除後無法復原。您的
              Google 帳號本身不受影響
            </li>
            <li>
              停止同步：登出後，新的測驗紀錄與自訂題庫只會存在這台裝置；登出前已保存到帳號的自訂題庫，會從這台裝置清除
            </li>
          </ul>
        </section>

        <section>
          <h2>未成年使用者</h2>
          <p>
            Practions 的使用者多為學生。未滿 18
            歲的使用者，請在家長或監護人了解這份政策後再登入使用。
          </p>
        </section>

        <section>
          <h2>政策更新</h2>
          <p>
            政策有變更時，會更新本頁上方的日期；重大變更會另外在網站或更新紀錄中說明。
          </p>
        </section>

        <section>
          <h2>聯絡方式</h2>
          <p>
            對這份政策或您的資料有任何問題，請來信{' '}
            <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>。
          </p>
        </section>
      </div>
    </>
  )
}

/**
 * [page] Privacy component
 * 隱私權政策：依個資法告知事項，說明收集的資料、用途、存放位置與使用者的權利
 */
function Privacy(): React.ReactElement {
  usePageMeta(PRIVACY_TITLE, PRIVACY_DESCRIPTION)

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
          隱私權政策
        </h1>
        <PrivacyContent />
      </div>
    </div>
  )
}

export default Privacy

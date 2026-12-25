import React, { useEffect } from 'react'
import {
  Outlet,
  ScrollRestoration,
  useLocation,
  type Location,
} from 'react-router-dom'
import './App.scss'

// components
import BottomNav from './components/BottomNav/BottomNav'
import Dialog from './components/Dialog/Dialog'
import FeedbackModal from './components/FeedbackModal/FeedbackModal'
import Tour from './components/Tour/Tour'

// data
import { runMigrations } from '@/data/migrations'
import { useHistoryStore } from '@/data/historyStore'
import {
  reconcileEnrollmentWithHistory,
  useEnrollment,
  useEnrollmentDataReady,
} from '@/data/enrollmentStore'
import { useCustomBankStatus } from '@/data/customBankStore'
import { isCustomBankId } from '@/schemas/custom-bank'
import { showLegalNoticeOnce } from '@/pages/Legal/notice'
import { useUpdatePrompt } from '@/utils/serviceWorker'
import { enableUiSound } from '@/utils/sound'

/**
 * 捲動位置還原的鍵：列表頁依路徑記住位置（從詳情頁返回時停在原處），
 * 詳情頁每次開啟都是新的鍵，從頂端開始
 */
const scrollKey = (location: Location): string =>
  /^\/(bank|history)\/./.test(location.pathname)
    ? location.key
    : location.pathname

/**
 * App component
 * 所有頁面共用的外層：導覽列、捲動位置還原與全域設置
 */
function App(): React.ReactElement {
  const { pathname } = useLocation()
  const enrollmentReady = useEnrollmentDataReady()
  const enrollment = useEnrollment()
  const history = useHistoryStore()
  // 用到自訂題庫時，等本機資料讀完再顯示頁面，避免還沒讀到就顯示「找不到題庫」
  const customBanksLoading =
    useCustomBankStatus() === 'loading' &&
    [...enrollment.enrolled, ...pathname.split('/')].some(isCustomBankId)
  useUpdatePrompt()

  useEffect(() => {
    // 條款更新提示要在遷移之前：遷移會寫入標記，之後就分不出是不是第一次開啟
    showLegalNoticeOnce()
    // 執行跨版本資料遷移（集中於 data/migrations）
    runMigrations()
  }, [])

  // 既有老用戶或剛登入但雲端尚未建立 enrollment 的帳號：等資料就緒後自動協調，不讓訪客本機清單覆蓋老帳號
  useEffect(() => {
    if (!enrollmentReady) return
    reconcileEnrollmentWithHistory(history)
  }, [
    enrollmentReady,
    enrollment.onboardingCompleted,
    enrollment.enrolled.length,
    history,
  ])

  // 全站 6 類物理造型互動音效（按下即響，觸控自動防滑動誤觸，放開不重複）
  useEffect(() => enableUiSound(), [])

  // 頁面向上捲動超過標題停靠距離後標記 data-scrolled，讓 sticky 標題底部顯示分隔邊框與層級漸層
  useEffect(() => {
    const THRESHOLD = 40
    let prev: boolean | null = null
    const update = (): void => {
      const scrolled = window.scrollY > THRESHOLD
      if (scrolled === prev) return
      prev = scrolled
      if (scrolled) {
        document.documentElement.dataset.scrolled = 'true'
      } else {
        delete document.documentElement.dataset.scrolled
      }
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => {
      window.removeEventListener('scroll', update)
      delete document.documentElement.dataset.scrolled
    }
  }, [pathname])

  return (
    <>
      <a className="skip-link" href="#main-content">
        跳至主要內容
      </a>
      <ScrollRestoration getKey={scrollKey} />
      <BottomNav />
      {/* 進出第二層時，上層畫面左緣的柔和漸層（App.scss） */}
      <div className="push-edge" aria-hidden="true" />
      <main id="main-content" tabIndex={-1}>
        {customBanksLoading ? <div className="page" /> : <Outlet />}
      </main>
      <FeedbackModal />
      <Dialog />
      <Tour />
    </>
  )
}

export default App

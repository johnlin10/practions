import React from 'react'
import ReactDOM from 'react-dom/client'
import '@/assets/fonts/fonts.scss'
import '@/index.scss'
import { router } from '@/router'
import { RouterProvider } from 'react-router-dom'
import { QuizProvider } from '@/context/QuizContext'
import ErrorBoundary from '@/components/ErrorBoundary/ErrorBoundary'
import LegacySite from '@/pages/LegacySite/LegacySite'
import { initTheme } from '@/utils/theme'
import { initFontSize } from '@/utils/fontSize'
import { initAuth, isLegacySite } from '@/data/authStore'
import { registerServiceWorker } from '@/utils/serviceWorker'

initTheme()
initFontSize()
initAuth()
registerServiceWorker()

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('Failed to find the root element')
}

const root = ReactDOM.createRoot(rootElement)
root.render(
  <React.StrictMode>
    <ErrorBoundary>
      {/* 舊網址停用：所有頁面都換成搬家畫面，只保留匯出測驗紀錄 */}
      {isLegacySite ? (
        <LegacySite />
      ) : (
        <QuizProvider>
          <RouterProvider
            router={router}
            future={{ v7_startTransition: true }}
          />
        </QuizProvider>
      )}
    </ErrorBoundary>
  </React.StrictMode>,
)

// 從主畫面開啟（PWA）時，首屏至少顯示 SPLASH_MIN_MS（從開啟頁面起算），再淡出露出畫面
// 瀏覽器開啟時首屏已由 CSS 隱藏，直接移除
const SPLASH_MIN_MS = 1000
const splash = document.querySelector('.splash')
if (splash && !window.matchMedia('(display-mode: standalone)').matches) {
  splash.remove()
} else if (splash) {
  setTimeout(
    () => {
      splash.classList.add('hide')
      setTimeout(() => splash.remove(), 500) // 對應 index.html 的 transition 時間
    },
    Math.max(0, SPLASH_MIN_MS - performance.now()),
  )
}

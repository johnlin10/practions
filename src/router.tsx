import { createBrowserRouter, Navigate } from 'react-router-dom'

import App from './App'

// pages
import Home from './pages/Home/Home'
import Quiz from './pages/Quiz/Quiz'
import Bank from './pages/Bank/Bank'
import SingleBank from './pages/Bank/ui/SingleBank'
import History from './pages/History/History'
import SingleHistory from './pages/History/ui/SingleHistory'
import Settings from './pages/Settings/Settings'
import Me from './pages/Me/Me'
import MyReports from './pages/MyReports/MyReports'
import SubjectInsight from './pages/SubjectInsight/SubjectInsight'
import SubjectStuck from './pages/SubjectInsight/SubjectStuck'
import PVQCSetup from './pages/PVQC/PVQCSetup'
import Practice from './pages/Practice/Practice'
import WordPractice from './pages/WordPractice/WordPractice'
import Onboarding from './pages/Onboarding/Onboarding'
import MySubjects from './pages/MySubjects/MySubjects'
import CreateBank from './pages/CustomBank/CreateBank'
import EditBank from './pages/CustomBank/EditBank'
import EditQuestion from './pages/CustomBank/EditQuestion'
import ImportBank from './pages/CustomBank/ImportBank'
import Guide from './pages/Guide/Guide'
import ShareGuide from './pages/Guide/ShareGuide'
import Install from './pages/Install/Install'
import Learning from './pages/Learning/Learning'
import Changelog from './pages/Changelog/Changelog'
import Transfer from './pages/Transfer/Transfer'
import Privacy from './pages/Legal/Privacy'
import Terms from './pages/Legal/Terms'

// data
import { GUIDE_PATH, SHARE_GUIDE_PATH } from './pages/Guide/meta'
import { INSTALL_PATH, INSTALL_LEGACY_PATH } from './pages/Install/meta'
import {
  TRANSFER_PATH,
  TRANSFER_LEGACY_PATH,
  MOVE_PATH,
} from './pages/Transfer/meta'
import { LEARNING_PATH, LEARNING_LEGACY_PATH } from './pages/Learning/meta'
import { LEGACY_SUBJECTS } from './data/subjects'
import { MY_REPORTS_PATH } from './data/feedback'

// components
import { RouteErrorBoundary } from './components/ErrorBoundary/ErrorBoundary'
import { debugRoutes } from 'virtual:debug-ui'

// 舊科目 ID 的網址（書籤、分享連結）轉到目前的科目
const legacyRedirects = (base: string) =>
  Object.entries(LEGACY_SUBJECTS).map(([oldId, { id }]) => ({
    path: `${base}/${oldId}`,
    element: <Navigate to={`${base}/${id}`} replace />,
  }))

// data router：頁面轉場（viewTransition）與捲動位置還原（ScrollRestoration）都只支援 data router
export const router = createBrowserRouter(
  [
    {
      element: <App />,
      errorElement: <RouteErrorBoundary />,
      children: [
        { path: '/', element: <Home /> },
        { path: '/onboarding', element: <Onboarding /> },
        { path: '/subjects', element: <MySubjects /> },
        { path: '/subjects/new', element: <CreateBank /> },
        { path: '/subjects/:bankId', element: <EditBank /> },
        { path: '/subjects/:bankId/import', element: <ImportBank /> },
        // key：從新增切換到編輯時重新開始，不沿用正在輸入的內容
        {
          path: '/subjects/:bankId/new',
          element: <EditQuestion key="new" />,
        },
        {
          path: '/subjects/:bankId/:questionId',
          element: <EditQuestion key="edit" />,
        },
        { path: '/quiz', element: <Quiz /> },
        { path: '/quiz/:subjectId', element: <Quiz /> },
        ...legacyRedirects('/quiz'),
        { path: '/pvqc', element: <PVQCSetup /> },
        { path: '/practice', element: <Practice /> },
        { path: '/practice/words/:subjectId', element: <WordPractice /> },
        // 錯題複習併進練習頁前的網址
        { path: '/review', element: <Navigate to="/practice" replace /> },
        {
          path: '/history',
          element: <History scope="quiz" />,
          children: [{ path: ':id', element: <SingleHistory /> }],
        },
        {
          path: '/practice/history',
          element: <History scope="practice" />,
          children: [{ path: ':id', element: <SingleHistory /> }],
        },
        {
          path: '/bank',
          element: <Bank />,
          children: [
            { path: ':subjectId', element: <SingleBank /> },
            ...legacyRedirects('/bank'),
          ],
        },
        { path: '/me', element: <Me /> },
        // 題庫分析：個人中心與練習頁各有入口，返回時回到原本的頁面
        ...['/me', '/practice'].flatMap((parent) => [
          {
            path: `${parent}/subject/:subjectId`,
            element: <SubjectInsight />,
          },
          {
            path: `${parent}/subject/:subjectId/stuck`,
            element: <SubjectStuck />,
          },
        ]),
        { path: MY_REPORTS_PATH, element: <MyReports /> },
        { path: '/settings', element: <Settings /> },
        // 管理員頁面另外打包，一般同學不會下載
        {
          path: '/admin',
          lazy: () =>
            import('./pages/Admin/Admin').then((m) => ({
              Component: m.default,
            })),
        },
        // 學習統計升級為「個人中心」主頁前的舊網址
        { path: '/settings/stats', element: <Navigate to="/me" replace /> },
        { path: GUIDE_PATH, element: <Guide /> },
        { path: SHARE_GUIDE_PATH, element: <ShareGuide /> },
        { path: INSTALL_PATH, element: <Install /> },
        { path: TRANSFER_PATH, element: <Transfer variant="phone" /> },
        { path: MOVE_PATH, element: <Transfer variant="move" /> },
        { path: LEARNING_PATH, element: <Learning /> },
        // 搬到使用指南前的網址（書籤、分享連結）
        ...[
          [INSTALL_LEGACY_PATH, INSTALL_PATH],
          [TRANSFER_LEGACY_PATH, TRANSFER_PATH],
          [LEARNING_LEGACY_PATH, LEARNING_PATH],
        ].map(([from, to]) => ({
          path: from,
          element: <Navigate to={to} replace />,
        })),
        { path: '/settings/changelog', element: <Changelog /> },
        { path: '/settings/privacy', element: <Privacy /> },
        { path: '/settings/terms', element: <Terms /> },
        ...debugRoutes,
        // 未知路徑導回首頁
        { path: '*', element: <Navigate to="/" replace /> },
      ],
    },
  ],
  { future: { v7_relativeSplatPath: true } },
)

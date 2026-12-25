import React, { useEffect, useState, useMemo, useRef } from 'react'
import { useParams, useLocation, Navigate } from 'react-router-dom'
import './Quiz.scss'

// components
import Timer from '../../components/Timer/Timer'
import QuestionReportButton from '@/components/QuestionReportButton/QuestionReportButton'
import SubjectSwitcher from '@/components/SubjectSwitcher/SubjectSwitcher'
import PVQCSetup from '@/pages/PVQC/PVQCSetup'
import { usesWordPractice } from '@/data/wordPractice'
import { buildWordQuizFlow } from '@/utils/quiz-plan'
import { snapshotAnswer } from '@/data/feedback'
import PVQCWriteQuestion from './components/PVQCWriteQuestion'
import PVQCReadQuestion from './components/PVQCReadQuestion'
import PVQCListenQuestion from './components/PVQCListenQuestion'
import PVQCPronunciationQuestion from './components/PVQCPronunciationQuestion'
import PVQCReadListenQuestion from './components/PVQCReadListenQuestion'
import StandardQuestion from './components/StandardQuestion'
import QuizStartCard from './components/QuizStartCard'
import RecentRecords from '@/pages/History/ui/RecentRecords'
import { OptionImage } from '../../components/QuestionImage/QuestionImage'
import {
  CompleteEmblem,
  FeedbackBadge,
  MasteryEmblem,
  PerfectEmblem,
  PreparingEmblem,
  RetryEmblem,
  StreakFlame,
} from '@/components/MotionGraphics'

// context
import { useQuiz } from '../../context/QuizContext'

// utils
import {
  generatePVQCOptions,
  generatePVQCPronunciationOptions,
} from '../../utils/pvqc-helpers'

// types
import { QuizFlowConfig, QuizStageConfig } from '../../types/quiz-flows'
import type { QuizState } from '../../types/answers'
import {
  QUESTION_TYPE_LABELS,
  Question,
  VocabularyQuestion,
} from '../../types/questions'

// data
import { findSubject } from '../../data/subjects'
import { historyPath } from '../History/meta'
import { getAllHistory, getHistoryById } from '@/data/historyStore'
import {
  computeMasteryGain,
  masteryPercent,
  type MasteryGain,
} from '@/data/mastery'
import { buildHistoryRecord } from '../../utils/detailed-results'
import {
  enrollSubject,
  getEnrollment,
  useActiveSubject,
  useEnrollment,
  useEnrollmentReady,
} from '@/data/enrollmentStore'

// utils
import { speakEnglish, cancelSpeech, primeSpeech } from '../../utils/tts'
import { ensureSubjectAudioPack, formatBytes } from '../../utils/audio-pack'
import { getSettings } from '@/data/settingsStore'
import {
  enableSoundUnlock,
  playCompleteSound,
  playFeedbackSound,
  playMasteryUpSound,
  playPerfectSound,
  playRetryIntroSound,
  playStageNextSound,
  playSummaryStepSound,
} from '../../utils/sound'
import { isAutoSpeechMode } from '../../utils/quiz-audio'
import { QUIZ_MODES, needsCheckButton } from '../../types/quiz-modes'
import {
  answerKey,
  baseStageId,
  isRetryStage,
  retryStageId,
} from '../../utils/answer-key'
import { toDisplayIndex } from '../../utils/option-order'
import { showAlert } from '../../utils/dialog'
import {
  randomPrepareFrames,
  randomPrepareMs,
} from '../../utils/prepare-progress'
import SlideLink from '@/components/SlideLink/SlideLink'
import SubjectNotFound from '@/components/SubjectNotFound/SubjectNotFound'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'

// interfaces
// 預覽所有題目的彈窗元件 Props 介面
/** 目前流程第 index 題所屬的階段；打散各階段時每題不同。 */
const stageAt = (state: QuizState, index: number): QuizStageConfig =>
  state.sequenceStages?.[index] ?? state.currentStage
const questionKeyAt = (state: QuizState, index: number): string =>
  answerKey(stageAt(state, index).stageId, state.currentQuestions[index].id)

interface PreviewAllQuestionsProps {
  close: () => void
  pvqcOptionsCache: Record<string, string[]>
}

/** 即時回饋答錯時列出的正確答案：選項字母與內容（多選依畫面順序由 A 到 D 列出），是非題為 O／X 圖示。 */
function CorrectAnswers({
  question,
  optionOrder,
}: {
  question: Question
  optionOrder?: number[]
}) {
  const options = (indexes: number[], texts: string[], images?: string[]) =>
    [...indexes]
      .sort(
        (a, b) =>
          toDisplayIndex(a, optionOrder) - toDisplayIndex(b, optionOrder),
      )
      .map((index) => (
        <li key={index}>
          <span className="option-letter">
            {String.fromCharCode(65 + toDisplayIndex(index, optionOrder))}
          </span>
          <OptionImage name={images?.[index]} />
          {texts[index]}
        </li>
      ))

  switch (question.type) {
    case 'single_choice':
      return (
        <ul>
          {options(
            [question.correctIndex],
            question.options,
            question.optionImages,
          )}
        </ul>
      )
    case 'multiple_choice':
      return (
        <ul>
          {options(
            question.correctIndexes,
            question.options,
            question.optionImages,
          )}
        </ul>
      )
    case 'true_false':
      return (
        <ul>
          <li>
            <span className="material-symbols-outlined" aria-hidden="true">
              {question.correctAnswer ? 'circle' : 'close'}
            </span>
            <span className="visually-hidden">
              {question.correctAnswer ? '是（正確）' : '否（錯誤）'}
            </span>
          </li>
        </ul>
      )
    case 'vocabulary':
      // 單字題：英文、中文，可以再聽一次發音
      return (
        <ul>
          <li>
            <strong>{question.english}</strong>
            {question.chinese}
            <button
              type="button"
              className="quiz-feedback-speak"
              data-sound="none"
              aria-label="播放發音"
              onClick={() => speakEnglish(question.english, { rate: 0.85 })}
            >
              <span className="material-symbols-rounded" aria-hidden="true">
                volume_up
              </span>
            </button>
          </li>
        </ul>
      )
    default:
      return null
  }
}

// 科目列表：只列出開放測驗的題庫，並依題組分組
// 完美作答畫面的彩帶：圖示放到最大（1.4 秒）時噴出；位置、延遲、落下速度隨機（顏色由 CSS 依序輪替）
const confetti: React.CSSProperties[] = Array.from({ length: 36 }, () => ({
  left: `${Math.random() * 100}%`,
  animationDelay: `${1.4 + Math.random() * 0.4}s`,
  animationDuration: `${1.6 + Math.random() * 1.2}s`,
}))

/** 即時回饋答對時的標題：依連對題數加上對應的簡短激勵語。 */
function correctFeedbackTitle(streak: number): string {
  if (streak >= 10) return `太穩了！連續答對 ${streak} 題`
  if (streak >= 6) return `手感火熱！連續答對 ${streak} 題`
  if (streak >= 3) return `答對了！連續 ${streak} 題`
  return '答對了！'
}

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

interface ExitingQuestionSnapshot {
  id: number
  node: React.ReactElement
  scrollTop: number
  outcomeClass: string
}

interface ExitingFeedbackSnapshot {
  id: number
  correct: boolean
  title: string
  question: Question
  answer: Parameters<typeof snapshotAnswer>[1]
  optionOrder?: number[]
}

/**
 * [page] Quiz page
 * 測驗頁面，支援科目選擇、PVQC 測驗和標準測驗，並提供預覽所有題目的功能
 */
function Quiz(): React.ReactElement {
  // 取得科目 ID
  const { subjectId } = useParams<{ subjectId: string }>()
  // 導航函數：開始作答、交卷離開都是兩個獨立頁面之間的跳轉
  const slideTo = useSlideNavigate()
  // 取得當前路徑
  const location = useLocation()
  // 取得科目資訊：進入作答時就固定，自訂題庫在作答途中被修改或刪除，不影響這次作答
  const subject = useMemo(
    () => (subjectId ? (findSubject(subjectId) ?? null) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [subjectId, location.key],
  )
  const enrollmentReady = useEnrollmentReady()
  const enrollment = useEnrollment()
  const activeSubject = useActiveSubject()
  // 預覽所有題目的狀態
  const [previewAllQuestions, setPreviewAllQuestions] = useState<boolean>(false)
  // 是否顯示「正在準備」畫面
  const [preparing, setPreparing] = useState<boolean>(true)
  // 這次準備畫面停留的時間（每次隨機）
  const [prepareMs, setPrepareMs] = useState<number>(randomPrepareMs)
  // 需要下載語音包時，由三段流程接管進度條與提示文字（準備題目 → 下載語音包 → 準備題目）
  const [prepareStage, setPrepareStage] = useState<{
    barPercent: number
    hint: string
  } | null>(null)
  // 三段流程結束後的淡出階段
  const [prepareFadingOut, setPrepareFadingOut] = useState<boolean>(false)
  // 準備畫面的進度條
  const prepareBarRef = useRef<HTMLDivElement>(null)
  // 已經按過「繼續」的再練一次階段（之前先顯示過渡畫面）
  const [retryIntroDone, setRetryIntroDone] = useState<string | null>(null)
  // 已播放過「再練一次」過渡音的階段，避免同一輪重複播放
  const retrySoundedRound = useRef<string | null>(null)
  // 已播放過答對／答錯音效的題目鍵，避免重複播放
  const soundedKey = useRef('')
  // 錯題複習／隨手練做完：交卷前先顯示結算畫面（第一輪全對是完美作答），
  // 若本次掌握度有增加，按「繼續」由右向左滑入掌握度進度頁，最後再按「查看結果／退出」交卷
  const [finished, setFinished] = useState(false)
  const [summaryPhase, setSummaryPhase] = useState<
    'idle' | 'buildup' | 'climax' | 'settle' | 'ready'
  >('idle')
  const [finishStep, setFinishStep] = useState<'summary' | 'mastery'>('summary')
  const [summaryExiting, setSummaryExiting] = useState(false)
  const [masteryGain, setMasteryGain] = useState<MasteryGain | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [masteryPhase, setMasteryPhase] = useState<
    'idle' | 'buildup' | 'climax' | 'settle' | 'ready'
  >('idle')
  const [masterySurging, setMasterySurging] = useState(false)
  const [masteryDisplayMastered, setMasteryDisplayMastered] = useState(0)
  const [masteryDisplayPercent, setMasteryDisplayPercent] = useState(0)
  const [masteryPop, setMasteryPop] = useState(false)
  const [masteryShimmer, setMasteryShimmer] = useState(false)
  const [masteryFooterVisible, setMasteryFooterVisible] = useState(false)
  const masterySoundedRef = useRef(false)
  // 即時回饋動畫狀態：進度條每次答對推進高光／脈動、雙槽左右換題、結果列退場、輪次退場前搖與分段雙色結算
  const [progressPulseSeq, setProgressPulseSeq] = useState(0)
  const [progressPulsing, setProgressPulsing] = useState(false)
  const [slideSeq, setSlideSeq] = useState(0)
  const [exitingQuestion, setExitingQuestion] =
    useState<ExitingQuestionSnapshot | null>(null)
  const [exitingFeedback, setExitingFeedback] =
    useState<ExitingFeedbackSnapshot | null>(null)
  const [roundTransition, setRoundTransition] = useState<
    'to-retry' | 'to-summary' | null
  >(null)
  const [retryIntroExiting, setRetryIntroExiting] = useState(false)
  const [summaryFirstPct, setSummaryFirstPct] = useState(0)
  const [summaryRetryPct, setSummaryRetryPct] = useState(0)
  const [summaryDisplayCount, setSummaryDisplayCount] = useState(0)
  const [summaryPopFirst, setSummaryPopFirst] = useState(false)
  const [summaryPopRetry, setSummaryPopRetry] = useState(false)
  const [summaryShimmer, setSummaryShimmer] = useState(false)
  const [summaryFooterVisible, setSummaryFooterVisible] = useState(false)
  const [feedbackLift, setFeedbackLift] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const navRef = useRef<HTMLDivElement>(null)
  const feedbackRef = useRef<HTMLDivElement>(null)
  const transitionTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([])
  const summaryRafRef = useRef<number | null>(null)
  const finishedSoundedRef = useRef(false)

  const clearTransitionTimers = (): void => {
    transitionTimersRef.current.forEach(clearTimeout)
    transitionTimersRef.current = []
    if (summaryRafRef.current !== null) {
      cancelAnimationFrame(summaryRafRef.current)
      summaryRafRef.current = null
    }
  }

  useEffect(() => () => clearTransitionTimers(), [])

  // 取得測驗上下文
  const {
    startQuiz,
    quizState,
    submitAnswer,
    finishQuiz,
    finishStage,
    handlePrev,
    handleNext,
    hasNextStage,
    checkAnswer,
    continueFeedback,
    skipListening,
  } = useQuiz()

  // 偵錯模式（網址加 ?debug，或 ?debug=題號 從該題開始）：依原順序出整個題庫、不計時、不存紀錄
  const debugParam = new URLSearchParams(location.search).get('debug')
  const debug = debugParam !== null
  // 自訂流程配置（從 PVQCSetup、錯題複習傳來），沒有就用科目預設
  const customFlowConfig: QuizFlowConfig | undefined =
    debug && subject
      ? {
          ...subject.flowConfig,
          type: 'single_stage',
          totalTimeLimit: 0,
          enforceStageTimer: false,
          instantFeedback: false,
          mixStages: false,
          debug: true,
          stages: [
            {
              ...subject.flowConfig.stages[0],
              stageId: 'debug',
              questionCount: subject.questions.length,
              composition: undefined,
              questionIds: undefined,
              timeLimit: 0,
            },
          ],
        }
      : (location.state as { customFlowConfig?: QuizFlowConfig } | null)
          ?.customFlowConfig
  // 直接開啟網址時用題庫的預設值；自訂單字題庫混合各種作答方式
  const defaultFlow =
    subject && usesWordPractice(subject)
      ? buildWordQuizFlow(
          subject,
          subject.flowConfig.stages[0].questionCount,
          subject.flowConfig.totalTimeLimit,
        )
      : subject?.flowConfig
  const returnTo: string | undefined = (
    location.state as { returnTo?: string } | null
  )?.returnTo
  const flowConfig = customFlowConfig ?? defaultFlow

  // 僅在進入作答頁時監聽互動以維持作答音效 AudioContext，平時瀏覽其他頁面不建立音訊環境
  useEffect(() => {
    if (!subject) return
    return enableSoundUnlock()
  }, [subject])

  // 當科目 ID 或路徑狀態改變時，先顯示「正在準備」；若開啟朗讀且需要下載語音包，
  // 將下載語音包嵌入準備流程中段（準備題目 → 下載語音包 → 準備題目），並維持足夠緩衝時長
  useEffect(() => {
    if (!subject) return

    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let rafId: number | null = null
    const controller = new AbortController()
    const wait = (duration: number) =>
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, duration)
      })
    const animateSpan = (
      durationMs: number,
      onFrame: (progress: number) => void,
    ) =>
      new Promise<void>((resolve) => {
        if (durationMs <= 0) {
          onFrame(1)
          resolve()
          return
        }
        const start = performance.now()
        const tick = (now: number) => {
          if (cancelled) return
          const t = Math.min(1, (now - start) / durationMs)
          // ease-out 曲線，滑動感與原本進度條一致
          const eased = 1 - (1 - t) * (1 - t)
          onFrame(eased)
          if (t < 1) {
            rafId = requestAnimationFrame(tick)
          } else {
            rafId = null
            resolve()
          }
        }
        rafId = requestAnimationFrame(tick)
      })

    const ms = debug ? 0 : randomPrepareMs()
    const startedAt = Date.now()
    setPrepareMs(ms)
    setPreparing(true)
    setPrepareStage(null)
    setPrepareFadingOut(false)
    setRetryIntroDone(null)
    setFinished(false)
    setSummaryPhase('idle')
    setFinishStep('summary')
    setSummaryExiting(false)
    setMasteryGain(null)
    setLeaving(false)
    setMasteryPhase('idle')
    setMasterySurging(false)
    setMasteryDisplayMastered(0)
    setMasteryDisplayPercent(0)
    setMasteryPop(false)
    setMasteryShimmer(false)
    setMasteryFooterVisible(false)
    masterySoundedRef.current = false
    setProgressPulseSeq(0)
    setProgressPulsing(false)
    setSlideSeq(0)
    setExitingQuestion(null)
    setExitingFeedback(null)
    setRoundTransition(null)
    setRetryIntroExiting(false)
    clearTransitionTimers()
    finishedSoundedRef.current = false
    retrySoundedRound.current = null
    soundedKey.current = ''

    const needsAudioPack =
      getSettings().readAloud && subject.baseQuestionType !== 'vocabulary'

    const finishPrepare = () => {
      if (cancelled) return
      startQuiz(
        flowConfig
          ? { ...subject, flowConfig }
          : subject,
      )
      // 偵錯模式指定題號時，直接跳到那一題
      const startIndex = subject.questions.findIndex((q) => q.id === debugParam)
      if (startIndex > 0) handleNext(startIndex)
      setPreparing(false)
      setPrepareStage(null)
      setPrepareFadingOut(false)
    }

    void (async () => {
      if (!needsAudioPack) {
        if (ms > 0) await wait(ms)
        finishPrepare()
        return
      }

      // 真實下載進度與狀態（與三段視覺節奏解耦，背景立即開始串流，畫面則依序平順呈現）
      let didStartDownload = false
      let isUpgradingPack = false
      let downloadDone = false
      let downloadFailed = false
      let totalBytes = 0
      let realRatio = 0
      let resolveStartSignal: (() => void) | null = null
      const downloadStartedPromise = new Promise<void>((resolve) => {
        resolveStartSignal = resolve
      })

      const downloadPromise = ensureSubjectAudioPack(subject.id, {
        signal: controller.signal,
        onDownloadStart: (bytes, isUpgrade) => {
          didStartDownload = true
          isUpgradingPack = isUpgrade
          totalBytes = bytes
          resolveStartSignal?.()
        },
        onProgress: (progress) => {
          didStartDownload = true
          totalBytes = progress.totalBytes || totalBytes
          // 寫入 IndexedDB 完成前最多保留在 99%，確保 100% 代表本機已可播放
          realRatio = Math.min(
            0.99,
            progress.totalBytes > 0
              ? progress.loadedBytes / progress.totalBytes
              : progress.percent / 100,
          )
          resolveStartSignal?.()
        },
      }).then((result) => {
        downloadDone = true
        if (result === 'downloaded') {
          realRatio = 1
        } else if (result !== 'cached') {
          downloadFailed = true
        }
        resolveStartSignal?.()
        return result
      })

      // 等待確認「需要下載」或「已快取／不需下載」
      await downloadStartedPromise
      if (cancelled) return

      if (!didStartDownload) {
        const result = await downloadPromise
        if (cancelled || result === 'aborted') return
        const remaining = Math.max(0, ms - (Date.now() - startedAt))
        if (remaining > 0) await wait(remaining)
        finishPrepare()
        return
      }

      if (debug) {
        const result = await downloadPromise
        if (cancelled || result === 'aborted') return
        finishPrepare()
        return
      }

      // 三段式準備流程：準備題目（0→22%）→ 下載語音包（22→84%）→ 準備題目（84→100%）
      const PHASE1_END = 22
      const PHASE2_END = 84
      const phase1Ms = 550
      const minDownloadMs = 1100 + Math.random() * 400
      const phase3Ms = 550 + Math.random() * 250

      // 階段一：正在準備題目（0% → 22%）
      setPrepareStage({ barPercent: 0, hint: '正在準備題目' })
      await animateSpan(phase1Ms, (eased) => {
        setPrepareStage({
          barPercent: PHASE1_END * eased,
          hint: '正在準備題目',
        })
      })
      if (cancelled) return

      // 階段二：正在下載語音包（22% → 84%，受真實進度與基本時長雙重控制）
      await new Promise<void>((resolve) => {
        const phase2Start = performance.now()
        const tick = (now: number) => {
          if (cancelled) return
          const timeCap = Math.min(1, (now - phase2Start) / minDownloadMs)
          const visualRatio = downloadFailed
            ? timeCap
            : Math.min(realRatio, timeCap)
          const pct = Math.min(100, Math.round(visualRatio * 100))
          const shownLoaded = Math.round(totalBytes * visualRatio)
          const verb = isUpgradingPack ? '正在更新語音包' : '正在下載語音包'
          const hint =
            totalBytes > 0
              ? `${verb} · ${pct}%（${formatBytes(shownLoaded)} / ${formatBytes(totalBytes)}）`
              : verb

          setPrepareStage({
            barPercent: PHASE1_END + (PHASE2_END - PHASE1_END) * visualRatio,
            hint,
          })

          if (
            downloadDone &&
            (downloadFailed || (realRatio >= 1 && timeCap >= 1))
          ) {
            rafId = null
            resolve()
          } else {
            rafId = requestAnimationFrame(tick)
          }
        }
        rafId = requestAnimationFrame(tick)
      })
      if (cancelled) return

      const finalResult = await downloadPromise
      if (cancelled || finalResult === 'aborted') return

      // 階段三：收尾準備題目（84% → 100%），最後停留片刻並淡出進入題目
      await animateSpan(phase3Ms, (eased) => {
        setPrepareStage({
          barPercent: PHASE2_END + (100 - PHASE2_END) * eased,
          hint: '正在準備題目',
        })
      })
      if (cancelled) return

      await wait(120)
      if (cancelled) return
      setPrepareFadingOut(true)
      await wait(200)
      finishPrepare()
    })()

    return () => {
      cancelled = true
      controller.abort()
      if (timer) clearTimeout(timer)
      if (rafId !== null) cancelAnimationFrame(rafId)
    }

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subjectId, location.state, location.search])

  // 準備畫面的進度條：沒有下載語音包時隨機分段跑滿；進入三段下載流程時交由 prepareStage 控制
  useEffect(() => {
    const bar = prepareBarRef.current
    // 偵錯模式不停留（prepareMs 為 0），或正在執行三段語音包流程時，不跑隨機動畫
    if (!preparing || !bar || !prepareMs || prepareStage !== null) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const animation = bar.animate(randomPrepareFrames(), {
      duration: prepareMs - 300,
      fill: 'forwards',
    })
    return () => animation.cancel()
  }, [preparing, prepareMs, prepareStage])

  //* 計算是否所有題目都已回答完畢（包含所有階段）
  const isAllQuestionsCompleted = useMemo(() => {
    // 確保 allStagesQuestions 已初始化
    if (
      !quizState.allStagesQuestions ||
      Object.keys(quizState.allStagesQuestions).length === 0
    ) {
      return false
    }

    // 每階段獨立判定：當前 stage 的每一題在該 stage 都要有答案
    return Object.entries(quizState.allStagesQuestions).every(
      ([stageId, questions]) =>
        questions.every(
          (question) =>
            quizState.answers[answerKey(stageId, question.id)] !== undefined,
        ),
    )
  }, [quizState.allStagesQuestions, quizState.answers])

  //* 計算「當前階段」是否全部回答完畢（用於顯示「下一階段」按鈕）
  const isCurrentStageCompleted = useMemo(() => {
    // 確保 currentQuestions 已初始化
    if (
      !quizState.currentQuestions ||
      quizState.currentQuestions.length === 0 ||
      !quizState.currentStage?.stageId
    ) {
      return false
    }

    // 檢查當前階段的所有題目是否都已回答（用 compound key）
    return quizState.currentQuestions.every(
      (_, i) => quizState.answers[questionKeyAt(quizState, i)] !== undefined,
    )
  }, [quizState])

  // 當前階段已作答的題數（進度條）
  const answeredCount = quizState.currentQuestions.filter(
    (_, i) => quizState.answers[questionKeyAt(quizState, i)] !== undefined,
  ).length

  //* 即時回饋（錯題複習）
  const instant = quizState.flowConfig.instantFeedback === true
  const retrying = isRetryStage(quizState.currentStage.stageId ?? '')
  // 各階段打散成一條流程（PVQC 錯題複習）
  const mixed = !!quizState.sequenceStages
  // 進入再練一次之前，先顯示過渡畫面（打散時整份只有一輪再練）
  const retryRoundKey = mixed ? 'mixed' : quizState.currentStage.stageId
  const showRetryIntro = retrying && retryIntroDone !== retryRoundKey
  const currentQuestion =
    quizState.currentQuestions[quizState.currentQuestionIndex]
  const currentKey = currentQuestion
    ? answerKey(quizState.currentStage.stageId, currentQuestion.id)
    : ''
  // 偵錯模式：網址的題號跟著目前這題，改題庫資料重新載入後停在同一題
  // 直接改網址、不經過 router，才不會重新出題
  const currentId = currentQuestion?.id
  useEffect(() => {
    if (!debug || preparing || !currentId) return
    const url = new URL(window.location.href)
    url.searchParams.set('debug', currentId)
    window.history.replaceState(window.history.state, '', url)
  }, [debug, preparing, currentId])
  // 目前這題檢查的結果（還沒檢查是 undefined）
  const currentFeedback: boolean | undefined = quizState.feedback?.[currentKey]
  // 目前連續答對的題數（依 feedback 紀錄尾端連續為 true 的長度計算）
  const streak = (() => {
    const results = Object.values(quizState.feedback ?? {})
    let count = 0
    for (let i = results.length - 1; i >= 0 && results[i]; i--) {
      count++
    }
    return count
  })()
  // 檢查出結果時播放答對／答錯音效（每題只播一次）
  // 上一份測驗／練習的狀態會留在 QuizContext；未進入作答（/quiz 列表頁）或準備中絕不觸發
  useEffect(() => {
    if (
      !subject ||
      preparing ||
      currentFeedback === undefined ||
      soundedKey.current === currentKey
    )
      return
    soundedKey.current = currentKey
    // 聽力或朗讀還沒播完就作答時先停掉：iPhone 播系統語音期間會把其他聲音壓小，答對／答錯音效會聽不清楚
    cancelSpeech()
    playFeedbackSound(currentFeedback, streak)
    if (instant && currentFeedback) {
      setProgressPulseSeq((n) => n + 1)
      setProgressPulsing(true)
    }
  }, [subject, preparing, instant, currentKey, currentFeedback, streak])

  // 進入「再練一次」錯題過渡畫面時播放輕快過渡音（每輪只播一次；留 60ms 與 2D 圖章彈出對拍）
  useEffect(() => {
    if (
      !subject ||
      preparing ||
      !showRetryIntro ||
      retrySoundedRound.current === retryRoundKey
    )
      return
    retrySoundedRound.current = retryRoundKey
    if (prefersReducedMotion()) {
      playRetryIntroSound()
      return
    }
    const timer = setTimeout(() => {
      playRetryIntroSound()
    }, 60)
    return () => clearTimeout(timer)
  }, [subject, preparing, showRetryIntro, retryRoundKey])

  const feedbackOpen =
    instant &&
    !preparing &&
    !finished &&
    !showRetryIntro &&
    roundTransition === null &&
    currentFeedback !== undefined &&
    !!currentQuestion

  // 結果列（fixed bottom: 0）出現時動態量測實際高度，將題目區底部平順抬升至結果列上緣上方 8px，不遮擋任何選項
  useEffect(() => {
    if (!feedbackOpen) {
      setFeedbackLift(0)
      return
    }
    const updateLift = () => {
      const fbEl = feedbackRef.current
      const containerEl = containerRef.current
      if (!fbEl || !containerEl) return
      const fbHeight = fbEl.getBoundingClientRect().height
      const containerBottomGap = Math.max(
        0,
        window.innerHeight - containerEl.getBoundingClientRect().bottom,
      )
      const navHeight = navRef.current?.getBoundingClientRect().height ?? 0
      const lift = Math.max(
        0,
        Math.ceil(fbHeight - (containerBottomGap + navHeight) + 8),
      )
      setFeedbackLift(lift)
    }
    updateLift()
    const observer = new ResizeObserver(updateLift)
    if (feedbackRef.current) observer.observe(feedbackRef.current)
    if (containerRef.current) observer.observe(containerRef.current)
    window.addEventListener('resize', updateLift)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', updateLift)
    }
  }, [feedbackOpen, currentKey])

  // 題目超出畫面時可以捲動：上面還有內容就在題號列下方、下面還有內容就在底部按鈕上方顯示漸層；換題時回到最上面
  const sectionRef = useRef<HTMLDivElement>(null)
  const [moreAbove, setMoreAbove] = useState(false)
  const [moreBelow, setMoreBelow] = useState(false)
  useEffect(() => {
    const block = sectionRef.current?.querySelector(
      '.question-slot:not(.exiting) .question-block',
    )
    if (!block) {
      setMoreAbove(false)
      setMoreBelow(false)
      return
    }
    block.scrollTop = 0
    const check = () => {
      setMoreAbove(block.scrollTop > 1)
      setMoreBelow(
        block.scrollHeight - block.scrollTop - block.clientHeight > 1,
      )
    }
    // 圖片載入、畫面尺寸改變都會改變內容高度
    const observer = new ResizeObserver(check)
    observer.observe(block)
    block
      .querySelectorAll('.question-content > *, .question-images > img')
      .forEach((el) => observer.observe(el))
    block.addEventListener('scroll', check, { passive: true })
    return () => {
      observer.disconnect()
      block.removeEventListener('scroll', check)
    }
  }, [currentKey])
  // 進度：第一輪答對的、以及再練過的題目才算完成，答錯的要等再練一次後才填滿
  const progress = (() => {
    if (!instant) {
      return { done: answeredCount, total: quizState.currentQuestions.length }
    }
    // 打散各階段時是全部階段的題目，否則是目前階段
    const stageIds = mixed
      ? quizState.flowConfig.stages.map((stage) => stage.stageId)
      : [baseStageId(quizState.currentStage.stageId)]
    let done = 0
    let total = 0
    for (const stageId of stageIds) {
      for (const question of quizState.allStagesQuestions[stageId] ?? []) {
        total++
        if (
          quizState.feedback[answerKey(stageId, question.id)] === true ||
          answerKey(retryStageId(stageId), question.id) in quizState.feedback
        ) {
          done++
        }
      }
    }
    return { done, total }
  })()

  // 進度條分段：多階段（沒打散、沒有即時回饋）時每個階段一段，目前階段撐滿，
  // 其餘階段只有一小格（做完的填滿、還沒到的空著）；其餘情況維持一整條
  const progressSegments = (() => {
    const stages = quizState.flowConfig.stages
    const current = progress.done / Math.max(progress.total, 1)
    if (instant || mixed || (stages?.length ?? 0) < 2) {
      return [{ active: true, fill: current }]
    }
    return stages.map((_, i) => ({
      active: i === quizState.currentStageIndex,
      fill:
        i < quizState.currentStageIndex
          ? 1
          : i === quizState.currentStageIndex
            ? current
            : 0,
    }))
  })()

  // 結算：第一輪答對、再練答對的題數（再練一次只有第一輪答錯的題目）
  const summary = (() => {
    let first = 0
    let retry = 0
    let total = 0
    for (const [key, correct] of Object.entries(quizState.feedback ?? {})) {
      if (isRetryStage(key.split('::')[0])) {
        if (correct) retry++
      } else {
        total++
        if (correct) first++
      }
    }
    const rate = total ? (first + retry) / total : 0
    const message =
      rate >= 1
        ? '答錯的都練會了，下次挑戰一次全對'
        : rate >= 0.7
          ? '離全對只差一點，再複習一次就能拿下'
          : '每練一次都更熟一點，繼續加油'
    return { first, retry, total, rate, perfect: first === total, message }
  })()

  // 進入結算畫面時算一次本次掌握度變化並鎖定，避免之後交卷寫入紀錄時重算閃爍
  const enterFinished = (): void => {
    if (instant && !debug && subject) {
      const pending = buildHistoryRecord(quizState, new Date())
      setMasteryGain(
        pending ? computeMasteryGain(getAllHistory(), pending) : null,
      )
    } else {
      setMasteryGain(null)
    }
    setFinished(true)
  }

  // 結算畫面按「繼續」：由右向左推進掌握度提升頁（與換題相同的左右平行滑動）
  const handleShowMastery = (): void => {
    if (finishStep === 'mastery' || !masteryGain) return
    if (prefersReducedMotion()) {
      setFinishStep('mastery')
      return
    }
    setSummaryExiting(true)
    setFinishStep('mastery')
    const timer = setTimeout(() => {
      setSummaryExiting(false)
    }, 380)
    transitionTimersRef.current.push(timer)
  }

  // 掌握度提升頁登場後的分級演出（提案 A・能量匯聚）：
  // - small：由右向左到位停頓一拍後推出進度條與厚實和弦
  // - milestone（10%/20%…）與 complete（100%）：滑入後於全螢幕中央蓄力躍升、釋放衝擊波與水印，
  //   結束後所有過場特效消散、圖標平滑歸位，再浮現進度條明細與操作按鈕
  useEffect(() => {
    if (finishStep !== 'mastery' || !masteryGain || masterySoundedRef.current) {
      return
    }
    masterySoundedRef.current = true

    if (summaryRafRef.current !== null) {
      cancelAnimationFrame(summaryRafRef.current)
      summaryRafRef.current = null
    }

    if (prefersReducedMotion()) {
      setMasteryPhase('ready')
      setMasterySurging(true)
      setMasteryDisplayMastered(masteryGain.after.mastered)
      setMasteryDisplayPercent(masteryGain.afterPercent)
      setMasteryPop(false)
      setMasteryShimmer(false)
      setMasteryFooterVisible(true)
      playMasteryUpSound(masteryGain.tier)
      return
    }

    const animateNumbers = (durationMs: number) => {
      const fromMastered = masteryGain.before.mastered
      const toMastered = masteryGain.after.mastered
      const total = masteryGain.after.total
      const start = performance.now()
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / durationMs)
        const eased = 1 - Math.pow(1 - t, 3)
        const current = Math.round(
          fromMastered + (toMastered - fromMastered) * eased,
        )
        setMasteryDisplayMastered(current)
        setMasteryDisplayPercent(
          t >= 1
            ? masteryGain.afterPercent
            : masteryPercent({ mastered: current, total, modes: [] }),
        )
        if (t < 1) {
          summaryRafRef.current = requestAnimationFrame(tick)
        } else {
          summaryRafRef.current = null
        }
      }
      summaryRafRef.current = requestAnimationFrame(tick)
    }

    const schedule = (ms: number, fn: () => void) => {
      const id = setTimeout(fn, ms)
      transitionTimersRef.current.push(id)
    }

    setMasterySurging(false)
    setMasteryDisplayMastered(masteryGain.before.mastered)
    setMasteryDisplayPercent(masteryGain.beforePercent)
    setMasteryPop(false)
    setMasteryShimmer(false)
    setMasteryFooterVisible(false)

    if (masteryGain.tier === 'small') {
      // 小幅提升（11→12%）：輕量全螢幕單波微躍（比大節點節奏更輕快、無巨幅水印）→ 平滑歸位再推出進度條
      setMasteryPhase('buildup')
      const startDelay = 380
      schedule(startDelay, () => {
        playMasteryUpSound('small')
      })
      schedule(startDelay + 260, () => {
        setMasteryPhase('climax')
      })
      schedule(startDelay + 980, () => {
        setMasteryPhase('settle')
        setMasterySurging(true)
        animateNumbers(580)
      })
      schedule(startDelay + 1580, () => {
        setMasteryPhase('ready')
        setMasteryPop(true)
        setMasteryShimmer(true)
        setMasteryFooterVisible(true)
      })
      return
    }

    // milestone（20%/30%…）或 complete（100%）：先等右向左滑入落地，再啟動全螢幕蓄力與高潮演出
    setMasteryPhase('buildup')
    const startDelay = 380

    if (masteryGain.tier === 'milestone') {
      schedule(startDelay, () => {
        playMasteryUpSound('milestone')
      })
      schedule(startDelay + 600, () => {
        setMasteryPhase('climax')
      })
      schedule(startDelay + 1750, () => {
        // 特效收乾淨、圖標歸位至上方槽位並同步推進進度條
        setMasteryPhase('settle')
        setMasterySurging(true)
        animateNumbers(540)
      })
      schedule(startDelay + 2320, () => {
        setMasteryPhase('ready')
        setMasteryPop(true)
        setMasteryShimmer(true)
        setMasteryFooterVisible(true)
      })
    } else {
      // complete（100% 完全掌握）：更完整的蓄力與全螢幕終章綻放
      schedule(startDelay, () => {
        playMasteryUpSound('complete')
      })
      schedule(startDelay + 1040, () => {
        setMasteryPhase('climax')
      })
      schedule(startDelay + 2480, () => {
        setMasteryPhase('settle')
        setMasterySurging(true)
        animateNumbers(560)
      })
      schedule(startDelay + 3080, () => {
        setMasteryPhase('ready')
        setMasteryPop(true)
        setMasteryShimmer(true)
        setMasteryFooterVisible(true)
      })
    }
  }, [finishStep, masteryGain])

  // 結算畫面登場後的全螢幕翻面揭曉（提案 2）與分段雙色進度條推進
  useEffect(() => {
    if (!finished || finishedSoundedRef.current) return
    finishedSoundedRef.current = true

    const total = Math.max(summary.total, 1)
    if (prefersReducedMotion()) {
      setSummaryPhase('ready')
      setSummaryFirstPct((summary.first / total) * 100)
      setSummaryRetryPct((summary.retry / total) * 100)
      setSummaryDisplayCount(summary.first + summary.retry)
      setSummaryPopFirst(false)
      setSummaryPopRetry(false)
      setSummaryShimmer(false)
      setSummaryFooterVisible(true)
      if (summary.perfect) {
        playPerfectSound()
      } else {
        playCompleteSound(summary.rate >= 0.7)
      }
      return
    }

    const schedule = (ms: number, fn: () => void) => {
      const id = setTimeout(fn, ms)
      transitionTimersRef.current.push(id)
    }

    setSummaryPhase('buildup')
    setSummaryFirstPct(0)
    setSummaryRetryPct(0)
    setSummaryDisplayCount(0)
    setSummaryPopFirst(false)
    setSummaryPopRetry(false)
    setSummaryShimmer(false)
    setSummaryFooterVisible(false)

    if (summary.perfect) {
      playPerfectSound()
      schedule(1380, () => {
        setSummaryPhase('climax')
      })
      schedule(2350, () => {
        setSummaryPhase('settle')
      })
      schedule(2880, () => {
        setSummaryPhase('ready')
        setSummaryFooterVisible(true)
      })
      return
    }

    const animateCounter = (from: number, to: number, durationMs: number) => {
      if (from === to || durationMs <= 0) {
        setSummaryDisplayCount(to)
        return
      }
      const start = performance.now()
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / durationMs)
        const eased = 1 - Math.pow(1 - t, 3)
        setSummaryDisplayCount(Math.round(from + (to - from) * eased))
        if (t < 1) {
          summaryRafRef.current = requestAnimationFrame(tick)
        } else {
          summaryRafRef.current = null
        }
      }
      summaryRafRef.current = requestAnimationFrame(tick)
    }

    // 提案 2：380ms 翻面定格＋完成音 → 1160ms 光帶收斂、獎章歸位 → 依序推進藍／橘進度條
    schedule(380, () => {
      setSummaryPhase('climax')
      playCompleteSound(summary.rate >= 0.7)
    })
    schedule(1160, () => {
      setSummaryPhase('settle')
    })

    let cursor = 1500
    if (summary.first > 0) {
      schedule(cursor, () => {
        setSummaryFirstPct((summary.first / total) * 100)
        setSummaryPopFirst(true)
        animateCounter(0, summary.first, 360)
        playSummaryStepSound('first')
      })
      cursor += 440
    }

    if (summary.retry > 0) {
      schedule(cursor, () => {
        setSummaryRetryPct((summary.retry / total) * 100)
        setSummaryPopRetry(true)
        animateCounter(summary.first, summary.first + summary.retry, 340)
        playSummaryStepSound('retry')
      })
      cursor += 420
    }

    schedule(cursor, () => {
      if (summary.first + summary.retry === summary.total && summary.total > 0) {
        setSummaryShimmer(true)
      }
      setSummaryPhase('ready')
      setSummaryFooterVisible(true)
    })
  }, [
    finished,
    summary.first,
    summary.perfect,
    summary.rate,
    summary.retry,
    summary.total,
  ])

  // 按「繼續」：
  // - 本輪還有下一題：舊題往左滑出、新題從右滑入，同時底部結果列往下收起
  // - 本輪最後一題（即將進「再練一次」或「結算概況」）：先走 380ms 退場前搖留白再登場
  const handleContinue = (): void => {
    if (roundTransition !== null) return
    // 先停掉本題殘留的重聽語音，再開始滑入下一題（離場快照採 passive 模式，卸載時不會誤殺新題語音）
    cancelSpeech()

    const reduced = prefersReducedMotion()
    const isLastInRound =
      quizState.currentQuestionIndex >= quizState.currentQuestions.length - 1
    const snapshotFeedback = (): ExitingFeedbackSnapshot | null => {
      if (currentFeedback === undefined || !currentQuestion) return null
      return {
        id: slideSeq + 1,
        correct: currentFeedback,
        title: currentFeedback ? correctFeedbackTitle(streak) : '答錯了',
        question: currentQuestion,
        answer: quizState.answers[currentKey]?.answer,
        optionOrder: quizState.optionOrders?.[currentKey],
      }
    }

    if (isLastInRound) {
      const willRetry =
        !isRetryStage(quizState.currentStage.stageId) &&
        (quizState.sequenceStages
          ? quizState.currentQuestions.some(
              (q, i) =>
                quizState.feedback[
                  answerKey(quizState.sequenceStages![i].stageId, q.id)
                ] === false,
            )
          : (
              quizState.allStagesQuestions[quizState.currentStage.stageId] ?? []
            ).some(
              (q) =>
                quizState.feedback[
                  answerKey(quizState.currentStage.stageId, q.id)
                ] === false,
            ))
      const willFinish =
        !willRetry && (!!quizState.sequenceStages || !hasNextStage())

      if (willRetry || willFinish) {
        if (reduced) {
          if (continueFeedback() === 'finish') enterFinished()
          return
        }
        const fbSnap = snapshotFeedback()
        if (fbSnap) setExitingFeedback(fbSnap)
        setRoundTransition(willRetry ? 'to-retry' : 'to-summary')
        const timer = setTimeout(() => {
          setRoundTransition(null)
          setExitingFeedback(null)
          if (continueFeedback() === 'finish') {
            enterFinished()
          }
        }, 380)
        transitionTimersRef.current.push(timer)
        return
      }
    }

    if (!reduced) {
      const nextSeq = slideSeq + 1
      const prevNode = renderQuestionByMode(true)
      const activeBlock = sectionRef.current?.querySelector(
        '.question-slot:not(.exiting) .question-block',
      )
      if (prevNode) {
        setExitingQuestion({
          id: nextSeq,
          node: prevNode,
          scrollTop: activeBlock?.scrollTop ?? 0,
          outcomeClass:
            currentFeedback === true
              ? 'outcome-correct'
              : currentFeedback === false
                ? 'outcome-wrong'
                : '',
        })
      }
      const fbSnap = snapshotFeedback()
      if (fbSnap) setExitingFeedback(fbSnap)
      setSlideSeq(nextSeq)
      const timer = setTimeout(() => {
        setExitingQuestion((curr) => (curr?.id === nextSeq ? null : curr))
        setExitingFeedback((curr) => (curr?.id === nextSeq ? null : curr))
      }, 380)
      transitionTimersRef.current.push(timer)
    }

    if (continueFeedback() === 'finish') {
      enterFinished()
    }
  }

  // 從「再練一次」過渡頁按「繼續」：柔和微縮淡出 180ms 後滑入重練第一題
  const handleStartRetry = (): void => {
    if (retryIntroExiting) return
    if (prefersReducedMotion()) {
      setRetryIntroDone(retryRoundKey)
      return
    }
    setRetryIntroExiting(true)
    const timer = setTimeout(() => {
      setRetryIntroExiting(false)
      setSlideSeq((n) => n + 1)
      setRetryIntroDone(retryRoundKey)
    }, 180)
    transitionTimersRef.current.push(timer)
  }

  // 結算畫面淡出後才交卷；「退出」交卷後回練習頁，不進結果詳情
  const isPractice = quizState.flowConfig.flowMode === 'practice'
  // 隨手練的聽力題可以按「現在不做聽力題」，這次練習剩下的聽力題換成不用聽的題目；
  // 已經檢查過任何一題聽力題，代表這次可以聽，就不再顯示
  const requiresAudio = (stageId: string) =>
    quizState.flowConfig.stages.some(
      (stage) =>
        stage.stageId === baseStageId(stageId) &&
        QUIZ_MODES[stage.mode].requiresAudio,
    )
  const canSkipListening =
    isPractice &&
    mixed &&
    QUIZ_MODES[quizState.currentStage.mode]?.requiresAudio === true &&
    !Object.keys(quizState.feedback).some((key) =>
      requiresAudio(key.split('::')[0]),
    )
  const handleSkipListening = (): void => {
    cancelSpeech()
    if (skipListening() !== 'finish') return
    enterFinished()
  }
  // 隨手練的結算畫面用藍色（Quiz.scss）
  const practiceClass = isPractice ? ' practice' : ''
  const handleLeave = (exitTo?: string): void => {
    setLeaving(true)
    setTimeout(() => handleFinish(false, exitTo), 250)
  }

  // 進入下一階段
  const handleNextStage = (): void => {
    const nextStage =
      quizState.flowConfig.stages[quizState.currentStageIndex + 1]
    const autoSpeech = isAutoSpeechMode(nextStage?.mode)
    if (autoSpeech) {
      primeSpeech()
    }
    const hasNext = finishStage()
    if (hasNext && !autoSpeech) {
      playStageNextSound()
    } else if (!hasNext) {
      console.log('所有階段完成')
    }
  }

  /**
   * [function] handleStageTimeUp
   * 階段時間到的處理：
   * - enforceStageTimer 為 true：強制進入下一階段；若為最後階段則結算整份測驗
   * - enforceStageTimer 為 false：維持舊行為（總計時器，時間到直接結算）
   */
  const handleStageTimeUp = (): void => {
    const enforce = quizState.flowConfig.enforceStageTimer === true
    if (!enforce) {
      handleFinish(true)
      return
    }

    if (hasNextStage()) {
      const nextStage =
        quizState.flowConfig.stages[quizState.currentStageIndex + 1]
      // 按下確定才進入下一階段，下一階段的計時從那時開始
      void showAlert('準備好就開始下一階段，計時會在按下後開始。', {
        title: '本階段時間到',
        confirmText: '開始下一階段',
        onConfirm: () => {
          if (isAutoSpeechMode(nextStage?.mode)) primeSpeech()
          else playStageNextSound()
        },
      }).then(finishStage)
    } else {
      // 最後一階段時間到 → 強制結算整份
      handleFinish(true)
    }
  }

  /**
   * [function] handleFinish
   * 完成測驗
   * @param {boolean} force - 是否強制完成測驗
   * @param {string} exitTo - 交卷後改導到這個頁面（預設是該筆測驗紀錄）
   * @returns {void}
   */
  const handleFinish = (force: boolean = false, exitTo?: string): void => {
    // 確保 allStagesQuestions 已初始化
    if (
      !quizState.allStagesQuestions ||
      Object.keys(quizState.allStagesQuestions).length === 0
    ) {
      return
    }

    // 檢查所有階段的所有題目是否都已回答（每階段獨立檢查）
    const allAnswered = Object.entries(quizState.allStagesQuestions).every(
      ([stageId, questions]) =>
        questions.every(
          (question) =>
            quizState.answers[answerKey(stageId, question.id)] !== undefined,
        ),
    )

    const playExamFinishSound = (recordId: string | null): void => {
      if (instant || exitTo || !recordId) return
      const record = getHistoryById(recordId)
      if (!record) return
      const passed =
        record.results.overallPassed ??
        Number(record.results.overallCorrectRate) >= 70
      playCompleteSound(passed)
    }

    const navigateAfterFinish = (recordId: string | null): void => {
      // 直連 /quiz/:subjectId 交卷產生第一筆紀錄時，自動將該科加入清單避免孤兒紀錄
      if (recordId && subject && getEnrollment().enrolled.length === 0) {
        enrollSubject(subject.id, { activate: true })
      }
      if (exitTo) {
        slideTo(returnTo ?? exitTo, 'jump')
      } else if (returnTo) {
        slideTo(returnTo, 'jump')
      } else if (recordId) {
        slideTo(
          `${historyPath(quizState.flowConfig.flowMode)}/${recordId}`,
          'jump',
        )
      } else {
        slideTo(historyPath(quizState.flowConfig.flowMode), 'jump')
      }
    }

    if (!allAnswered) {
      if (force) {
        // 時間到，強制完成
        const recordId = finishQuiz()
        playExamFinishSound(recordId)
        navigateAfterFinish(recordId)
      } else {
        // 時間未到，但未回答所有問題
        setPreviewAllQuestions(true)
        void showAlert('請回答所有問題')
        return
      }
    } else {
      // 所有問題都已回答，可以完成測驗
      const recordId = finishQuiz()
      playExamFinishSound(recordId)
      navigateAfterFinish(recordId)
    }
  }

  // 只在題目列表或作答方式改變時重新生成選項；打散各階段時換題不重新生成
  const optionsKey = quizState.sequenceStages ?? quizState.currentStage.mode
  //* PVQC 題目生成並暫存
  const pvqcOptionsCache = useMemo(() => {
    const cache: Record<string, string[]> = {}
    const { currentQuestions, sequenceStages } = quizState

    // 只為 PVQC 選擇題生成選項緩存；打散各階段時一次產生全部題目的選項，來回換題才不會改變
    if (
      (sequenceStages ?? [quizState.currentStage]).some((stage) =>
        stage.mode?.startsWith('pvqc_'),
      )
    ) {
      // 干擾選項從整個科目的單字庫抽：錯題複習的階段可能只有一兩題
      const allVocabQuestions = (subject?.questions ?? currentQuestions).filter(
        (q) => q.type === 'vocabulary',
      ) as VocabularyQuestion[]

      // 遍歷當前階段的單字題目
      currentQuestions.forEach((question, i) => {
        if (question.type === 'vocabulary') {
          const vocabQuestion = question as VocabularyQuestion
          const currentStage = sequenceStages?.[i] ?? quizState.currentStage
          const key = answerKey(currentStage.stageId, question.id)

          if (
            currentStage.mode === 'pvqc_pronunciation' ||
            currentStage.mode === 'pvqc_read_listen'
          ) {
            // 生成發音選項
            const { options } = generatePVQCPronunciationOptions(
              vocabQuestion,
              allVocabQuestions,
            )
            // 緩存發音選項
            cache[key] = options
          } else if (
            [
              'pvqc_read',
              'pvqc_listen_chinese',
              'pvqc_listen_english',
            ].includes(currentStage.mode)
          ) {
            // 生成文字選項
            const { options } = generatePVQCOptions(
              vocabQuestion,
              allVocabQuestions,
              currentStage.mode as
                | 'pvqc_read'
                | 'pvqc_listen_chinese'
                | 'pvqc_listen_english',
            )
            // 緩存文字選項
            cache[key] = options
          }
        }
      })
    }

    return cache
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quizState.currentQuestions, optionsKey])

  //* 測驗名稱（PVQC 各測驗），一般科目沒有
  const quizTypeLabel = (): string | null => {
    // 自訂單字題庫不是 PVQC 的測驗，指示已經寫明怎麼作答
    if (subject && usesWordPractice(subject)) return null
    switch (quizState.currentStage.mode) {
      case 'pvqc_write':
        return '測驗一：寫'
      case 'pvqc_read':
        return '測驗二：讀'
      case 'pvqc_listen_chinese':
        return '測驗三：聽'
      case 'pvqc_listen_english':
        return '測驗四：聽'
      case 'pvqc_pronunciation':
        return '測驗五：聽'
      case 'pvqc_read_listen':
        return '測驗六：讀聽'
      default:
        return null
    }
  }

  //* 關閉預覽所有問題
  const closePreviewAllQuestions = (): void => {
    setPreviewAllQuestions(false)
  }

  //* 根據模式渲染題目（passive 為 true 時供換題離場快照使用，不觸發自動朗讀／焦點／卸載停音）
  const renderQuestionByMode = (
    passive = false,
  ): React.ReactElement | null => {
    const { currentStage, currentQuestions, currentQuestionIndex, answers } =
      quizState
    const question = currentQuestions[currentQuestionIndex]

    if (!question) return null

    // 取得當前題目已儲存的答案與選項排列（compound key，避免跨階段污染）
    const questionKey = answerKey(currentStage.stageId, question.id)
    const currentAnswer = answers[questionKey]?.answer
    const currentOptionOrder = quizState.optionOrders?.[questionKey]
    // 即時回饋：已檢查，鎖定作答並標出對錯
    const reveal = instant && currentFeedback !== undefined

    // 如果是單字題，根據模式選擇對應的元件
    if (question.type === 'vocabulary') {
      const vocabQuestion = question as VocabularyQuestion

      switch (currentStage.mode) {
        case 'pvqc_write':
          return (
            <PVQCWriteQuestion
              key={answerKey(currentStage.stageId, question.id)}
              question={vocabQuestion}
              currentAnswer={currentAnswer as string}
              reveal={reveal}
              passive={passive}
              onSubmit={submitAnswer}
              onNext={instant ? checkAnswer : handleNext}
            />
          )

        case 'pvqc_read':
          return (
            <PVQCReadQuestion
              key={answerKey(currentStage.stageId, question.id)}
              question={vocabQuestion}
              options={pvqcOptionsCache[questionKey] || []}
              currentAnswer={currentAnswer as string}
              reveal={reveal}
              onSubmit={submitAnswer}
            />
          )

        case 'pvqc_listen_chinese':
        case 'pvqc_listen_english':
          return (
            <PVQCListenQuestion
              key={answerKey(currentStage.stageId, question.id)}
              question={vocabQuestion}
              options={pvqcOptionsCache[questionKey] || []}
              mode={currentStage.mode as any}
              currentAnswer={currentAnswer as string}
              reveal={reveal}
              passive={passive}
              onSubmit={(id, answer) => submitAnswer(id, answer)}
            />
          )

        case 'pvqc_pronunciation':
          return (
            <PVQCPronunciationQuestion
              key={answerKey(currentStage.stageId, question.id)}
              question={vocabQuestion}
              pronunciationOptions={pvqcOptionsCache[questionKey] || []}
              currentAnswer={currentAnswer as string}
              reveal={reveal}
              passive={passive}
              onSubmit={submitAnswer}
            />
          )

        case 'pvqc_read_listen':
          return (
            <PVQCReadListenQuestion
              key={answerKey(currentStage.stageId, question.id)}
              question={vocabQuestion}
              pronunciationOptions={pvqcOptionsCache[questionKey] || []}
              currentAnswer={currentAnswer as string}
              reveal={reveal}
              passive={passive}
              onSubmit={submitAnswer}
            />
          )

        default:
          return (
            <StandardQuestion
              key={answerKey(currentStage.stageId, question.id)}
              question={question}
              currentAnswer={currentAnswer}
              passive={passive}
              onSubmit={(id, answer) => submitAnswer(id, answer)}
            />
          )
      }
    }

    // 其他題型使用標準元件；同一階段有多種題型時，標出這題的題型
    const isMixed = new Set(currentQuestions.map((q) => q.type)).size > 1
    return (
      <StandardQuestion
        key={questionKey}
        subjectId={subject?.id}
        question={question}
        currentAnswer={currentAnswer}
        optionOrder={currentOptionOrder}
        typeLabel={isMixed ? QUESTION_TYPE_LABELS[question.type] : undefined}
        reveal={reveal}
        passive={passive}
        onSubmit={(id, answer) => submitAnswer(id, answer)}
      />
    )
  }
  if (subjectId && !subject) return <SubjectNotFound subjectId={subjectId} />

  return (
    <div
      className={`page${subjectId ? ' quiz-page' : ''}${
        subject && usesWordPractice(subject) ? ' word-quiz' : ''
      }`}
    >
      <div
        ref={containerRef}
        className={`page-container${subjectId ? ' quiz-container' : ''}${
          subjectId && instant && !preparing ? ' instant-feedback' : ''
        }`}
        style={
          feedbackLift > 0
            ? ({ '--feedback-lift': `${feedbackLift}px` } as React.CSSProperties)
            : undefined
        }
      >
        {subjectId ? (
          subject && preparing ? (
            //* 正在準備：顯示科目、題數與時間（需要語音包時在中段嵌入下載進度）
            <div
              className={`quiz-preparing${
                flowConfig?.flowMode === 'review' ? ' review' : ''
              }${prepareStage ? ' downloading' : ''}${
                prepareFadingOut ? ' fading-out' : ''
              }`}
              role="status"
              // 非下載模式在最後 0.2 秒淡出（見 Quiz.scss）
              style={
                prepareStage
                  ? undefined
                  : ({
                      '--prepare-out': `${prepareMs - 200}ms`,
                    } as React.CSSProperties)
              }
            >
              <div className="quiz-preparing-emblem">
                <PreparingEmblem
                  variant={
                    flowConfig?.flowMode === 'review' ? 'review' : 'practice'
                  }
                  size={92}
                />
              </div>
              <p className="quiz-preparing-name">{subject.name}</p>
              <p className="quiz-preparing-meta">
                {(() => {
                  const count = (flowConfig?.stages ?? []).reduce(
                    (sum, stage) => sum + stage.questionCount,
                    0,
                  )
                  const minutes = flowConfig?.totalTimeLimit ?? 0
                  if (flowConfig?.flowMode === 'review') {
                    return `錯題複習・${count} 題`
                  }
                  if (flowConfig?.flowMode === 'practice') {
                    return `隨手練・${count} 題`
                  }
                  return minutes > 0
                    ? `${count} 題・${minutes} 分鐘`
                    : `${count} 題`
                })()}
              </p>
              <div className="quiz-preparing-bar">
                <div
                  ref={prepareBarRef}
                  style={
                    prepareStage
                      ? { width: `${prepareStage.barPercent}%` }
                      : undefined
                  }
                />
              </div>
              <p className="quiz-preparing-hint">
                {prepareStage ? prepareStage.hint : '正在準備題目'}
              </p>
            </div>
          ) : subject && finished ? (
            //* 練習／複習結算流程：結果頁（完美作答或分段結算）→ 若掌握度增加，按「繼續」由右向左推進掌握度進度頁
            <>
              {/* 練習／複習完成與完美作答全螢幕過場特效層（提案 2：橫向焦點光帶＋完美作答水印與彩帶；settle 時完全消失） */}
              {finishStep === 'summary' && (
                <div
                  className={`quiz-summary-fx phase-${summaryPhase}${practiceClass}${
                    summary.perfect ? ' perfect' : ''
                  }${
                    summaryPhase === 'settle' ||
                    summaryPhase === 'ready' ||
                    leaving
                      ? ' vanished'
                      : ''
                  }`}
                  aria-hidden="true"
                >
                  <div className="quiz-summary-fx-ribbon" />
                  {summary.perfect && (
                    <div className="quiz-summary-fx-watermark">PERFECT</div>
                  )}
                  {summary.perfect && summaryPhase === 'climax' && (
                    <div className="quiz-perfect-confetti">
                      {confetti.map((style, i) => (
                        <span
                          key={i}
                          style={{
                            ...style,
                            animationDelay: `${(i % 7) * 0.06}s`,
                          }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 全螢幕過場特效層（提案 A：小幅為輕量單波、里程碑為雙波＋水印、100% 為三波＋翠綠轉場＋彩帶；settle 時完全消失） */}
              {finishStep === 'mastery' && masteryGain && (
                <div
                  className={`quiz-mastery-fx tier-${masteryGain.tier} phase-${masteryPhase}${
                    masteryGain.reachedComplete && masteryPhase !== 'buildup'
                      ? ' complete'
                      : ''
                  }${
                    masteryPhase === 'settle' ||
                    masteryPhase === 'ready' ||
                    leaving
                      ? ' vanished'
                      : ''
                  }`}
                  aria-hidden="true"
                >
                  <div className="quiz-mastery-fx-glow" />
                  <div className="quiz-mastery-fx-wave w1" />
                  {masteryGain.tier !== 'small' && (
                    <div className="quiz-mastery-fx-wave w2" />
                  )}
                  {masteryGain.reachedComplete && (
                    <div className="quiz-mastery-fx-wave w3" />
                  )}
                  {masteryGain.milestonePercent !== undefined && (
                    <div className="quiz-mastery-fx-watermark">
                      {masteryGain.milestonePercent}%
                    </div>
                  )}
                  {masteryGain.reachedComplete &&
                    masteryPhase === 'climax' && (
                      <div className="quiz-perfect-confetti">
                        {confetti.map((style, i) => (
                          <span
                            key={i}
                            style={{
                              ...style,
                              animationDelay: `${(i % 7) * 0.06}s`,
                            }}
                          />
                        ))}
                      </div>
                    )}
                </div>
              )}

              <div className="quiz-finish-stage">
                {(finishStep === 'summary' || summaryExiting) && (() => {
                  const summaryHeroCentered =
                    summaryPhase === 'buildup' || summaryPhase === 'climax'
                  const summaryBodyVisible =
                    summaryPhase === 'settle' || summaryPhase === 'ready'

                  return (
                    <div
                      key="summary"
                      className={`quiz-finish-slot${
                        summaryExiting ? ' exiting' : ''
                      }`}
                      aria-hidden={summaryExiting || undefined}
                    >
                      {summary.perfect ? (
                        <div
                          className={`quiz-retry-intro quiz-summary quiz-perfect phase-${summaryPhase}${practiceClass}${
                            leaving ? ' leaving' : ''
                          }`}
                          role="status"
                        >
                          <div
                            className={`quiz-retry-intro-emblem quiz-summary-hero${
                              summaryHeroCentered ? ' centered' : ' docked'
                            }`}
                          >
                            <div className="quiz-summary-hero-inner">
                              <PerfectEmblem
                                variant={isPractice ? 'practice' : 'review'}
                                size={116}
                              />
                            </div>
                          </div>
                          <div
                            className={`quiz-summary-body${
                              summaryBodyVisible ? ' visible' : ''
                            }`}
                          >
                            <p className="quiz-retry-intro-title">完美作答</p>
                            <p className="quiz-retry-intro-text">
                              {summary.total} 題全部一次答對
                            </p>
                          </div>
                          <div
                            className={`quiz-summary-actions${
                              summaryFooterVisible ? ' visible' : ''
                            }`}
                          >
                            {masteryGain ? (
                              <button
                                className="quiz-retry-intro-btn"
                                onClick={handleShowMastery}
                                disabled={summaryExiting}
                              >
                                繼續
                              </button>
                            ) : (
                              <>
                                <button
                                  className="quiz-retry-intro-btn"
                                  onClick={() => handleLeave()}
                                >
                                  查看結果
                                </button>
                                <button
                                  className="quiz-retry-intro-btn quiz-retry-intro-exit"
                                  onClick={() => handleLeave('/practice')}
                                >
                                  退出
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div
                          className={`quiz-retry-intro quiz-summary phase-${summaryPhase}${practiceClass}${
                            leaving ? ' leaving' : ''
                          }`}
                          role="status"
                        >
                          <div
                            className={`quiz-retry-intro-emblem quiz-summary-hero${
                              summaryHeroCentered ? ' centered' : ' docked'
                            }`}
                          >
                            <div className="quiz-summary-hero-inner">
                              <CompleteEmblem
                                variant={isPractice ? 'practice' : 'review'}
                                full={
                                  summary.first + summary.retry ===
                                  summary.total
                                }
                                size={104}
                              />
                            </div>
                          </div>
                          <div
                            className={`quiz-summary-body${
                              summaryBodyVisible ? ' visible' : ''
                            }`}
                          >
                            <p className="quiz-retry-intro-title">
                              {isPractice ? '練習完成' : '複習完成'}
                            </p>
                            <p className="quiz-summary-count">
                              {summaryDisplayCount}
                              <span> / {summary.total} 題</span>
                            </p>
                            <div className="quiz-summary-bar" aria-hidden>
                              <div
                                className="first"
                                style={{ width: `${summaryFirstPct}%` }}
                              />
                              <div
                                className="retry"
                                style={{ width: `${summaryRetryPct}%` }}
                              />
                              {summaryShimmer && (
                                <span className="complete-shimmer" />
                              )}
                            </div>
                            <p className="quiz-retry-intro-text">
                              第一次答對{' '}
                              <b
                                className={`first${
                                  summaryPopFirst ? ' highlight-pop' : ''
                                }`}
                              >
                                {summary.first}
                              </b>{' '}
                              題，再練答對{' '}
                              <b
                                className={`retry${
                                  summaryPopRetry ? ' highlight-pop' : ''
                                }`}
                              >
                                {summary.retry}
                              </b>{' '}
                              題
                            </p>
                            <p
                              className={`quiz-summary-message${
                                summaryFooterVisible ? ' visible' : ''
                              }`}
                            >
                              {summary.message}
                            </p>
                          </div>
                          <div
                            className={`quiz-summary-actions${
                              summaryFooterVisible ? ' visible' : ''
                            }`}
                          >
                            {masteryGain ? (
                              <button
                                className="quiz-retry-intro-btn"
                                onClick={handleShowMastery}
                                disabled={summaryExiting}
                              >
                                繼續
                              </button>
                            ) : (
                              <>
                                <button
                                  className="quiz-retry-intro-btn"
                                  onClick={() => handleLeave()}
                                >
                                  查看結果
                                </button>
                                <button
                                  className="quiz-retry-intro-btn quiz-retry-intro-exit"
                                  onClick={() => handleLeave('/practice')}
                                >
                                  退出
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })()}

                {finishStep === 'mastery' && masteryGain && (() => {
                  const heroCentered =
                    masteryPhase === 'buildup' || masteryPhase === 'climax'
                  const bodyVisible =
                    masteryPhase === 'settle' || masteryPhase === 'ready'
                  const emblemComplete =
                    masteryGain.reachedComplete && masteryPhase !== 'buildup'

                  return (
                    <div key="mastery" className="quiz-finish-slot entering">
                      <div
                        className={`quiz-retry-intro quiz-summary quiz-mastery tier-${masteryGain.tier} phase-${masteryPhase}${practiceClass}${
                          emblemComplete ? ' complete' : ''
                        }${leaving ? ' leaving' : ''}`}
                        role="status"
                      >
                        <div
                          className={`quiz-retry-intro-emblem quiz-mastery-hero${
                            heroCentered ? ' centered' : ' docked'
                          }`}
                        >
                          <div className="quiz-mastery-hero-inner">
                            <MasteryEmblem
                              beforeRatio={masteryGain.beforeRatio}
                              afterRatio={masteryGain.afterRatio}
                              surging={
                                masterySurging || masteryPhase === 'climax'
                              }
                              complete={emblemComplete}
                              size={104}
                            />
                          </div>
                        </div>

                        <div
                          className={`quiz-mastery-body${
                            bodyVisible ? ' visible' : ''
                          }`}
                        >
                          <p className="quiz-mastery-subject">{subject.name}</p>
                          <p className="quiz-retry-intro-title">
                            {masteryGain.reachedComplete
                              ? '完全掌握！'
                              : masteryGain.tier === 'milestone'
                                ? '里程碑達成'
                                : '掌握度提升'}
                          </p>
                          <div className="quiz-mastery-headline">
                            <span
                              className={`quiz-mastery-percent${
                                masteryDisplayPercent === 100 ? ' complete' : ''
                              }`}
                            >
                              {masteryDisplayPercent}%
                            </span>
                            <span
                              className={`quiz-mastery-delta${
                                masteryPop ? ' pop' : ''
                              }`}
                            >
                              +{masteryGain.gained}{' '}
                              {masteryGain.isVocabulary ? '項' : '題'}
                            </span>
                          </div>
                          <div
                            className="quiz-mastery-bar"
                            role="progressbar"
                            aria-label="掌握度進度"
                            aria-valuemin={0}
                            aria-valuemax={masteryGain.after.total}
                            aria-valuenow={masteryDisplayMastered}
                          >
                            <div
                              className="base"
                              style={{
                                width: `${masteryGain.beforeRatio * 100}%`,
                              }}
                            />
                            <div
                              className={`gain${
                                masterySurging ? ' surging' : ''
                              }${
                                masteryGain.beforeRatio > 0 ? ' has-base' : ''
                              }`}
                              style={{
                                width: masterySurging
                                  ? `${
                                      (masteryGain.afterRatio -
                                        masteryGain.beforeRatio) *
                                      100
                                    }%`
                                  : '0%',
                              }}
                            />
                            {masteryShimmer && (
                              <span className="complete-shimmer" />
                            )}
                          </div>
                          <p className="quiz-retry-intro-text">
                            已掌握{' '}
                            <b
                              className={`mastery-count${
                                masteryPop ? ' highlight-pop' : ''
                              }`}
                            >
                              {masteryDisplayMastered}
                            </b>{' '}
                            / {masteryGain.after.total}{' '}
                            {masteryGain.isVocabulary ? '項' : '題'}
                          </p>
                          <p
                            className={`quiz-summary-message${
                              masteryFooterVisible ? ' visible' : ''
                            }`}
                          >
                            {masteryGain.reachedComplete
                              ? '這個題庫的每一題都已經牢牢記住了'
                              : masteryGain.afterPercent >= 80
                                ? '已經掌握大部分內容，離全部拿下不遠了'
                                : masteryGain.afterPercent >= 50
                                  ? '進度過半，持續累積很快就能全部掌握'
                                  : '每天累積一點，記住的題目越來越多'}
                          </p>
                        </div>

                        <div
                          className={`quiz-summary-actions${
                            masteryFooterVisible ? ' visible' : ''
                          }`}
                        >
                          <button
                            className="quiz-retry-intro-btn"
                            onClick={() => handleLeave()}
                          >
                            查看結果
                          </button>
                          <button
                            className="quiz-retry-intro-btn quiz-retry-intro-exit"
                            onClick={() => handleLeave('/practice')}
                          >
                            退出
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                })()}
              </div>
            </>
          ) : subject && showRetryIntro ? (
            //* 再練一次的過渡畫面
            <div
              className={`quiz-retry-intro${
                retryIntroExiting ? ' exiting' : ''
              }`}
              role="status"
            >
              <div className="quiz-retry-intro-emblem">
                <RetryEmblem size={102} />
              </div>
              <p className="quiz-retry-intro-title">再練一次</p>
              <p className="quiz-retry-intro-text">
                剛剛答錯的 {quizState.currentQuestions.length}{' '}
                題，再練一次加深印象
              </p>
              <div className="quiz-retry-intro-actions">
                <button
                  className="quiz-retry-intro-btn"
                  onClick={handleStartRetry}
                  autoFocus
                >
                  繼續
                </button>
              </div>
            </div>
          ) : subject ? (
            //* 如果有 subjectId，顯示測驗頁面
            <>
              <div className="question-section" ref={sectionRef}>
                <div
                  className={`question-header${moreAbove ? ' more-above' : ''}${
                    roundTransition ? ' exiting' : ''
                  }`}
                >
                  {/* 進度條（當前階段完成的比例），計時器在右側；再練一次時改橘色 */}
                  <div className="quiz-progress-row">
                    <p className="quiz-count">
                      {quizState.currentQuestionIndex + 1}
                      <span> / {quizState.currentQuestions.length}</span>
                    </p>
                    <div
                      className={`quiz-progress${retrying ? ' retry' : ''}${
                        progressPulsing ? ' pulsing' : ''
                      }`}
                      onAnimationEnd={() => setProgressPulsing(false)}
                      role="progressbar"
                      aria-label="作答進度"
                      aria-valuemin={0}
                      aria-valuemax={progress.total}
                      aria-valuenow={progress.done}
                    >
                      {progressSegments.map((segment, i) => (
                        <div
                          key={i}
                          className={segment.active ? 'active' : undefined}
                        >
                          <div style={{ width: `${segment.fill * 100}%` }}>
                            {instant &&
                              segment.active &&
                              progressPulseSeq > 0 && (
                                <span
                                  key={progressPulseSeq}
                                  className={`quiz-progress-shimmer${
                                    streak >= 5 ? ' hot' : ''
                                  }`}
                                  aria-hidden="true"
                                />
                              )}
                          </div>
                        </div>
                      ))}
                    </div>
                    {instant && streak >= 2 && (
                      <div
                        key={`streak-${streak >= 10 ? 'blazing' : streak >= 5 ? 'hot' : 'warm'}`}
                        className={`quiz-streak${
                          streak >= 10
                            ? ' blazing'
                            : streak >= 5
                              ? ' hot'
                              : ''
                        }`}
                        aria-label={`連續答對 ${streak} 題`}
                      >
                        <StreakFlame
                          streak={streak}
                          surgeKey={progressPulseSeq}
                          size={18}
                        />
                        <span>{streak}</span>
                      </div>
                    )}
                    {(() => {
                      const enforce =
                        quizState.flowConfig.enforceStageTimer === true
                      const stage = quizState.currentStage
                      // 啟用分階段強制計時 → 用當前階段 timeLimit
                      // 未啟用 → 沿用舊行為（總時長一次倒數）
                      const duration = enforce
                        ? stage.timeLimit
                        : quizState.flowConfig.totalTimeLimit
                      const timerKey = enforce
                        ? `stage-${stage.stageId}`
                        : `total-${quizState.flowConfig.totalTimeLimit}`
                      return (
                        duration > 0 && (
                          <Timer
                            key={timerKey}
                            duration={duration}
                            onTimeUp={
                              enforce
                                ? handleStageTimeUp
                                : () => handleFinish(true)
                            }
                          />
                        )
                      )
                    })()}
                  </div>
                  {(() => {
                    // 測驗名稱與階段合併成一行，貼在指示（h3）上方
                    const stages = quizState.flowConfig.stages
                    const typeLabel = quizTypeLabel()
                    // 階段名稱（如「測驗二：讀（看英選中）」）已包含測驗名稱，有測驗名稱時不重複顯示
                    const stageLabel = typeLabel
                      ? ''
                      : quizState.currentStage?.label
                    const stageInfo =
                      !mixed && (stages?.length ?? 0) > 1
                        ? `階段 ${quizState.currentStageIndex + 1}/${
                            stages.length
                          }${stageLabel ? ` · ${stageLabel}` : ''}`
                        : null
                    const debugInfo =
                      debug && currentQuestion
                        ? `偵錯 · ID ${currentQuestion.id}`
                        : null
                    const text = [debugInfo, typeLabel, stageInfo]
                      .filter(Boolean)
                      .join(' · ')
                    return (
                      (retrying || text) && (
                        <p className="quiz-eyebrow">
                          {retrying && (
                            <span className="quiz-retry-label">
                              <span className="material-symbols-rounded">
                                replay
                              </span>
                              再練一次
                            </span>
                          )}
                          {text}
                          {canSkipListening && (
                            <button
                              className="quiz-skip-listening"
                              onClick={handleSkipListening}
                            >
                              <span
                                className="material-symbols-rounded"
                                aria-hidden="true"
                              >
                                hearing_disabled
                              </span>
                              現在不做聽力題
                            </button>
                          )}
                        </p>
                      )
                    )
                  })()}
                </div>

                {/* 題目渲染系統：雙槽舞台支援即時回饋換題左右滑動與輪次退場前搖 */}
                <div
                  className={`question-stage${
                    roundTransition ? ' round-exiting' : ''
                  }`}
                >
                  {exitingQuestion && (
                    <div
                      key={`out-${exitingQuestion.id}`}
                      className={`question-slot exiting${
                        exitingQuestion.outcomeClass
                          ? ` ${exitingQuestion.outcomeClass}`
                          : ''
                      }`}
                      aria-hidden="true"
                      ref={(el) => {
                        const block = el?.querySelector('.question-block')
                        if (block && exitingQuestion.scrollTop > 0) {
                          block.scrollTop = exitingQuestion.scrollTop
                        }
                      }}
                    >
                      {exitingQuestion.node}
                    </div>
                  )}
                  <div
                    key={instant ? `in-${slideSeq}` : 'static'}
                    className={`question-slot${
                      instant && slideSeq > 0 ? ' entering' : ''
                    }${
                      instant && currentFeedback === true
                        ? ' outcome-correct'
                        : instant && currentFeedback === false
                          ? ' outcome-wrong'
                          : ''
                    }`}
                  >
                    {renderQuestionByMode()}
                  </div>
                </div>
              </div>

              {instant ? (
                //* 即時回饋：檢查按鈕或結果列（不能回上一題，也沒有題目總覽）
                <div
                  ref={navRef}
                  className={`quiz-navigation${moreBelow ? ' more-below' : ''}`}
                >
                  {/* 結果列浮在畫面上，檢查按鈕留在原位（停用）撐住版面，題目才不會跳動 */}
                  {needsCheckButton(
                    quizState.currentStage.mode,
                    currentQuestion?.type,
                  ) && (
                    <button
                      className="quiz-check-btn"
                      data-sound="none"
                      onClick={checkAnswer}
                      disabled={
                        currentFeedback !== undefined ||
                        (() => {
                          // 還沒作答（多選沒勾、拼寫沒打字）不能檢查
                          const answer = quizState.answers[currentKey]?.answer
                          if (Array.isArray(answer)) return answer.length === 0
                          if (typeof answer === 'string') return !answer.trim()
                          return answer === undefined
                        })()
                      }
                    >
                      檢查
                    </button>
                  )}
                  {(() => {
                    const activeFeedback =
                      roundTransition === null &&
                      currentFeedback !== undefined &&
                      currentQuestion
                        ? {
                            key: `fb-${currentKey}`,
                            correct: currentFeedback,
                            title: currentFeedback
                              ? correctFeedbackTitle(streak)
                              : '答錯了',
                            question: currentQuestion,
                            answer: quizState.answers[currentKey]?.answer,
                            optionOrder: quizState.optionOrders?.[currentKey],
                            exiting: false,
                          }
                        : exitingFeedback
                          ? {
                              key: `fb-out-${exitingFeedback.id}`,
                              correct: exitingFeedback.correct,
                              title: exitingFeedback.title,
                              question: exitingFeedback.question,
                              answer: exitingFeedback.answer,
                              optionOrder: exitingFeedback.optionOrder,
                              exiting: true,
                            }
                          : null

                    if (!activeFeedback) return null
                    return (
                      <div
                        ref={activeFeedback.exiting ? undefined : feedbackRef}
                        key={activeFeedback.key}
                        className={`quiz-feedback ${
                          activeFeedback.correct ? 'correct' : 'wrong'
                        }${activeFeedback.exiting ? ' exiting' : ''}`}
                        role={activeFeedback.exiting ? undefined : 'status'}
                        aria-hidden={activeFeedback.exiting || undefined}
                      >
                        <p className="quiz-feedback-title">
                          <FeedbackBadge
                            correct={activeFeedback.correct}
                            size={32}
                          />
                          {activeFeedback.title}
                          {subject && !activeFeedback.exiting && (
                            <QuestionReportButton
                              subjectId={subject.id}
                              questionId={activeFeedback.question.id}
                              answer={snapshotAnswer(
                                activeFeedback.question,
                                activeFeedback.answer,
                                activeFeedback.optionOrder,
                              )}
                            />
                          )}
                        </p>
                        {!activeFeedback.correct && (
                          <div className="quiz-feedback-answer">
                            <p>正確答案</p>
                            <CorrectAnswers
                              question={activeFeedback.question}
                              optionOrder={activeFeedback.optionOrder}
                            />
                          </div>
                        )}
                        <button
                          className="quiz-feedback-btn"
                          onClick={
                            activeFeedback.exiting ? undefined : handleContinue
                          }
                          disabled={activeFeedback.exiting}
                          autoFocus={!activeFeedback.exiting}
                        >
                          繼續
                        </button>
                      </div>
                    )
                  })()}
                </div>
              ) : (
                /* 測驗導航 */
                <div
                  className={`quiz-navigation${moreBelow ? ' more-below' : ''}`}
                >
                  <div className="quiz-buttons">
                    <button
                      type="button"
                      onClick={handlePrev}
                      title="上一題"
                      aria-label="上一題"
                    >
                      <span
                        className="material-symbols-rounded"
                        aria-hidden="true"
                      >
                        arrow_back
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNext()}
                      title="下一題"
                      aria-label="下一題"
                      className={
                        quizState.currentStage.mode === 'pvqc_pronunciation' ||
                        quizState.currentStage.mode === 'pvqc_read_listen'
                          ? 'manual-next-button'
                          : undefined
                      }
                    >
                      <span
                        className="material-symbols-rounded"
                        aria-hidden="true"
                      >
                        arrow_forward
                      </span>
                    </button>
                    <button
                      type="button"
                      className={`preview-all-questions-btn${
                        previewAllQuestions ? ' active' : ''
                      }`}
                      onClick={() =>
                        setPreviewAllQuestions(!previewAllQuestions)
                      }
                      title={
                        previewAllQuestions ? '關閉題目預覽' : '預覽全部題目'
                      }
                      aria-label={
                        previewAllQuestions ? '關閉題目預覽' : '預覽全部題目'
                      }
                      aria-expanded={previewAllQuestions}
                    >
                      <span
                        className={`material-symbols-rounded ${
                          previewAllQuestions ? 'fill' : ''
                        }`}
                        aria-hidden="true"
                      >
                        apps
                      </span>
                    </button>
                    {isAllQuestionsCompleted && !debug && (
                      <button
                        onClick={() => {
                          handleFinish()
                        }}
                        className="finish-button"
                        disabled={!isAllQuestionsCompleted}
                      >
                        完成測驗
                      </button>
                    )}
                    {isCurrentStageCompleted && hasNextStage() && (
                      <button
                        onClick={handleNextStage}
                        className="next-stage-button"
                      >
                        下一階段
                      </button>
                    )}
                  </div>
                </div>
              )}
            </>
          ) : null
        ) : !enrollmentReady ? (
          <h1>測驗</h1>
        ) : !activeSubject ? (
          <Navigate
            to={
              enrollment.onboardingCompleted
                ? '/onboarding?mode=pick'
                : '/onboarding'
            }
            replace
          />
        ) : (
          //* 沒有 subjectId：聚焦當前題庫的測驗主頁（PVQC 直接呈現官方／自訂設定）
          <>
            <SubjectSwitcher />
            <h1 className="quiz-to-history">
              測驗
              <SlideLink to="/history" className="no-style">
                <p>紀錄</p>
                <span className="material-symbols-rounded">chevron_right</span>
              </SlideLink>
            </h1>

            {activeSubject.baseQuestionType === 'vocabulary' &&
            !usesWordPractice(activeSubject) ? (
              <PVQCSetup embeddedSubjectId={activeSubject.id} />
            ) : (
              <div className="single-quiz-home">
                <QuizStartCard subject={activeSubject} />
                <RecentRecords subjectId={activeSubject.id} scope="quiz" />
              </div>
            )}
          </>
        )}
        {/* 預覽所有題目的彈窗 */}
        {previewAllQuestions && (
          <PreviewAllQuestions
            close={closePreviewAllQuestions}
            pvqcOptionsCache={pvqcOptionsCache}
          />
        )}
      </div>
    </div>
  )
}

/**
 * [component] PreviewAllQuestions component
 * 預覽所有題目的彈窗元件
 * @param close - 關閉彈窗
 * @param pvqcOptionsCache - PVQC 選項緩存
 * @returns 預覽所有題目的彈窗元件
 */
const PreviewAllQuestions: React.FC<PreviewAllQuestionsProps> = ({
  close,
  pvqcOptionsCache,
}) => {
  const { handleNext, quizState } = useQuiz()
  const {
    currentQuestions: questions,
    answers,
    currentQuestionIndex,
  } = quizState

  const handleQuestionClick = (index: number): void => {
    // 設置當前問題索引
    handleNext(index)
  }

  const getAnswerDisplay = (index: number): string | null => {
    const key = questionKeyAt(quizState, index)
    const answerData = answers[key]
    if (!answerData) return null

    // 使用新的答案格式
    const answer = answerData.answer
    const optionOrder = quizState.optionOrders?.[key]

    if (typeof answer === 'number') {
      return String.fromCharCode(65 + toDisplayIndex(answer, optionOrder))
    } else if (Array.isArray(answer)) {
      return answer
        .map((idx) => toDisplayIndex(idx, optionOrder))
        .sort((a, b) => a - b)
        .map((idx) => String.fromCharCode(65 + idx))
        .join(', ')
    } else if (typeof answer === 'boolean') {
      return answer ? 'O' : 'X'
    } else if (typeof answer === 'string') {
      const options = pvqcOptionsCache[key]
      // 如果是寫題，
      if (stageAt(quizState, index).mode === 'pvqc_write') {
        return answer
      }
      // 如果是選擇題，顯示選項
      if (options && options.length > 0) {
        const index = options.indexOf(answer)
        if (index >= 0) {
          return String.fromCharCode(65 + index)
        }
      }
      // 其他情況，顯示前 10 個字符
      return answer.length > 10 ? answer.substring(0, 10) + '...' : answer
    }

    return null
  }

  return (
    <div className="preview-all-questions">
      <h2>預覽題目</h2>
      <div
        className={`questions-grid ${
          (quizState.sequenceStages ?? [quizState.currentStage]).some(
            (stage) => stage.mode === 'pvqc_write',
          )
            ? 'write-question'
            : ''
        } ${
          questions.some((q) => q.type === 'multiple_choice')
            ? 'multiple-choice-question'
            : ''
        }`}
      >
        {questions.map((question, index) => {
          const isAnswered =
            answers[questionKeyAt(quizState, index)] !== undefined
          const isCurrentQuestion = index === currentQuestionIndex
          const answerDisplay = getAnswerDisplay(index)

          return (
            <button
              key={question.id}
              type="button"
              className={`question-item${isAnswered ? ' answered' : ''}${
                isCurrentQuestion ? ' current' : ''
              }${(index + 1) % 5 === 0 ? ' five-in-row' : ''}`}
              aria-current={isCurrentQuestion ? 'true' : undefined}
              aria-label={
                isAnswered && answerDisplay
                  ? `第 ${index + 1} 題，已作答 ${answerDisplay}`
                  : `第 ${index + 1} 題，尚未作答`
              }
              onClick={() => {
                handleQuestionClick(index)
                close()
              }}
            >
              <span className="question-number" aria-hidden="true">
                {index + 1}
              </span>
              {isAnswered && answerDisplay && (
                <span className="question-answer" aria-hidden="true">
                  {answerDisplay}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export default Quiz

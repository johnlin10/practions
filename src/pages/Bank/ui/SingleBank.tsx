import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useParams, useLocation } from 'react-router-dom'
import '../Bank.scss'
import SegmentedControl from '@/components/SegmentedControl/SegmentedControl'
import QuestionReportButton from '@/components/QuestionReportButton/QuestionReportButton'
import Modal from '@/components/Modal/Modal'
import Switch from '@/components/Switch/Switch'
import CategoryFilter from './CategoryFilter'
import SubjectSwitcher from '@/components/SubjectSwitcher/SubjectSwitcher'
import MasteryBar, {
  MasteryModes,
  MasteryPercent,
  MasteryRing,
} from '@/components/MasteryBar/MasteryBar'
import { enrollSubject, useEnrollment } from '@/data/enrollmentStore'
import {
  getPreview,
  useCustomBanks,
  useJoinedBanks,
} from '@/data/customBankStore'
import { joinBank, useSharedPreview } from '@/data/sharedBanks'
import { signIn, useAuth } from '@/data/authStore'
import { showAlert, showConfirm } from '@/utils/dialog'

// utils
import {
  matchesSearch,
  isSubjectLocked,
  getLockStatus,
  getSearchPlaceholder,
  formatLockTime,
  sortWords,
  groupWords,
  MASK_OPTIONS,
  SORT_OPTIONS,
  GROUP_OPTIONS,
  CHOICE_VIEW_OPTIONS,
} from '../utils/bankHelpers'
import { shuffle } from '@/utils/pick-questions'
import { categoryOf, groupByCategory, listCategories } from '@/utils/categories'

// types
import {
  Question,
  VocabularyQuestion,
  QuestionTypeId,
  QUESTION_TYPE_LABELS,
} from '../../../types/questions'

// data
import { findSubject, usesWordPractice } from '../../../data/subjects'
import { masteryPercent, useMastery } from '@/data/mastery'
import { updateSettings, useSettingsStore } from '@/data/settingsStore'
import SubjectNotFound from '@/components/SubjectNotFound/SubjectNotFound'
import BankNotReady from '@/components/BankNotReady/BankNotReady'
import { isCustomBankId } from '@/schemas/custom-bank'
import QuestionView from '@/components/QuestionView/QuestionView'
import { speakEnglish } from '../../../utils/tts'
import { useSwipeToClose } from '@/hooks/useSwipeToClose'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'

// interfaces
interface SingleBankParams extends Record<string, string | undefined> {
  subjectId?: string
}

// 遮住的字點一下後顯示多久
const REVEAL_MS = 2000

const vocabularyOf = (subjectId?: string): VocabularyQuestion[] =>
  (findSubject(subjectId ?? '')?.questions ?? []).filter(
    (q): q is VocabularyQuestion => q.type === 'vocabulary',
  )

/** 打開分享連結時，這台裝置沒有這個題庫：先從雲端讀取，讀完再顯示。 */
const SingleBankPage: React.FC<{ embeddedSubjectId?: string }> = (props) => {
  const { subjectId = '' } = useParams<SingleBankParams>()
  const own = useCustomBanks().has(subjectId)
  const joined = useJoinedBanks().has(subjectId)
  const needed =
    !props.embeddedSubjectId && isCustomBankId(subjectId) && !own && !joined
  const status = useSharedPreview(needed ? subjectId : '')
  if (!needed || status === 'ready') return <SingleBank {...props} />
  if (status === 'loading')
    return (
      <div className="single-bank" role="status">
        <p className="bank-loading">正在讀取題庫…</p>
      </div>
    )
  return <SubjectNotFound subjectId={subjectId} shared={status} />
}

/**
 * [page] SingleBank page
 * 單一科目的題庫詳細頁面，顯示該科目的所有題目
 */
const SingleBank: React.FC<{ embeddedSubjectId?: string }> = ({
  embeddedSubjectId,
}) => {
  // 取得科目 ID（內嵌於 /bank 分頁時優先使用當前題庫）
  const { subjectId: paramSubjectId } = useParams<SingleBankParams>()
  const embedded = Boolean(embeddedSubjectId)
  const subjectId = embeddedSubjectId ?? paramSubjectId
  const enrollment = useEnrollment()
  // 從哪一頁點進來（如探索題庫），關閉時回去
  const closeTo = (useLocation().state as { from?: string } | null)?.from
  const slideTo = useSlideNavigate()
  const { pathname } = useLocation()
  const isCustom = isCustomBankId(subjectId ?? '')
  const joinedBank = useJoinedBanks().get(subjectId ?? '')
  const preview = getPreview()
  // 別人分享的題庫；預覽時還沒加入
  const shared =
    joinedBank ?? (preview?.bank.id === subjectId ? preview : undefined)
  const guest = useAuth().status === 'guest'
  const [joining, setJoining] = useState(false)
  // 打開編輯頁（別人分享的為題庫資訊），關閉後回到這裡
  const openEditor = (path = ''): void =>
    slideTo(`/subjects/${subjectId}${path}`, 'up', {
      state: { from: pathname },
    })
  // 整頁，往下拉關閉時跟著手指移動
  const pageRef = useRef<HTMLDivElement>(null)
  // 這個題庫的掌握度（沒做過的題庫沒有），點左上角的按鈕彈出
  const mastery = useMastery().get(subjectId ?? '')
  const [masteryOpen, setMasteryOpen] = useState(false)
  // 搜尋關鍵字
  // 網址帶 ?q= 時直接搜尋（管理員頁從回報點進來，例如 ?q=%2312 只顯示第 12 題）
  const [searchTerm, setSearchTerm] = useState<string>(
    () => new URLSearchParams(location.search).get('q') ?? '',
  )
  // 題型篩選（混合題型的題庫才有，null 為全部）
  const [typeFilter, setTypeFilter] = useState<QuestionTypeId | null>(null)
  // 不顯示的分類（題目有設定分類的題庫才能選），預設全部顯示
  const [hiddenCategories, setHiddenCategories] = useState<ReadonlySet<string>>(
    new Set(),
  )
  // 是否鎖定
  const [isLocked, setIsLocked] = useState<boolean>(false)
  // 當前時間
  const [currentTime, setCurrentTime] = useState<Date>(new Date())
  // 單字題庫的檢視方式（遮住、排序、分組），記在設定裡
  const { bankMask, bankSort, bankGroup, bankOptions, bankByCategory } =
    useSettingsStore()
  const [viewOpen, setViewOpen] = useState(false)
  // 隨機排序的順序：打開題庫時洗一次，再選一次「隨機」會重洗
  const [shuffledWords, setShuffledWords] = useState(() =>
    shuffle(vocabularyOf(subjectId)),
  )
  // 遮住時點一下暫時顯示的單字，REVEAL_MS 後恢復模糊
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(new Set())
  const revealTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  // 正在念的單字，發音圖示顯示為藍色，念完恢復
  const [playingId, setPlayingId] = useState<string | null>(null)
  const playToken = useRef(0)

  useEffect(() => {
    const timers = revealTimers.current
    return () => timers.forEach(clearTimeout)
  }, [])

  // 更新當前時間
  useEffect(() => {
    setCurrentTime(new Date())

    const intervalId = setInterval(() => {
      setCurrentTime(new Date())
    }, 10000)

    return () => clearInterval(intervalId)
  }, [])

  /**
   * [function] renderQuestionContent
   * 渲染題目內容
   * @param {Question} question - 題目
   * @returns {React.ReactNode} - 渲染題目內容
   */
  const renderQuestionContent = (question: Question): React.ReactNode => {
    // 如果科目 ID 不存在，則返回 null
    if (!subjectId) return null

    // 取得科目
    const subject = findSubject(subjectId)
    // 如果科目不存在，則返回 null
    if (!subject) return null

    // 根據不同題型渲染不同格式
    switch (question.type) {
      case 'single_choice':
      case 'multiple_choice':
      case 'true_false':
        return (
          <QuestionView
            key={question.id}
            question={question}
            compact={bankOptions === 'answer'}
            action={
              isCustom && !shared ? (
                <button
                  type="button"
                  className="question-report-btn"
                  aria-label={`編輯第 ${question.id} 題`}
                  onClick={() => openEditor(`/${question.id}`)}
                >
                  <span className="material-symbols-rounded" aria-hidden="true">
                    edit
                  </span>
                </button>
              ) : (
                <QuestionReportButton
                  subjectId={subjectId}
                  questionId={question.id}
                />
              )
            }
          />
        )
      case 'vocabulary':
        return renderVocabulary(question as VocabularyQuestion)
      default:
        return null
    }
  }

  /**
   * [function] renderVocabulary
   * 渲染單字題：緊湊列表的一列，發音圖示在最前面；英文沒被遮住時，點圖示到單字都會念
   * @param {VocabularyQuestion} question - 單字題
   * @returns {React.ReactNode} - 渲染單字題
   */
  const renderVocabulary = (question: VocabularyQuestion): React.ReactNode => {
    const withWord = bankMask !== 'english'
    return (
      <div key={question.id} className="vocabulary-row">
        <button
          className={`vocabulary-play${withWord ? ' with-word' : ''}${
            playingId === question.id ? ' playing' : ''
          }`}
          data-sound="none"
          aria-label={withWord ? undefined : `念出 ${question.english}`}
          onClick={() => playWord(question)}
        >
          <span className="material-symbols-rounded" aria-hidden="true">
            volume_up
          </span>
          {withWord && <span className="english">{question.english}</span>}
        </button>
        {!withWord && renderWordText(question, 'english')}
        {renderWordText(question, 'chinese')}
      </div>
    )
  }

  /**
   * [function] renderWordText
   * 單字的英文或中文；被遮住時是模糊的按鈕，點了暫時顯示
   * @param {VocabularyQuestion} question - 單字題
   * @param {'english' | 'chinese'} side - 英文或中文
   * @returns {React.ReactNode} - 文字
   */
  const renderWordText = (
    question: VocabularyQuestion,
    side: 'english' | 'chinese',
  ): React.ReactNode => {
    if (bankMask !== side) {
      return <span className={side}>{question[side]}</span>
    }
    return (
      <button
        className={`${side} masked${revealed.has(question.id) ? ' revealed' : ''}`}
        aria-label={side === 'english' ? '顯示英文' : '顯示中文'}
        onClick={() => revealWord(question.id)}
      >
        {question[side]}
      </button>
    )
  }

  /**
   * [function] revealWord
   * 暫時顯示遮住的字，REVEAL_MS 後恢復；顯示中再點一次會重新計時
   * @param {string} id - 題目 ID
   * @returns {void}
   */
  const revealWord = (id: string): void => {
    clearTimeout(revealTimers.current.get(id))
    setRevealed((prev) => new Set(prev).add(id))
    revealTimers.current.set(
      id,
      setTimeout(() => {
        revealTimers.current.delete(id)
        setRevealed((prev) => {
          const next = new Set(prev)
          next.delete(id)
          return next
        })
      }, REVEAL_MS),
    )
  }

  /**
   * [function] playWord
   * 使用 Web Speech API 播放單字
   * @param {VocabularyQuestion} question - 單字題
   * @returns {void}
   */
  const playWord = (question: VocabularyQuestion): void => {
    if (question.english) {
      // 換念另一個字時，前一個字結束的通知不能把新的藍色圖示收掉
      const token = ++playToken.current
      const done = (): void => {
        if (playToken.current === token) setPlayingId(null)
      }
      setPlayingId(question.id)
      speakEnglish(question.english, {
        rate: 0.85,
        onEnd: done,
        onError: done,
      })
    }
  }

  /**
   * [function] getFilteredQuestions
   * 過濾題目
   * @returns {Question[]} - 過濾後的題目
   */
  const getFilteredQuestions = (): Question[] => {
    // 如果科目 ID 不存在或被鎖定，則返回空陣列
    if (!subjectId || isLocked) return []

    // 取得科目
    const subject = findSubject(subjectId)
    // 如果科目不存在，則返回空陣列
    if (!subject) return []

    // 取得科目題目（依題型篩選）
    const currentQuestions = typeFilter
      ? subject.questions.filter((q) => q.type === typeFilter)
      : subject.questions
    return currentQuestions.filter(isMatch)
  }

  const isMatch = (question: Question): boolean =>
    matchesSearch(question, searchTerm) &&
    !hiddenCategories.has(categoryOf(question))

  //* 檢查鎖定狀態
  useEffect(() => {
    // 如果科目 ID 不存在，則設定為未鎖定
    if (!subjectId) {
      setIsLocked(false)
      return
    }
    // 取得科目
    const subject = findSubject(subjectId)
    // 如果科目存在，則檢查鎖定狀態
    if (subject) {
      setIsLocked(isSubjectLocked(subject))
    }
  }, [subjectId])

  /**
   * [function] checkLockStatus
   * 檢查鎖定狀態
   * @returns {void}
   */
  const checkLockStatus = useCallback(() => {
    if (!subjectId) {
      setIsLocked(false)
      return
    }

    const subject = findSubject(subjectId)
    if (subject) {
      setIsLocked(isSubjectLocked(subject))
    }
  }, [subjectId])

  // 每 10 秒檢查一次鎖定狀態
  useEffect(() => {
    // 檢查鎖定狀態
    checkLockStatus()

    // 每 10 秒檢查一次鎖定狀態
    const intervalId = setInterval(() => {
      checkLockStatus()
    }, 10000)

    return () => clearInterval(intervalId)
  }, [subjectId, checkLockStatus])

  /**
   * [function] handleClose
   * 處理關閉單一題庫頁面
   * @returns {void}
   */
  const handleClose = (): void => {
    if (embedded) return
    // 從探索題庫等頁面點進來時，關閉後回到原本的頁面
    if (closeTo) slideTo(closeTo, 'down')
    else if (enrollment.enrolled.length > 0) slideTo('/bank', 'down')
    else slideTo('/', 'down')
  }

  // 直連第二層頁才啟用下拉關閉；內嵌 /bank 分頁保留 BottomNav、不下收
  useSwipeToClose(pageRef, handleClose, !embedded)

  const subject = findSubject(subjectId ?? '')
  if (!subjectId || !subject)
    return <SubjectNotFound subjectId={subjectId ?? ''} />

  // 題庫內的題型（超過一種才顯示篩選）
  const questionTypes = [...new Set(subject.questions.map((q) => q.type))]
  // 單字題庫：緊湊列表，可以遮住、排序、分組
  const isVocabulary = subject.baseQuestionType === 'vocabulary'
  const vocabulary = vocabularyOf(subjectId)
  // 題庫裡的分類與題數；沒有任何題目設定分類時不顯示相關選項
  const hasCategories = listCategories(subject.questions).length > 0
  const categories = hasCategories ? groupByCategory(subject.questions) : []
  const byCategory = hasCategories && bankByCategory
  const viewChanged =
    byCategory ||
    categories.some(({ title }) => hiddenCategories.has(title)) ||
    (isVocabulary
      ? bankMask !== 'none' || bankSort !== 'none' || bankGroup !== 'none'
      : bankOptions !== 'all')
  /** 開啟「依分類分開」時每個分類一個列表，否則全部放在一個沒有標題的列表。 */
  const splitLists = <T extends Question>(
    questions: T[],
  ): { title: string; questions: T[] }[] =>
    byCategory ? groupByCategory(questions) : [{ title: '', questions }]
  const filtered = getFilteredQuestions()

  const isEnrolled = enrollment.enrolled.includes(subject.id)
  const isArchived = Boolean(enrollment.archivedAt[subject.id])

  /** 加入別人分享的題庫。沒有做過新手引導的也直接加入，不用再選題庫。 */
  const joinShared = async (): Promise<void> => {
    if (joining || !shared) return
    setJoining(true)
    try {
      if (guest) {
        // 點背景關閉時兩者都不做；登入視窗要在按下當時開啟，才不會被瀏覽器擋下
        let direct = false
        let signingIn: Promise<void> | undefined
        await showConfirm(
          '未登入也能加入，但題庫與紀錄只會儲存在這台裝置。作者停止分享後，清除資料或更換裝置將無法取回題庫。\n\n登入後可以在其他裝置繼續使用。',
          {
            title: '要先登入再加入嗎？',
            confirmText: 'Google 登入',
            cancelText: '直接加入',
            onCancel: () => {
              direct = true
            },
            onConfirm: () => {
              signingIn = signIn()
            },
          },
        )
        if (!direct && !signingIn) return
        await signingIn
      }
      // 登入時預覽會重新讀取，用點下按鈕當時的內容
      await joinBank(shared)
      slideTo('/bank', 'jump', { replace: true })
    } catch (error) {
      void showAlert((error as Error).message, { title: '尚未加入題庫' })
    } finally {
      setJoining(false)
    }
  }

  const handleJoinFromDirect = (): void => {
    if (shared && !joinedBank) return void joinShared()
    if (!enrollment.onboardingCompleted) {
      slideTo(`/onboarding?preselect=${subject.id}`, 'jump')
      return
    }
    enrollSubject(subject.id, { activate: true })
    slideTo('/bank', 'jump', { replace: true })
  }

  // 渲染單一題庫頁面
  return (
    <div
      className={embedded ? 'page single-bank embedded' : 'single-bank'}
      ref={pageRef}
    >
      {!embedded && (
        <button
          type="button"
          className="close-btn"
          aria-label="關閉"
          onClick={handleClose}
        >
          <span className="material-symbols-rounded" aria-hidden="true">
            close
          </span>
        </button>
      )}
      {/* 掌握度：直連時放左上角；內嵌 /bank 時放標題右側 */}
      {mastery && !isLocked && (
        <>
          {!embedded && (
            <button
              className="mastery-btn"
              onClick={() => setMasteryOpen(true)}
              aria-label="查看掌握度"
            >
              <MasteryRing percent={masteryPercent(mastery)} />
              <MasteryPercent percent={masteryPercent(mastery)} />
            </button>
          )}
          <Modal
            open={masteryOpen}
            onClose={() => setMasteryOpen(false)}
            title="掌握度"
            actions={
              <button onClick={() => setMasteryOpen(false)}>關閉</button>
            }
          >
            <div className="bank-mastery">
              <p className="bank-mastery-total">
                <strong>
                  <MasteryPercent percent={masteryPercent(mastery)} />
                </strong>
                {mastery.modes.length === 1 &&
                  `已掌握 ${mastery.mastered} / ${mastery.total} ${isVocabulary ? '個單字' : '題'}`}
              </p>
              <MasteryBar percent={masteryPercent(mastery)} />
              {mastery.modes.length > 1 && (
                <MasteryModes modes={mastery.modes} />
              )}
              <p className="bank-mastery-note">
                由
                {subject && usesWordPractice(subject)
                  ? '單字練習'
                  : '隨手練與錯題複習'}
                累積，測驗只計算成績。
              </p>
            </div>
          </Modal>
        </>
      )}
      <div
        className={
          embedded
            ? 'page-container single-bank-container'
            : 'single-bank-container'
        }
      >
        {embedded ? (
          <>
            <SubjectSwitcher />
            <h1 className="bank-embedded-title">
              題庫
              {mastery && !isLocked && (
                <button
                  type="button"
                  className="bank-inline-mastery"
                  onClick={() => setMasteryOpen(true)}
                  aria-label="查看掌握度"
                >
                  <MasteryRing percent={masteryPercent(mastery)} />
                  <MasteryPercent percent={masteryPercent(mastery)} />
                </button>
              )}
            </h1>
          </>
        ) : (
          <h2 data-name={subject.name}>
            {subject.name}
            {subject.lockTime && (
              <>
                {(() => {
                  const status = getLockStatus(subject, currentTime)
                  const locked = isSubjectLocked(subject)
                  if (status.status !== 'none' && status.time) {
                    return (
                      <span className={`lock-time ${locked ? 'locked' : ''}`}>
                        {status.text} {formatLockTime(status.time)}{' '}
                      </span>
                    )
                  }
                  return null
                })()}
              </>
            )}
          </h2>
        )}

        {/* 如果被鎖定，顯示鎖定訊息 */}
        {isLocked ? (
          <div className="locked-message">
            <h2>此題庫目前不開放查看</h2>
            <p>為維護考試公平性，考試期間題庫暫時關閉</p>
          </div>
        ) : (
          <>
            {/* 搜尋區域；還沒有題目的自訂題庫改為顯示說明 */}
            {subject.questions.length === 0 ? (
              <BankNotReady subject={subject} />
            ) : (
              <>
                <div
                  className={`search-section${questionTypes.length > 1 ? ' has-filter' : ''}`}
                >
                  <div className="search-box">
                    <input
                      id="bank-search"
                      name="search"
                      type="text"
                      aria-label="搜尋題目"
                      placeholder={getSearchPlaceholder(
                        subject.baseQuestionType,
                      )}
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="search-input"
                    />
                    <button
                      className={`view-btn${viewChanged ? ' changed' : ''}`}
                      aria-label="檢視方式"
                      onClick={() => setViewOpen(true)}
                    >
                      <span
                        className="material-symbols-rounded"
                        aria-hidden="true"
                      >
                        tune
                      </span>
                    </button>
                  </div>
                  {/* 題型篩選（混合題型的題庫才有），跟著搜尋框固定在頂部 */}
                  {questionTypes.length > 1 && (
                    <SegmentedControl
                      className="type-filter"
                      label="依題型篩選"
                      value={typeFilter ?? 'all'}
                      onChange={(value) =>
                        setTypeFilter(value === 'all' ? null : value)
                      }
                      options={[
                        { value: 'all', label: '全部' },
                        ...questionTypes.map((type) => ({
                          value: type,
                          label: QUESTION_TYPE_LABELS[type].replace('題', ''),
                        })),
                      ]}
                    />
                  )}
                </div>

                {/* 題目列表 */}
                <div
                  className={`questions-list${byCategory ? ' by-category' : ''}`}
                >
                  {/* 來源署名：放在列表裡，跟著題目捲動 */}
                  {isCustom ? (
                    <div className="bank-source custom">
                      <p>
                        {[
                          !shared
                            ? '自訂題庫'
                            : shared.author || !shared.stopped
                              ? `由 ${shared.author || '未設定暱稱'} 分享`
                              : '分享的題庫',
                          ...(subject.details ?? []),
                        ].join(' · ')}
                      </p>
                      {/* 還沒加入時沒有可以管理的內容 */}
                      {(!shared || joinedBank) && (
                        <button type="button" onClick={() => openEditor()}>
                          {shared ? '題庫資訊' : '編輯題庫'}
                          <span
                            className="material-symbols-rounded"
                            aria-hidden="true"
                          >
                            chevron_right
                          </span>
                        </button>
                      )}
                    </div>
                  ) : (
                    (subject.source || subject.details) && (
                      <div className="bank-source">
                        {subject.source && <p>{subject.source}</p>}
                        {subject.details?.map((line) => (
                          <p key={line}>{line}</p>
                        ))}
                      </div>
                    )
                  )}
                  {isVocabulary
                    ? splitLists(sortWords(vocabulary, bankSort, shuffledWords))
                        .flatMap((list) =>
                          groupWords(list.questions, bankGroup).map(
                            (group) => ({
                              title: [list.title, group.title]
                                .filter(Boolean)
                                .join(' '),
                              words: group.words,
                            }),
                          ),
                        )
                        .map(({ title, words }) => {
                          // 搜尋時只留下有符合單字的組，組名不變
                          const shown = words.filter(isMatch)
                          if (!shown.length) return null
                          return (
                            <div
                              key={title}
                              className={`vocabulary-list${title ? ' has-title' : ''}`}
                            >
                              {title && <h5>{title}</h5>}
                              {shown.map(renderVocabulary)}
                            </div>
                          )
                        })
                    : splitLists(filtered).map(({ title, questions }) => (
                        <div
                          key={title}
                          className={`bank-questions${title ? ' has-title' : ''}`}
                        >
                          {title && <h5>{title}</h5>}
                          {questions.map((question) =>
                            renderQuestionContent(question),
                          )}
                        </div>
                      ))}
                  {filtered.length === 0 && (
                    <p className="bank-no-match">
                      沒有符合條件的{isVocabulary ? '單字' : '題目'}。
                    </p>
                  )}
                </div>
              </>
            )}

            {/* 檢視方式：點了立刻生效，背後的列表跟著變 */}
            <Modal
              open={viewOpen}
              onClose={() => setViewOpen(false)}
              title="檢視方式"
              actions={<button onClick={() => setViewOpen(false)}>完成</button>}
            >
              <div className="bank-view">
                {hasCategories && (
                  <div>
                    <h5>分類</h5>
                    <CategoryFilter
                      categories={categories.map(({ title, questions }) => ({
                        name: title,
                        count: questions.length,
                      }))}
                      hidden={hiddenCategories}
                      onChange={setHiddenCategories}
                    />
                    <label className="bank-view-switch">
                      <span>依分類分開顯示</span>
                      <Switch
                        checked={bankByCategory}
                        onChange={(value) =>
                          updateSettings({ bankByCategory: value })
                        }
                      />
                    </label>
                  </div>
                )}
                {!isVocabulary ? (
                  <div>
                    <h5>選項</h5>
                    <SegmentedControl
                      size="lg"
                      label="選項"
                      value={bankOptions}
                      onChange={(value) =>
                        updateSettings({ bankOptions: value })
                      }
                      options={CHOICE_VIEW_OPTIONS}
                    />
                  </div>
                ) : (
                  <>
                    <div>
                      <h5>遮住</h5>
                      <SegmentedControl
                        size="lg"
                        label="遮住"
                        value={bankMask}
                        onChange={(value) =>
                          updateSettings({ bankMask: value })
                        }
                        options={MASK_OPTIONS}
                      />
                    </div>
                    <div>
                      <h5>排序</h5>
                      <SegmentedControl
                        size="lg"
                        label="排序"
                        value={bankSort}
                        onChange={(value) => {
                          if (value === 'random') {
                            setShuffledWords(shuffle(vocabulary))
                          }
                          updateSettings({ bankSort: value })
                        }}
                        options={SORT_OPTIONS}
                      />
                    </div>
                    <div>
                      <h5>分組</h5>
                      <SegmentedControl
                        size="lg"
                        label="分組"
                        value={bankGroup}
                        onChange={(value) =>
                          updateSettings({ bankGroup: value })
                        }
                        options={GROUP_OPTIONS}
                      />
                    </div>
                  </>
                )}
              </div>
            </Modal>
          </>
        )}

        {/* 直連未加入的題庫：固定在頁面底部提示並可加入 */}
        {!embedded && !isEnrolled && (
          <div className="bank-preview-dock">
            <div className="bank-preview-banner">
              <span>{isArchived ? '這個題庫已封存' : '尚未加入我的題庫'}</span>
              <button
                type="button"
                className="bank-preview-join-btn"
                disabled={joining}
                onClick={handleJoinFromDirect}
              >
                {isArchived ? '解除封存並加入' : '加入我的題庫'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default SingleBankPage

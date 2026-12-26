import React, { useEffect, useRef, useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import type { WordKind, WordResult } from '@/types'
import type { VocabularyQuestion } from '@/types/questions'
import type { SubjectConfig } from '@/types/quiz-flows'
import {
  addHistoryRecord,
  getAllHistory,
  useHistoryReady,
} from '@/data/historyStore'
import { getSettings } from '@/data/settingsStore'
import { findSubject } from '@/data/subjects'
import {
  EASIER,
  NEW_WORD,
  answerWord,
  buildWordRecord,
  chooseWords,
  collectWordStates,
  isEased,
  meetWord,
  planWords,
  usesWordPractice,
  withoutListening,
  wordsOf,
  type WordState,
  type WordStep,
} from '@/data/wordPractice'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import { showConfirm } from '@/utils/dialog'
import { shuffle } from '@/utils/pick-questions'
import { randomPrepareFrames, randomPrepareMs } from '@/utils/prepare-progress'
import {
  playFeedbackSound,
  playRetryIntroSound,
  playStageNextSound,
} from '@/utils/sound'
import { compareSpelling } from '@/utils/scoring'
import { cancelSpeech, primeSpeech, speakEnglish } from '@/utils/tts'
import { preloadWordAudio } from '@/utils/word-audio'
import SubjectNotFound from '@/components/SubjectNotFound/SubjectNotFound'
import FeedbackBadge from '@/components/MotionGraphics/FeedbackBadge'
import PreparingEmblem from '@/components/MotionGraphics/PreparingEmblem'
import RetryEmblem from '@/components/MotionGraphics/RetryEmblem'
import StreakFlame from '@/components/MotionGraphics/StreakFlame'
import {
  CardQuestion,
  ChoiceQuestion,
  PairQuestion,
  SpellQuestion,
  TileQuestion,
} from './questions'
import WordSummary from './WordSummary'
import '@/pages/Quiz/Quiz.scss'
import '@/pages/Quiz/components/quiz-global.scss'
import './WordPractice.scss'

// 每種題型的指示
const ASK: Record<WordStep['kind'], string> = {
  card: '認識新單字',
  match: '點選英文與對應的中文',
  hear: '點選發音與對應的中文',
  read: '選出中文意思',
  recall: '選出對應的英文',
  listen: '聽發音，選出中文意思',
  fill: '補上缺少的字母',
  build: '點選或拖動字母，拼出單字',
  spell: '拼寫英文單字',
  dict: '聽發音，拼寫英文單字',
}

// 換題滑動的時間（Quiz.scss 的 $dur-slide）再多一點
const SLIDE_MS = 380

const reducedMotion = (): boolean =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

interface Slot {
  id: number
  step: WordStep
  exiting?: boolean
  outcome?: 'correct' | 'wrong'
}

interface Feedback {
  id: number
  correct: boolean
  title: string
  word?: VocabularyQuestion
  note?: string
  // 拼寫題答錯時輸入的內容
  typed?: string
  exiting?: boolean
}

/** 正確的英文；拼寫題答錯時標出拼錯的字母，差太多就不標。 */
function Spelling({
  english,
  typed,
}: {
  english: string
  typed?: string
}): React.ReactElement {
  const { distance, marks } = compareSpelling(typed ?? english, english)
  if (!distance || distance > english.length / 2) return <>{english}</>
  return (
    <>
      {[...english].map((letter, i) =>
        marks[i] ? <mark key={i}>{letter}</mark> : letter,
      )}
    </>
  )
}

const praise = (streak: number): string =>
  streak >= 6
    ? `手感火熱！連續答對 ${streak} 題`
    : streak >= 3
      ? `答對了！連續 ${streak} 題`
      : '答對了！'

/** 開始前的「正在準備題目」過場，樣式與停留時間同作答頁。 */
function Preparing({
  name,
  count,
  onDone,
}: {
  name: string
  count: number
  onDone: () => void
}): React.ReactElement {
  const [ms] = useState(randomPrepareMs)
  const barRef = useRef<HTMLDivElement>(null)
  const doneRef = useRef(onDone)

  useEffect(() => {
    const timer = setTimeout(() => doneRef.current(), ms)
    const animation = reducedMotion()
      ? undefined
      : barRef.current?.animate(randomPrepareFrames(), {
          duration: ms - 300,
          fill: 'forwards',
        })
    return () => {
      clearTimeout(timer)
      animation?.cancel()
    }
  }, [ms])

  return (
    <div
      className="quiz-preparing"
      role="status"
      style={{ '--prepare-out': `${ms - 200}ms` } as React.CSSProperties}
    >
      <div className="quiz-preparing-emblem">
        <PreparingEmblem variant="practice" size={92} />
      </div>
      <p className="quiz-preparing-name">{name}</p>
      <p className="quiz-preparing-meta">單字練習・{count} 個單字</p>
      <div className="quiz-preparing-bar">
        <div ref={barRef} />
      </div>
      <p className="quiz-preparing-hint">正在準備題目</p>
    </div>
  )
}

/**
 * 一輪單字練習：單字卡、配對與各種題型混合出題，答錯的最後再練一次，做完顯示結算。
 * 中途離開時，已作答的單字一樣存成紀錄。
 */
function WordRound({
  subject,
  onNextRound,
}: {
  subject: SubjectConfig
  onNextRound: () => void
}): React.ReactElement {
  const slideTo = useSlideNavigate()
  // 進場時就固定這一輪的內容，途中題庫被修改或同步不影響
  const [round] = useState(() => {
    const words = wordsOf(subject)
    const states = collectWordStates(getAllHistory(), subject.id)
    const { wordLimit, wordNewLimit } = getSettings()
    const chosen = chooseWords(words, states, {
      limit: wordLimit,
      newLimit: wordNewLimit,
    })
    return { words, states, steps: planWords(chosen, states) }
  })

  const [phase, setPhase] = useState<'play' | 'intro' | 'retry'>('play')
  // 全部做完後的結算資料
  const [summary, setSummary] = useState<{
    results: WordResult[]
    after: ReadonlyMap<string, WordState>
    newWords: number
  } | null>(null)
  const [leavingIntro, setLeavingIntro] = useState(false)
  const [steps, setSteps] = useState(round.steps)
  const [index, setIndex] = useState(0)
  const [slots, setSlots] = useState<Slot[]>(() => [
    { id: 0, step: round.steps[0] },
  ])
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [streak, setStreak] = useState(0)
  const [pulse, setPulse] = useState(0)
  const [silent, setSilent] = useState(false)
  const [toast, setToast] = useState('')
  const [lift, setLift] = useState(0)

  // 準備過場結束、開始作答的時間；null 表示還在準備
  const [startedAt, setStartedAt] = useState<Date | null>(null)
  const states = useRef(new Map(round.states))
  const cards = useRef(new Map<string, 'new' | 'known'>())
  const results = useRef(new Map<string, WordResult>())
  const saved = useRef(false)
  const slotId = useRef(0)
  const speechWarned = useRef(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const feedbackRef = useRef<HTMLDivElement>(null)
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])

  const later = (task: () => void, ms: number): void => {
    timers.current.push(setTimeout(task, ms))
  }

  const save = (): void => {
    if (saved.current || !startedAt || results.current.size === 0) return
    saved.current = true
    addHistoryRecord(
      buildWordRecord(subject, [...results.current.values()], startedAt),
    )
  }
  const saveRef = useRef(save)
  useEffect(() => {
    saveRef.current = save
  })

  // 離開頁面（關閉、返回手勢）：停止發音，已作答的單字存成紀錄
  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout)
      cancelSpeech()
      saveRef.current()
    },
    [],
  )

  // 先下載這一輪的發音，再下載題庫其他單字，之後離線也能練習
  useEffect(() => {
    const abort = new AbortController()
    const now = round.steps.flatMap((step) => step.words)
    void preloadWordAudio(
      [...new Set([...now, ...round.words].map((word) => word.english))],
      abort.signal,
    )
    return () => abort.abort()
  }, [round])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''), 3600)
    return () => clearTimeout(timer)
  }, [toast])

  // 結果列出現時，題目往上讓出高度，選項不會被蓋住（同作答頁）
  const feedbackOpen = !!feedback && !feedback.exiting
  useEffect(() => {
    if (!feedbackOpen) {
      setLift(0)
      return
    }
    const update = (): void => {
      const bar = feedbackRef.current
      const container = containerRef.current
      if (!bar || !container) return
      const foot = container.querySelector(
        '.question-slot:not(.exiting) .word-foot',
      )
      const below =
        window.innerHeight - container.getBoundingClientRect().bottom
      setLift(
        Math.max(
          0,
          Math.ceil(bar.offsetHeight - below - (foot?.clientHeight ?? 0) + 8),
        ),
      )
    }
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [feedbackOpen])

  const current = slots[slots.length - 1]
  const retrying = phase === 'retry'

  /** 舊題往左滑出、新題從右滑入。 */
  const show = (step: WordStep, quiet = silent, animate = true): void => {
    const id = ++slotId.current
    const slot: Slot = {
      id,
      step: quiet
        ? ({ ...step, kind: withoutListening(step.kind) } as WordStep)
        : step,
    }
    if (!animate || reducedMotion()) {
      setSlots([slot])
      return
    }
    setSlots((list) => [{ ...list[list.length - 1], exiting: true }, slot])
    later(
      () => setSlots((list) => list.filter((s) => !s.exiting || s.id >= id)),
      SLIDE_MS,
    )
  }

  const closeFeedback = (): void => {
    if (!feedback) return
    if (reducedMotion()) {
      setFeedback(null)
      return
    }
    setFeedback({ ...feedback, exiting: true })
    later(() => setFeedback((f) => (f?.id === feedback.id ? null : f)), 220)
  }

  const next = (): void => {
    if (feedback?.exiting) return
    cancelSpeech()
    setToast('')
    closeFeedback()
    if (index + 1 < steps.length) {
      setIndex(index + 1)
      show(steps[index + 1])
      return
    }
    const wrong = [...results.current.values()].filter((r) => !r.isCorrect)
    const wait = reducedMotion() ? 0 : 260
    if (!retrying && wrong.length) {
      const byId = new Map(round.words.map((word) => [word.id, word]))
      const retry = shuffle(wrong).map(
        (result): WordStep => ({
          kind: EASIER[result.kind],
          words: [byId.get(result.questionId)!],
        }),
      )
      later(() => {
        setSteps(retry)
        setIndex(0)
        setPhase('intro')
        playRetryIntroSound()
      }, wait)
      return
    }
    later(() => {
      save()
      setSummary({
        results: [...results.current.values()],
        // 紀錄已存檔，從紀錄重算才有熟練度（含「再練一次」的結果）
        after: collectWordStates(getAllHistory(), subject.id),
        newWords: cards.current.size,
      })
    }, wait)
  }

  const startRetry = (): void => {
    if (leavingIntro) return
    setLeavingIntro(true)
    later(
      () => {
        show(steps[0], silent, false)
        setPhase('retry')
      },
      reducedMotion() ? 0 : 180,
    )
  }

  const reveal = (
    correct: boolean,
    detail: Omit<Feedback, 'id' | 'correct'>,
    delay: number,
  ): void => {
    const { id } = current
    setSlots((list) =>
      list.map((slot) =>
        slot.id === id
          ? { ...slot, outcome: correct ? 'correct' : 'wrong' }
          : slot,
      ),
    )
    setToast('')
    if (correct) setPulse((n) => n + 1)
    later(() => setFeedback({ id, correct, ...detail }), delay)
  }

  const answer = (correct: boolean, hinted = false, typed?: string): void => {
    const { kind, words } = current.step
    if (kind === 'match' || kind === 'hear') {
      later(playStageNextSound, 520)
      reveal(
        true,
        {
          title: correct ? '全部配對正確！' : '配對完成',
          note: '這些單字稍後會再出現。',
        },
        620,
      )
      return
    }
    const [word] = words
    const combo = correct ? (hinted ? streak : streak + 1) : 0
    setStreak(combo)
    playFeedbackSound(correct, combo || 1)

    let note: string | undefined
    if (retrying) {
      const result = results.current.get(word.id)!
      results.current.set(word.id, { ...result, retryCorrect: correct })
    } else {
      const result: WordResult = {
        questionId: word.id,
        english: word.english,
        chinese: word.chinese,
        kind: kind as WordKind,
        isCorrect: correct,
        ...(hinted && { hinted }),
        ...(cards.current.has(word.id) && {
          card: cards.current.get(word.id),
        }),
      }
      results.current.set(word.id, result)
      const before = states.current.get(word.id) ?? NEW_WORD
      const after = answerWord(before, result, new Date())
      states.current.set(word.id, after)
      if (correct && hinted)
        note =
          typed === undefined
            ? '使用了提示，這次不計入答對次數。'
            : '修正後答對，這次不計入答對次數。'
      else if (!correct && isEased(before, after))
        note = '連續兩輪答錯，下一輪會換成較簡單的題目。'
    }
    reveal(
      correct,
      {
        title: correct ? (hinted ? '答對了！' : praise(combo)) : '答錯了',
        word,
        note,
        ...(!correct && { typed }),
      },
      correct ? 260 : 420,
    )
  }

  const meet = (known: boolean): void => {
    const [word] = current.step.words
    // 換題滑動中連點兩下，不重複計算
    if (cards.current.has(word.id)) return
    cards.current.set(word.id, known ? 'known' : 'new')
    states.current.set(word.id, meetWord(NEW_WORD, known, new Date()))
    next()
    if (known) setToast('這一輪答對後，就會進入重組。')
  }

  const skipListening = (): void => {
    cancelSpeech()
    setSilent(true)
    setToast('')
    show(steps[index], true)
  }

  const speechError = (): void => {
    if (speechWarned.current) return
    speechWarned.current = true
    setToast('目前無法播放發音，可以選擇「現在不做聽力題」繼續練習。')
  }

  const quit = async (): Promise<void> => {
    if (
      results.current.size > 0 &&
      !(await showConfirm('已作答的單字會保留進度，其餘單字下次再練習。', {
        title: '要結束這次練習嗎？',
        confirmText: '結束練習',
        cancelText: '繼續練習',
      }))
    )
      return
    slideTo('/practice', 'jump', { replace: true })
  }

  if (summary)
    return (
      <WordSummary
        subject={subject}
        {...summary}
        before={round.states}
        onNextRound={onNextRound}
      />
    )

  const answered = !!current.outcome
  const fill = ((index + (answered ? 1 : 0)) / steps.length) * 100

  return (
    <div className="page quiz-page word-page" onPointerUpCapture={primeSpeech}>
      <div
        ref={containerRef}
        className={`page-container quiz-container${
          startedAt ? ' instant-feedback' : ''
        }`}
        style={
          lift
            ? ({ '--feedback-lift': `${lift}px` } as React.CSSProperties)
            : undefined
        }
      >
        {!startedAt ? (
          <Preparing
            name={subject.name}
            count={
              new Set(round.steps.flatMap((s) => s.words.map((w) => w.id))).size
            }
            onDone={() => setStartedAt(new Date())}
          />
        ) : phase === 'intro' ? (
          <div
            className={`quiz-retry-intro${leavingIntro ? ' exiting' : ''}`}
            role="status"
          >
            <div className="quiz-retry-intro-emblem">
              <RetryEmblem size={102} />
            </div>
            <p className="quiz-retry-intro-title">再練一次</p>
            <p className="quiz-retry-intro-text">
              有 {steps.length}{' '}
              個單字需要加強，換較簡單的題型再練一次，加深印象。
            </p>
            <div className="quiz-retry-intro-actions">
              <button
                className="quiz-retry-intro-btn"
                onClick={startRetry}
                autoFocus
              >
                繼續
              </button>
            </div>
          </div>
        ) : (
          <div className="question-section">
            <div className="question-header">
              <div className="quiz-progress-row">
                <button
                  type="button"
                  className="word-quit"
                  aria-label="結束練習"
                  onClick={() => void quit()}
                >
                  <span className="material-symbols-rounded" aria-hidden="true">
                    close
                  </span>
                </button>
                <div
                  key={retrying ? 'retry' : 'main'}
                  className={`quiz-progress${retrying ? ' retry' : ''}`}
                  role="progressbar"
                  aria-label="練習進度"
                  aria-valuemin={0}
                  aria-valuemax={steps.length}
                  aria-valuenow={index + (answered ? 1 : 0)}
                >
                  <div className="active">
                    <div style={{ width: `${fill}%` }}>
                      {pulse > 0 && (
                        <span
                          key={pulse}
                          className={`quiz-progress-shimmer${
                            streak >= 5 ? ' hot' : ''
                          }`}
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  </div>
                </div>
                {streak >= 2 && (
                  <div
                    key={
                      streak >= 10 ? 'blazing' : streak >= 5 ? 'hot' : 'warm'
                    }
                    className={`quiz-streak${
                      streak >= 10 ? ' blazing' : streak >= 5 ? ' hot' : ''
                    }`}
                    aria-label={`連續答對 ${streak} 題`}
                  >
                    <StreakFlame streak={streak} surgeKey={pulse} size={18} />
                    <span>{streak}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="question-stage">
              {slots.map(({ id, step, exiting, outcome }) => {
                const props = {
                  kind: step.kind,
                  words: step.words,
                  bank: round.words,
                  active: !exiting,
                  silent,
                  onSpeechError: speechError,
                  onAnswer: answer,
                }
                const listening =
                  step.kind === 'listen' ||
                  step.kind === 'hear' ||
                  step.kind === 'dict'
                const label =
                  step.kind === 'card' ? (
                    <small>
                      新單字 {step.index}／{step.total}
                    </small>
                  ) : retrying ? (
                    <small className="retry">再練一次</small>
                  ) : step.words.length === 1 &&
                    round.states.get(step.words[0].id)?.stage === 4 ? (
                    <small>再次確認</small>
                  ) : null
                return (
                  <div
                    key={id}
                    className={`question-slot${
                      exiting ? ' exiting' : id > 0 ? ' entering' : ''
                    }${outcome ? ` outcome-${outcome}` : ''}`}
                    aria-hidden={exiting}
                    // React 18 沒有 inert 屬性的型別，直接設在元素上
                    ref={(el) => el?.toggleAttribute('inert', !!exiting)}
                  >
                    <div className="question-block word-block">
                      <h3>
                        {label}
                        {ASK[step.kind]}
                      </h3>
                      {step.kind === 'card' ? (
                        <CardQuestion {...props} onMeet={meet} />
                      ) : step.kind === 'match' || step.kind === 'hear' ? (
                        <PairQuestion {...props} />
                      ) : step.kind === 'fill' || step.kind === 'build' ? (
                        <TileQuestion {...props} />
                      ) : step.kind === 'spell' || step.kind === 'dict' ? (
                        <SpellQuestion {...props} />
                      ) : (
                        <ChoiceQuestion {...props} />
                      )}
                      {listening && (
                        <button
                          type="button"
                          className="word-text-btn word-skip"
                          disabled={!!outcome}
                          onClick={skipListening}
                        >
                          現在不做聽力題
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {feedback && (
          <div
            ref={feedback.exiting ? undefined : feedbackRef}
            key={feedback.id}
            className={`quiz-feedback ${feedback.correct ? 'correct' : 'wrong'}${
              feedback.exiting ? ' exiting' : ''
            }`}
            role="status"
          >
            <p className="quiz-feedback-title">
              <FeedbackBadge correct={feedback.correct} size={32} />
              {feedback.title}
            </p>
            {(feedback.word || feedback.note) && (
              <div className="quiz-feedback-answer">
                {feedback.word && (
                  <ul>
                    <li>
                      <strong>
                        <Spelling
                          english={feedback.word.english}
                          typed={feedback.typed}
                        />
                      </strong>
                      {feedback.word.chinese}
                      <button
                        type="button"
                        className="quiz-feedback-speak"
                        data-sound="none"
                        aria-label="播放發音"
                        onClick={() =>
                          speakEnglish(feedback.word!.english, { rate: 0.85 })
                        }
                      >
                        <span
                          className="material-symbols-rounded"
                          aria-hidden="true"
                        >
                          volume_up
                        </span>
                      </button>
                    </li>
                  </ul>
                )}
                {feedback.note && <p className="word-note">{feedback.note}</p>}
              </div>
            )}
            <button
              className="quiz-feedback-btn"
              disabled={feedback.exiting}
              onClick={next}
              autoFocus
            >
              繼續
            </button>
          </div>
        )}
        {toast && (
          <p className="word-toast" role="status" key={toast}>
            {toast}
          </p>
        )}
      </div>
    </div>
  )
}

/** 這一輪有沒有可以練的單字；沒有就不進入練習。 */
const hasWords = (subject: SubjectConfig): boolean => {
  const { review, fresh } = chooseWords(
    wordsOf(subject),
    collectWordStates(getAllHistory(), subject.id),
    { limit: 1, newLimit: Math.min(getSettings().wordNewLimit, 1) },
  )
  return review.length + fresh.length > 0
}

/**
 * [page] WordPractice
 * 自訂單字題庫的單字練習（/practice/words/:subjectId）
 */
function WordPractice(): React.ReactElement {
  const { subjectId = '' } = useParams<{ subjectId: string }>()
  const ready = useHistoryReady()
  const [count, setCount] = useState(0)
  const subject = findSubject(subjectId)

  if (!subject) return <SubjectNotFound subjectId={subjectId} />
  // 登入中的紀錄到達前還不知道每個單字的進度
  if (!ready) return <div className="page quiz-page" />
  return (
    <Playable
      key={`${subject.id}-${count}`}
      subject={subject}
      onNextRound={() => setCount(count + 1)}
    />
  )
}

/** 進場時檢查一次能不能練：練習途中存檔、設定變動都不會中斷。 */
function Playable(
  props: React.ComponentProps<typeof WordRound>,
): React.ReactElement {
  const { subject } = props
  const [playable] = useState(
    () => usesWordPractice(subject) && subject.quizOpen && hasWords(subject),
  )
  return playable ? (
    <WordRound {...props} />
  ) : (
    <Navigate to="/practice" replace />
  )
}

export default WordPractice

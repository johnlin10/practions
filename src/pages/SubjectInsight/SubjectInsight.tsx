import React, { useMemo, useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import SlideLink from '@/components/SlideLink/SlideLink'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import { usePageMeta } from '@/hooks/usePageMeta'
import { useHistoryReady, useHistoryStore } from '@/data/historyStore'
import { useSettingsStore } from '@/data/settingsStore'
import { findSubject } from '@/data/subjects'
import {
  MIN_ANSWERED,
  MIN_DAYS,
  STUCK_LIMIT,
  analyzeSubject,
  chooseShown,
  type InsightGate,
  type InsightLine,
  type MapCell,
  type MapRecord,
  type MapStatus,
  type StuckItem,
} from '@/data/insight'
import { QUESTION_TYPE_LABELS } from '@/types/questions'
import { QUIZ_MODES, type QuizModeId } from '@/types/quiz-modes'
import SegmentedControl from '@/components/SegmentedControl/SegmentedControl'
import Switch from '@/components/Switch/Switch'
import { countsSpelling, setSpelling, useSpellingPrefs } from '@/data/spelling'
import {
  answeredInOrder,
  buildReviewFlow,
  dayOf,
  dueToday,
  useWrongQuestions,
} from '@/data/wrongQuestions'
import { buildPracticeFlow } from '@/data/practice'
import { enrollSubject, useEnrollment } from '@/data/enrollmentStore'
import { prepareQuizAudio } from '@/utils/quiz-audio'
import { playDetentSound } from '@/utils/sound'
import { stuckKey, useStuckPractice } from './stuckPractice'
import { usesWordPractice } from '@/data/wordPractice'
import WordInsight from './WordInsight'
import './SubjectInsight.scss'

/**
 * [page] SubjectInsight
 * 單一題庫的分析：概覽洞察（一句話總結、三格數字、強項、待加強與下一步）。
 */
function SubjectInsight(): React.ReactElement {
  const { subjectId = '' } = useParams()
  const subject = findSubject(subjectId)
  usePageMeta(
    `${subject?.name ?? '題庫'}｜題庫分析｜Practions`,
    '此題庫的學習概覽、強項與待加強項目。',
  )
  const history = useHistoryStore()
  const ready = useHistoryReady()
  const spellingPrefs = useSpellingPrefs()
  const enrollment = useEnrollment()
  const canonicalId = subject?.id ?? subjectId
  const isArchived = !enrollment.enrolled.includes(canonicalId)
  const archivedAtMs = enrollment.archivedAt[canonicalId]
  const archivedDateLabel = archivedAtMs
    ? new Date(archivedAtMs).toLocaleDateString('zh-TW', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      })
    : null

  const insight = useMemo(
    () =>
      analyzeSubject(
        history,
        subjectId,
        isArchived && archivedAtMs ? new Date(archivedAtMs) : undefined,
        spellingPrefs,
        { archived: isArchived },
      ),
    [history, subjectId, isArchived, archivedAtMs, spellingPrefs],
  )
  // 練過「寫」：沒手動切過時，報考 Spelling 的開關自動打開
  const practicedWrite = useMemo(
    () =>
      [...answeredInOrder(history)].some(
        (e) => e.subject.id === subjectId && e.mode === 'pvqc_write',
      ),
    [history, subjectId],
  )
  // 同一天重開維持同一句，所以只在紀錄變動時重選
  const shown = useMemo(
    () => (insight?.gate.unlocked ? chooseShown(insight) : null),
    [insight],
  )

  if (!subject) return <Navigate to="/me" replace />

  const isVocabulary = subject.baseQuestionType === 'vocabulary'
  // 自訂單字題庫看單字練習的階段，不分 PVQC 的作答方式
  const words = usesWordPractice(subject)

  return (
    <div className="page">
      <div className="page-container insight-page">
        <h1>
          <SlideLink direction="pop" className="pre-path no-style" to="/me">
            個人中心 /
          </SlideLink>{' '}
          {subject.name}
        </h1>

        {!ready ? (
          <p className="insight-empty">正在載入…</p>
        ) : words ? (
          <WordInsight subject={subject} history={history} />
        ) : !insight ? (
          <p className="insight-empty">
            尚無此題庫的作答紀錄，作答後即可查看分析。
          </p>
        ) : !insight.gate.unlocked || !shown ? (
          <GateCard gate={insight.gate} />
        ) : (
          <section className="insight-overview" aria-labelledby="insight-head">
            <div className="insight-headline">
              <span className="insight-eyebrow">概覽</span>
              <p id="insight-head" className="insight-title">
                {shown.headline?.title}
              </p>
              {shown.headline?.detail && (
                <p className="insight-detail">{shown.headline.detail}</p>
              )}
            </div>

            <div className="insight-stats">
              <div className="insight-kpis">
                <div className="insight-kpi">
                  <span>掌握度</span>
                  <strong>{insight.mastery.percent}%</strong>
                  {isArchived ? (
                    <small>
                      {archivedDateLabel
                        ? `已封存 · ${archivedDateLabel}`
                        : '已封存'}
                    </small>
                  ) : (
                    <small
                      className={insight.mastery.weekGain ? 'up' : undefined}
                    >
                      {insight.mastery.weekGain
                        ? `本週 +${insight.mastery.weekGain} ${insight.mastery.unit}`
                        : '本週持平'}
                    </small>
                  )}
                </div>
                <div className="insight-kpi">
                  <span>正確率</span>
                  <strong>
                    {insight.accuracy.recent === null
                      ? '—'
                      : `${insight.accuracy.recent}%`}
                  </strong>
                  <small>
                    {insight.accuracy.previous === null
                      ? '測驗和隨手練'
                      : `之前 ${insight.accuracy.previous}%`}
                  </small>
                </div>
                <div className="insight-kpi">
                  <span>{isVocabulary ? '已練習' : '已作答'}</span>
                  <strong>
                    {insight.done}
                    <small> {insight.unit}</small>
                  </strong>
                  <small>
                    {insight.coverage
                      ? `${insight.coverage.modes} 種皆練習過：${insight.coverage.words} 字`
                      : insight.bankSize > insight.done
                        ? `尚有 ${insight.bankSize - insight.done} 題未作答`
                        : '已全數作答'}
                  </small>
                </div>
              </div>

              <div className="insight-cards">
                {insight.sessions.length > 0 && (
                  <SessionTrend rates={insight.sessions} />
                )}
                <div className="insight-card">
                  <span>已克服</span>
                  <strong>
                    {insight.improved}
                    <small> {insight.mastery.unit}</small>
                  </strong>
                  <p>曾經答錯，現已掌握</p>
                </div>
              </div>
            </div>

            {(shown.strength || shown.weakness) && (
              <div className="insight-rows">
                {shown.strength && (
                  <div className="insight-row strength">
                    <span className="insight-tag">強項</span>
                    <span>{shown.strength.title}</span>
                  </div>
                )}
                {shown.weakness && (
                  <WeaknessRow
                    line={shown.weakness}
                    subjectId={subjectId}
                    archived={isArchived}
                  />
                )}
              </div>
            )}
          </section>
        )}

        {!words && insight?.gate.unlocked && shown && (
          <section
            className="insight-map-section"
            aria-labelledby="insight-map"
          >
            <h2 id="insight-map">{isVocabulary ? '單字地圖' : '題目地圖'}</h2>
            <QuestionMap
              cells={insight.map}
              modes={insight.modes}
              isVocabulary={isVocabulary}
            />
          </section>
        )}

        {!words &&
          insight?.gate.unlocked &&
          shown &&
          insight.stuck.length > 0 && (
            <section
              className="insight-map-section"
              aria-labelledby="insight-stuck"
            >
              <div className="insight-section-head">
                <h2 id="insight-stuck">
                  最常答錯的{isVocabulary ? '單字' : '題目'}
                </h2>
                {insight.stuck.length > STUCK_LIMIT && (
                  <SlideLink
                    direction="push"
                    className="insight-more no-style"
                    to={`/me/subject/${subjectId}/stuck`}
                  >
                    全部 {insight.stuck.length}
                    {isVocabulary ? ' 個' : ' 題'}
                    <span className="material-symbols-rounded" aria-hidden>
                      chevron_right
                    </span>
                  </SlideLink>
                )}
              </div>
              <StuckList
                items={insight.stuck.slice(0, STUCK_LIMIT)}
                subjectId={subjectId}
                isVocabulary={isVocabulary}
                archived={isArchived}
              />
            </section>
          )}

        {ready && isVocabulary && !words && (insight || practicedWrite) && (
          <SpellingOption
            subjectId={subjectId}
            on={countsSpelling(subjectId, practicedWrite, spellingPrefs)}
          />
        )}

        {ready && isArchived && (
          <div className="insight-unarchive-wrap">
            <button
              type="button"
              className="insight-unarchive-btn"
              onClick={() => enrollSubject(canonicalId, { activate: false })}
            >
              解除封存並加入我的題庫
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

const STATUS_NAMES = ['未作答', '待加強', '學習中', '已掌握']
const NOT_PRACTICED: MapRecord = { status: 0, attempts: 0, correct: 0 }
// 分類卡的順序：已掌握在前
const CARD_ORDER: MapStatus[] = [3, 2, 1, 0]
const WEEKDAYS = '日一二三四五六'

/** 12/10（四）：凌晨 3 點前作答算前一天，同錯題與掌握度 */
function formatDay(date: Date): string {
  const day = new Date(`${dayOf(date)}T12:00`)
  return `${day.getMonth() + 1}/${day.getDate()}（${WEEKDAYS[day.getDay()]}）`
}

// PVQC 作答方式的短名稱：「測驗一：寫」→「一」
const modeNumber = (mode: QuizModeId): string =>
  QUIZ_MODES[mode].name.replace('PVQC 測驗', '').split('：')[0]
const modeName = (mode: QuizModeId): string =>
  QUIZ_MODES[mode].name.replace('PVQC ', '')

/**
 * 題目地圖：每題一格，顏色是目前的狀態。按住滑動可以換題（點錯格子直接滑過去），
 * 地圖下方顯示選到的題目；點分類卡只看那一類。
 * PVQC 可以切換作答方式：「全部」裡學習中的字，已掌握的作答方式越多顏色越深；選某一種就只看那一種。
 */
function QuestionMap({
  cells,
  modes,
  isVocabulary,
}: {
  cells: MapCell[]
  modes: QuizModeId[]
  isVocabulary: boolean
}): React.ReactElement {
  const [view, setView] = useState<QuizModeId | 'all'>('all')
  const recordOf = (c: MapCell): MapRecord =>
    view === 'all' ? c : (c.byMode[view] ?? NOT_PRACTICED)
  const statuses = cells.map((c) => recordOf(c).status)
  const statusName = (status: MapStatus): string =>
    status === 0 && isVocabulary ? '未練習' : STATUS_NAMES[status]
  // 一開始選第一題還不熟的，沒有的話選第一題做過的
  const [picked, setPicked] = useState(() => {
    const unsure = statuses.indexOf(1)
    return unsure >= 0 ? unsure : Math.max(0, statuses.findIndex(Boolean))
  })
  const [filter, setFilter] = useState<MapStatus | null>(null)
  const counts = [0, 0, 0, 0]
  for (const status of statuses) counts[status]++

  const visible = (index: number): boolean =>
    filter === null || statuses[index] === filter
  // 按住滑動時選取手指下的那一格；滑到新的一格時發出卡位聲（按下那一下由全站按鈕音效負責）
  const scrub = (
    e: React.PointerEvent<HTMLDivElement>,
    sound: boolean,
  ): void => {
    const found = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest<HTMLElement>('.insight-cell')?.dataset.index
    if (found === undefined) return
    const index = Number(found)
    if (index === picked || !visible(index)) return
    setPicked(index)
    if (sound) playDetentSound(index / Math.max(1, cells.length - 1))
  }
  const toggleFilter = (status: MapStatus): void => {
    const next = filter === status ? null : status
    setFilter(next)
    if (next !== null && statuses[picked] !== next) {
      const first = statuses.indexOf(next)
      if (first >= 0) setPicked(first)
    }
  }
  // 換作答方式時清掉分類篩選，選到的字不變
  const changeView = (next: QuizModeId | 'all'): void => {
    setView(next)
    setFilter(null)
  }

  const cell = cells[picked]
  const record = recordOf(cell)
  const { question } = cell
  // 格子大小依題數調整，讓地圖高度差不多
  const size = cells.length > 600 ? 9 : cells.length > 300 ? 11 : 13
  // PVQC「全部」：學習中的字依已掌握的作答方式比例加深
  // 用 graded class 判斷要不要上漸層：React 拿掉 style 後會留下空的 style=""，不能靠屬性選擇器
  const graded = isVocabulary && view === 'all'

  return (
    <div className="insight-map">
      <div className="insight-map-list">
        {isVocabulary && (
          <div className="insight-map-modes">
            <span className="insight-map-modes-label" aria-hidden="true">
              測驗階段
            </span>
            <SegmentedControl
              size="lg"
              label="切換測驗階段"
              value={view}
              onChange={changeView}
              options={[
                { value: 'all', label: '全部' },
                ...modes.map((mode) => ({
                  value: mode,
                  label: modeNumber(mode),
                })),
              ]}
            />
            {view !== 'all' && (
              <p>{`${modeName(view)}（${QUIZ_MODES[view].description}）`}</p>
            )}
          </div>
        )}

        <div
          className={`insight-map-grid size-${size}`}
          aria-label={`每一${isVocabulary ? '個單字' : '題'}的狀態，按住滑動可以切換`}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            scrub(e, false)
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) scrub(e, true)
          }}
        >
          {cells.map((c, index) => (
            <button
              key={c.question.id}
              type="button"
              data-index={index}
              className={`insight-cell s${statuses[index]}${index === picked ? ' picked' : ''}${visible(index) ? '' : ' dim'}${graded && statuses[index] === 2 ? ' graded' : ''}`}
              style={
                graded
                  ? ({
                      '--mastered': c.masteredModes / modes.length,
                    } as React.CSSProperties)
                  : undefined
              }
              aria-label={`${c.question.type === 'vocabulary' ? c.question.english : `第 ${c.question.id} 題`}，${statusName(statuses[index])}`}
              aria-current={index === picked || undefined}
              tabIndex={index === picked ? 0 : -1}
              onKeyDown={(e) => {
                const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
                if (!step) return
                e.preventDefault()
                let next = index + step
                while (next >= 0 && next < cells.length && !visible(next))
                  next += step
                if (next < 0 || next >= cells.length) return
                setPicked(next)
                e.currentTarget.parentElement
                  ?.querySelector<HTMLElement>(`[data-index="${next}"]`)
                  ?.focus()
              }}
            />
          ))}
        </div>

        <div className="insight-cell-info" aria-live="polite">
          <div className="insight-cell-head">
            <strong>
              {question.type === 'vocabulary'
                ? question.english
                : `第 ${question.id} 題 · ${QUESTION_TYPE_LABELS[question.type]}`}
            </strong>
            <span className={`insight-status s${record.status}`}>
              {statusName(record.status)}
            </span>
          </div>
          <p className="insight-cell-text">
            {question.type === 'vocabulary'
              ? question.chinese
              : question.question}
          </p>
          {isVocabulary && (
            <ul className="insight-mode-dots" aria-label="各作答方式">
              {modes.map((mode) => {
                const status = cell.byMode[mode]?.status ?? 0
                return (
                  <li
                    key={mode}
                    className={view === mode ? 'current' : undefined}
                    aria-label={`${modeName(mode)}：${statusName(status)}`}
                  >
                    <i
                      className={`insight-swatch s${status}`}
                      aria-hidden="true"
                    />
                    {modeNumber(mode)}
                  </li>
                )
              })}
            </ul>
          )}
          <span className="insight-cell-record">
            {record.last
              ? `最後作答 ${formatDay(record.last)} · 作答 ${record.attempts} 次，答對 ${record.correct} 次`
              : isVocabulary
                ? '尚未練習'
                : '尚未作答'}
          </span>
        </div>
      </div>

      <div className="insight-map-cards">
        {CARD_ORDER.map((status) => (
          <button
            key={status}
            type="button"
            className={`insight-map-card${filter === status ? ' active' : ''}`}
            aria-pressed={filter === status}
            disabled={!counts[status]}
            onClick={() => toggleFilter(status)}
          >
            <span>
              <i
                className={`insight-swatch s${status}${status === 2 && graded ? ' graded' : ''}`}
                aria-hidden="true"
              />
              {statusName(status)}
            </span>
            <strong>
              {counts[status]}
              <small> {isVocabulary ? '字' : '題'}</small>
            </strong>
          </button>
        ))}
      </div>
    </div>
  )
}

/** 最近幾次測驗與隨手練的正確率：平均、最近一次，加一條折線 */
function SessionTrend({ rates }: { rates: number[] }): React.ReactElement {
  const average = Math.round(rates.reduce((a, b) => a + b, 0) / rates.length)
  const last = rates[rates.length - 1]
  const points = rates
    .map(
      (rate, i) => `${(i / (rates.length - 1)) * 136 + 2},${38 - rate * 0.36}`,
    )
    .join(' ')
  return (
    <div className="insight-card">
      <span>最近 {rates.length} 次正確率</span>
      <strong>
        <small>平均 </small>
        {average}%
      </strong>
      <svg
        viewBox="0 0 140 40"
        preserveAspectRatio="none"
        role="img"
        aria-label={`每次的正確率：${rates.join('%、')}%`}
      >
        <polyline points={points} vectorEffect="non-scaling-stroke" />
      </svg>
      <p>最近一次 {last}%</p>
    </div>
  )
}

/**
 * 標出跟另一個答案不同的字（去掉相同的開頭與結尾），
 * 例如「庫存明細帳」對「庫存明細表」只標「帳」；完全不同時不標
 */
function Diff({
  text,
  other,
}: {
  text: string
  other: string
}): React.ReactElement {
  let start = 0
  while (start < text.length && text[start] === other[start]) start++
  let end = 0
  while (
    end < text.length - start &&
    end < other.length - start &&
    text[text.length - 1 - end] === other[other.length - 1 - end]
  )
    end++
  const middle = text.slice(start, text.length - end)
  if ((!start && !end) || !middle) return <>{text}</>
  return (
    <>
      {text.slice(0, start)}
      <mark className="insight-diff">{middle}</mark>
      {text.slice(text.length - end)}
    </>
  )
}

/** 卡住的一題：題號、答錯幾次、題目、答錯的模式與正確答案 */
export function StuckEntry({ item }: { item: StuckItem }): React.ReactElement {
  const { question, mode, attempts, wrong, pattern, answer, correct } = item
  return (
    <>
      <div className="insight-stuck-head">
        <strong>
          {question.type === 'vocabulary'
            ? question.english
            : `第 ${question.id} 題`}
        </strong>
        <span>
          答錯 {wrong} 次／作答 {attempts} 次
        </span>
      </div>
      <p className="insight-stuck-text">
        {question.type === 'vocabulary'
          ? `${modeName(mode)} · ${question.chinese}`
          : question.question}
      </p>
      <p className="insight-stuck-pattern">
        {answer ? (
          <>
            {pattern.slice(0, pattern.indexOf(`「${answer}」`) + 1)}
            <Diff text={answer} other={correct} />
            {pattern.slice(
              pattern.indexOf(`「${answer}」`) + answer.length + 1,
            )}
          </>
        ) : (
          pattern
        )}
      </p>
      <p className="insight-stuck-correct">
        正確答案
        <strong>
          {answer ? <Diff text={correct} other={answer} /> : correct}
        </strong>
      </p>
    </>
  )
}

/** 最常卡住的題目：答錯幾次、答錯的模式，下面可以直接把這幾題拿來複習 */
function StuckList({
  items,
  subjectId,
  isVocabulary,
  archived = false,
}: {
  items: StuckItem[]
  subjectId: string
  isVocabulary: boolean
  archived?: boolean
}): React.ReactElement {
  const { count, practice } = useStuckPractice(subjectId, items)

  return (
    <div className="insight-stuck">
      <ol>
        {items.map((item) => (
          <li key={stuckKey(item)}>
            <StuckEntry item={item} />
          </li>
        ))}
      </ol>
      {!archived && count > 0 && (
        <button type="button" className="insight-action" onClick={practice}>
          練習這 {count} {isVocabulary ? '個' : '題'}
        </button>
      )}
    </div>
  )
}

/** 待加強：問題、建議與下一步按鈕 */
function WeaknessRow({
  line,
  subjectId,
  archived = false,
}: {
  line: InsightLine
  subjectId: string
  archived?: boolean
}): React.ReactElement {
  const slideTo = useSlideNavigate()
  const wrongGroups = useWrongQuestions()
  const { reviewLimit, practiceLimit, practiceSpelling } = useSettingsStore()
  const subject = findSubject(subjectId)!

  const act = (): void => {
    if (line.action === 'pvqc') return slideTo('/pvqc', 'push')
    const group =
      line.action === 'review' &&
      dueToday(wrongGroups).find((g) => g.subject.id === subjectId)
    const customFlowConfig = group
      ? buildReviewFlow(group, reviewLimit)
      : buildPracticeFlow(subject, practiceLimit, practiceSpelling)
    prepareQuizAudio(subject, customFlowConfig)
    slideTo(`/quiz/${subjectId}`, 'jump', {
      state: { customFlowConfig, returnTo: `/me/subject/${subjectId}` },
    })
  }

  return (
    <div className="insight-row weakness">
      <div className="insight-row-head">
        <span className="insight-tag">待加強</span>
        <span>{line.title}</span>
      </div>
      {!archived && line.advice && (
        <p className="insight-advice">建議：{line.advice}</p>
      )}
      {!archived && line.action && (
        <button type="button" className="insight-action" onClick={act}>
          {line.actionLabel}
        </button>
      )}
    </div>
  )
}

/** 報考 Spelling 選考：決定「測驗一：寫」算不算進這個題庫的掌握度與分析 */
function SpellingOption({
  subjectId,
  on,
}: {
  subjectId: string
  on: boolean
}): React.ReactElement {
  return (
    <label className="insight-option">
      <p>
        我有報考 Spelling 選考
        <small>開啟後，「測驗一：寫」將計入此題庫的掌握度與分析</small>
      </p>
      <Switch checked={on} onChange={(next) => setSpelling(subjectId, next)} />
    </label>
  )
}

/** 還沒達到門檻：說明還差多少，不鎖起來 */
export function GateCard({ gate }: { gate: InsightGate }): React.ReactElement {
  const needAnswers = Math.max(0, MIN_ANSWERED - gate.answered)
  const progress = Math.min(1, gate.answered / MIN_ANSWERED)
  return (
    <div className="insight-gate">
      <p className="insight-gate-title">
        <span className="material-symbols-rounded" aria-hidden="true">
          bar_chart
        </span>
        {needAnswers > 0
          ? `再作答 ${needAnswers} 題即可查看此題庫的分析`
          : '於另一天再次練習即可查看此題庫的分析'}
      </p>
      {needAnswers > 0 && (
        <div
          className="insight-gate-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={MIN_ANSWERED}
          aria-valuenow={gate.answered}
          aria-label="已作答題數"
        >
          <span style={{ width: `${progress * 100}%` }} />
        </div>
      )}
      <p className="insight-gate-note">
        {needAnswers > 0
          ? `已作答 ${gate.answered} / ${MIN_ANSWERED} 題。累積更多作答並分散於不同日子練習，分析結果將更準確。`
          : `需於 ${MIN_DAYS} 天以上作答，才能判斷哪些題目已確實掌握。`}
      </p>
    </div>
  )
}

export default SubjectInsight

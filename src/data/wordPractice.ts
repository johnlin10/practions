/**
 * 單字練習（自訂單字題庫）：每個單字依序經過辨識、重組、拼寫，最後是已掌握。
 *
 * - 每個階段答對 2 次進入下一階段；拼寫的 2 次要在不同日子（isNextSession），才算已掌握。
 * - 已掌握後依 REVIEW_GAPS 再次確認（之後維持最後一個間隔），答錯回到拼寫。
 * - 連續兩輪答錯，換成較簡單的題型。使用提示與「再練一次」不計入答對次數。
 * - 測驗成績不改變階段：最近一次測驗答錯的單字（missed）只是優先出題，練習答過一次就恢復原本的安排。
 *
 * - 熟練度（familiarityOf）只用來顯示進度條，不影響階段與出題。
 *
 * 進度不另外保存：每次都從作答紀錄依時間重算，跟著紀錄一起同步、匯出與刪除。
 */
import type { HistoryRecord, WordKind, WordResult } from '@/types'
import type { VocabularyQuestion } from '@/types/questions'
import type { SubjectConfig } from '@/types/quiz-flows'
import {
  REMOVE_AFTER,
  REVIEW_GAPS,
  allSectionsOf,
  dayOf,
  dueDay,
  isNextSession,
  isUnanswered,
  wordResultsOf,
  type Streak,
} from '@/data/wrongQuestions'
import { shuffle } from '@/utils/pick-questions'

export { usesWordPractice } from '@/data/subjects'

export const WORD_STAGES = ['未學習', '辨識', '重組', '拼寫', '已掌握'] as const
export type WordStage = 0 | 1 | 2 | 3 | 4

export interface WordState {
  stage: WordStage
  // 這個階段已答對幾次
  count: number
  // 連續幾輪答錯
  miss: number
  // 已掌握後通過幾次再次確認（最多到最後一個間隔）
  gap: number
  last?: WordKind
  // 最近一次練習的時間（毫秒）
  seen: number
  // 最近一次計入的答對
  day: string
  at: number
  // 最近一次測驗答錯，練習還沒確認過
  missed?: boolean
  // 練習與測驗的全部作答，舊到新；用來推算熟練度
  answers?: readonly WordAnswer[]
}

/** 一次作答：題型屬於哪個階段、答得多好（scoreOf）與時間（毫秒）。 */
interface WordAnswer {
  stage: number
  score: number
  at: number
}

export const NEW_WORD: WordState = {
  stage: 0,
  count: 0,
  miss: 0,
  gap: 0,
  seen: 0,
  day: '',
  at: 0,
}

/** 題型屬於哪個階段。 */
const stageOf = (kind: WordKind): WordStage =>
  kind === 'spell' || kind === 'dict'
    ? 3
    : kind === 'fill' || kind === 'build'
      ? 2
      : 1

export const wordsOf = (subject: SubjectConfig): VocabularyQuestion[] =>
  subject.questions.filter((q) => q.type === 'vocabulary')

/** 看過單字卡：進入辨識；認得的單字先算答對一次，這一輪再答對就進入重組。 */
export const meetWord = (
  state: WordState,
  known: boolean,
  now: Date,
): WordState =>
  state.stage
    ? state
    : { ...state, stage: 1, count: known ? 1 : 0, seen: now.getTime() }

/** 現在可不可以練：到了練習時間，或是測驗答錯、需要提前確認。 */
export const isWordDue = (state: WordState, now: Date): boolean =>
  state.stage > 0 && (!!state.missed || isOnSchedule(state, now))

/** 到了練習時間才累積答對次數：拼寫的第二次要隔天，已掌握的要到期。 */
function isOnSchedule(state: WordState, now: Date): boolean {
  if (state.stage === 4) return dayOf(now) >= confirmDay(state)
  if (state.stage === 3 && state.count > 0)
    return isNextSession({ count: 1, day: state.day, at: state.at }, now)
  return state.stage > 0
}

/** 已掌握的單字下一次再次確認的日期。 */
const confirmDay = ({ gap, day, at }: WordState): string =>
  dueDay({ count: REMOVE_AFTER + gap, day, at }) ?? day

/** 是不是拼寫題；拼寫題的 hinted 表示差一個字母、提醒後才修正。 */
export const isTyped = ({ kind }: Pick<WordResult, 'kind'>): boolean =>
  kind === 'spell' || kind === 'dict'

/** 作答一次後的進度。 */
export function answerWord(
  prev: WordState,
  {
    kind,
    isCorrect,
    hinted,
  }: Pick<WordResult, 'kind' | 'isCorrect' | 'hinted'>,
  now: Date,
): WordState {
  const state = {
    ...prev,
    last: kind,
    seen: now.getTime(),
    // 使用提示才答對，還不能確認記得
    missed: prev.missed && isCorrect && !!hinted,
  }
  if (!isCorrect) {
    if (state.stage === 4)
      return { ...state, stage: 3, count: 0, gap: 0, miss: 1 }
    const miss = state.miss + 1
    // 重組答錯一次先不變，其他階段這一次重新累積
    if (miss < 2 || state.stage < 2)
      return { ...state, miss, count: state.stage === 2 ? state.count : 0 }
    if (state.stage === 3) return { ...state, miss: 0, stage: 2, count: 1 }
    return state.count
      ? { ...state, miss: 0, count: 0 }
      : { ...state, miss: 0, stage: 1 }
  }
  if (hinted) return state
  // 兩台裝置離線練習時，合併後可能出現比目前階段簡單、或還沒到時間的題目，不累積
  if (stageOf(kind) < Math.min(state.stage, 3) || !isOnSchedule(state, now))
    return state
  const counted = { ...state, miss: 0, day: dayOf(now), at: now.getTime() }
  if (state.stage === 4)
    return { ...counted, gap: Math.min(state.gap + 1, REVIEW_GAPS.length - 1) }
  if (state.count === 0) return { ...counted, count: 1 }
  return { ...counted, stage: (state.stage + 1) as WordStage, count: 0 }
}

const DAY_MS = 24 * 60 * 60 * 1000

/** 答得多好（0–1）：一次答對、用提示或修正後答對、再練才答對、沒答對。 */
const scoreOf = ({ isCorrect, hinted, retryCorrect }: WordResult): number =>
  isCorrect ? (hinted ? 0.5 : 1) : retryCorrect ? 0.25 : 0

/**
 * 對目前階段的熟練度（0–1），從這個單字的全部作答（含測驗）推算，三項相乘：
 * - 準度：答得多好的加權平均，越近期、題型越接近目前階段的比重越高；平方讓答錯的影響更明顯。
 * - 把握：在這個階段（或更難的題型）答對過多少次，同一天內重複答對只算一半。
 * - 記憶：距離上次答對越久越低，答對過的天數越多降得越慢，最低保留四成。
 */
function estimate(answers: readonly WordAnswer[], stage: number, now: Date) {
  let score = 0
  let weight = 0
  answers.forEach((answer, i) => {
    const w =
      0.8 ** (answers.length - 1 - i) * 0.5 ** Math.abs(answer.stage - stage)
    score += w * answer.score
    weight += w
  })

  let proof = 0
  let last: Streak | undefined
  for (const answer of answers) {
    if (answer.stage < stage || !answer.score) continue
    const date = new Date(answer.at)
    const spaced = !last || isNextSession(last, date)
    proof += answer.score * (spaced ? 1 : 0.5)
    if (spaced) last = { count: 1, day: dayOf(date), at: answer.at }
  }
  if (!proof) return 0

  const right = answers.filter((answer) => answer.score >= 0.5)
  const days = new Set(right.map(({ at }) => dayOf(new Date(at)))).size
  const passed =
    Math.max(0, now.getTime() - (right[right.length - 1]?.at ?? 0)) / DAY_MS
  const memory = 0.4 + 0.6 * 0.5 ** (passed / (7 * (days + 1)))
  return (score / weight) ** 2 * (1 - 0.4 ** proof) * memory
}

/** 辨識、重組、拼寫三段進度（0–1）：通過的階段固定滿格，目前的階段是熟練度（通過前最多九成），還沒到的是 0。 */
export const familiarityOf = (
  { stage, answers = [] }: WordState,
  now = new Date(),
): number[] =>
  [1, 2, 3].map((i) =>
    i < stage
      ? 1
      : i === stage
        ? Math.min(estimate(answers, stage, now), 0.9)
        : 0,
  )

/** 這次答錯後，下一輪會不會換成較簡單的題目。 */
export const isEased = (before: WordState, after: WordState): boolean =>
  before.stage < 4 &&
  before.miss === 1 &&
  after.miss === 0 &&
  (after.stage < before.stage || after.count < before.count)

/** 從作答紀錄算出題庫裡每個單字的進度，key 為題號；沒學過、測驗也沒考過的不在裡面。 */
export function collectWordStates(
  history: readonly HistoryRecord[],
  subjectId: string,
): Map<string, WordState> {
  const states = new Map<string, WordState>()
  const records = history
    .filter((record) => record.subject?.id === subjectId)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
  for (const record of records) {
    const now = new Date(record.date)
    // 測驗（以及 v4.4 的隨手練、錯題複習）：記錄最近一次是不是答錯，並列入熟練度
    for (const { mode, results } of allSectionsOf(record)) {
      for (const result of results) {
        if (isUnanswered(result)) continue
        const state = states.get(result.questionId) ?? NEW_WORD
        states.set(result.questionId, {
          ...state,
          missed: !result.isCorrect,
          answers: [
            ...(state.answers ?? []),
            {
              stage: mode === 'pvqc_write' ? 3 : 1,
              score: Number(result.isCorrect),
              at: now.getTime(),
            },
          ],
        })
      }
    }
    for (const word of wordResultsOf(record)) {
      const state = states.get(word.questionId) ?? NEW_WORD
      states.set(word.questionId, {
        ...answerWord(
          // 沒有單字卡的紀錄（例如第一次學習的紀錄被刪除）一樣從辨識開始
          meetWord(state, word.card === 'known', now),
          word,
          now,
        ),
        answers: [
          ...(state.answers ?? []),
          {
            stage: stageOf(word.kind),
            score: scoreOf(word),
            at: now.getTime(),
          },
        ],
      })
    }
  }
  return states
}

/** 各階段的單字數，依 WORD_STAGES 的順序；題庫已刪除的單字不算。 */
export function countStages(
  words: readonly VocabularyQuestion[],
  states: ReadonlyMap<string, WordState>,
): number[] {
  const counts = WORD_STAGES.map(() => 0)
  for (const { id } of words) counts[states.get(id)?.stage ?? 0]++
  return counts
}

/** 這一輪要練的單字：先放需要複習的（最久沒練的在前），再依題庫順序補新單字；兩者都以測驗答錯的優先。 */
export function chooseWords(
  words: readonly VocabularyQuestion[],
  states: ReadonlyMap<string, WordState>,
  { limit, newLimit }: { limit: number; newLimit: number },
  now = new Date(),
): { review: VocabularyQuestion[]; fresh: VocabularyQuestion[] } {
  const stateOf = (word: VocabularyQuestion): WordState =>
    states.get(word.id) ?? NEW_WORD
  const missedFirst = (a: VocabularyQuestion, b: VocabularyQuestion): number =>
    Number(!!stateOf(b).missed) - Number(!!stateOf(a).missed)
  const review = words
    .filter((word) => isWordDue(stateOf(word), now))
    .sort((a, b) => {
      const [x, y] = [stateOf(a), stateOf(b)]
      return missedFirst(a, b) || x.seen - y.seen || y.stage - x.stage
    })
    .slice(0, limit)
  const fresh = words
    .filter((word) => stateOf(word).stage === 0)
    .sort(missedFirst)
    .slice(0, Math.min(newLimit, limit - review.length))
  return { review, fresh }
}

export type WordStep =
  | { kind: 'card'; words: VocabularyQuestion[]; index: number; total: number }
  | { kind: 'match' | 'hear'; words: VocabularyQuestion[] }
  | { kind: WordKind; words: VocabularyQuestion[] }

const RECOGNIZE: WordKind[] = ['read', 'listen', 'recall']

function kindFor(state: WordState, index: number): WordKind {
  if (state.stage >= 3) return state.count ? 'dict' : 'spell'
  if (state.stage === 2) return state.count ? 'build' : 'fill'
  // 辨識的三種題型輪流，避開上次出過的
  const kinds = RECOGNIZE.filter((kind) => kind !== state.last)
  return kinds[index % kinds.length]
}

/** 配對用的單字：最多 5 個，英文與中文都不重複，才只有一種配法。 */
function pickPairs(words: readonly VocabularyQuestion[]): VocabularyQuestion[] {
  const used = new Set<string>()
  const picked: VocabularyQuestion[] = []
  for (const word of words) {
    const keys = [`en:${word.english.toLowerCase()}`, `zh:${word.chinese}`]
    if (picked.length === 5 || keys.some((key) => used.has(key))) continue
    keys.forEach((key) => used.add(key))
    picked.push(word)
  }
  return picked
}

/** 安排一輪：新單字先看單字卡並馬上配對，接著每個單字考一次，相鄰兩題盡量不同題型。 */
export function planWords(
  { review, fresh }: ReturnType<typeof chooseWords>,
  states: ReadonlyMap<string, WordState>,
): WordStep[] {
  const steps: WordStep[] = fresh.map((word, i) => ({
    kind: 'card',
    words: [word],
    index: i + 1,
    total: fresh.length,
  }))
  const inStage = (stage: WordStage): VocabularyQuestion[] =>
    review.filter((word) => states.get(word.id)?.stage === stage)

  if (fresh.length) {
    const pairs = pickPairs([...fresh, ...inStage(1), ...inStage(2)])
    if (pairs.length > 2) steps.push({ kind: 'match', words: pairs })
  }

  let pool = [...shuffle(review), ...fresh].map((word, i) => ({
    kind: kindFor(states.get(word.id) ?? NEW_WORD, i),
    words: [word],
  }))
  const tests: WordStep[] = []
  while (pool.length) {
    const last = tests[tests.length - 1]?.kind
    const others = pool.filter((step) => step.kind !== last)
    const left = (kind: WordKind): number =>
      pool.filter((step) => step.kind === kind).length
    // 剩最多的題型先出，最後才不會連續好幾題一樣
    const next = (others.length ? others : pool).reduce((a, b) =>
      left(b.kind) > left(a.kind) ? b : a,
    )
    tests.push(next)
    pool = pool.filter((step) => step !== next)
  }

  const hear = pickPairs(
    shuffle(review).filter((word) => states.get(word.id)!.stage < 4),
  )
  if (hear.length === 5)
    tests.splice(tests.length >> 1, 0, { kind: 'hear', words: hear })
  return [...steps, ...tests]
}

/** 答錯後「再練一次」換成較簡單的題型。 */
export const EASIER: Record<WordKind, WordKind> = {
  read: 'listen',
  listen: 'read',
  recall: 'read',
  fill: 'recall',
  build: 'fill',
  spell: 'build',
  dict: 'build',
}

/** 選了「現在不做聽力題」後改出的題型。 */
export const withoutListening = <K extends WordStep['kind']>(kind: K) =>
  kind === 'listen'
    ? 'read'
    : kind === 'hear'
      ? 'match'
      : kind === 'dict'
        ? 'spell'
        : kind

/* ------------------------------ 字母方塊 ------------------------------ */

export interface Tile {
  text: string
  // 空白與符號固定顯示，不用填
  fixed: boolean
}

const LETTERS = /[\p{L}\p{N}]+/gu
const SYLLABLES =
  /[^aeiouy]*[aeiouy]+(?:[^aeiouy]*$|[^aeiouy](?=[^aeiouy]))?|[^aeiouy]+$/gi
// 方塊太少（一眼就看出來）或太多（手機放不下）時換一種切法
const MAX_LETTERS = 8
const MIN_CHUNKS = 3
const MAX_CHUNKS = 10

/** 把單字拆成方塊：短的用單一字母，長的用字母組，很長的片語用整個單字。 */
export function splitWord(english: string): Tile[] {
  const cut = (split: (run: string) => string[]): Tile[] => {
    const tiles: Tile[] = []
    let end = 0
    for (const match of english.matchAll(LETTERS)) {
      if (match.index > end)
        tiles.push({ text: english.slice(end, match.index), fixed: true })
      split(match[0]).forEach((text) => tiles.push({ text, fixed: false }))
      end = match.index + match[0].length
    }
    if (end < english.length)
      tiles.push({ text: english.slice(end), fixed: true })
    return tiles
  }
  const count = (tiles: Tile[]): number => tiles.filter((t) => !t.fixed).length

  const letters = cut((run) => [...run])
  if (count(letters) <= MAX_LETTERS) return letters
  const chunks = cut((run) => run.match(SYLLABLES) ?? [run])
  if (count(chunks) < MIN_CHUNKS)
    return count(letters) <= MAX_LETTERS + 4 ? letters : chunks
  const whole = cut((run) => [run])
  return count(chunks) > MAX_CHUNKS && count(whole) >= MIN_CHUNKS
    ? whole
    : chunks
}

export interface TilePuzzle {
  tiles: Tile[]
  // 要填的位置（tiles 的索引）
  gaps: number[]
  // 可以選的方塊（已打散，字母填空會混入用不到的）
  choices: string[]
}

const EXTRA_LETTERS = [...'abcdeghilmnoprstu']
const EXTRA_CHUNKS = ['tion', 'ment', 'er', 'ing', 'con', 'ter', 'pre', 'al']

/** 字母填空（fill）保留第一格並混入用不到的方塊；字母重組（build）全部打散。 */
export function buildPuzzle(
  english: string,
  kind: 'fill' | 'build',
): TilePuzzle {
  const tiles = splitWord(english)
  const open = tiles.flatMap((tile, i) => (tile.fixed ? [] : [i]))
  const gaps =
    kind === 'build' || open.length < 2
      ? open
      : shuffle(open.slice(1))
          .slice(0, Math.max(2, Math.round(open.length * 0.4)))
          .sort((a, b) => a - b)
  const need = gaps.map((i) => tiles[i].text)

  // 只有一兩格時沒得選，重組也混入用不到的
  const extraCount = kind === 'fill' || need.length < 3 ? 2 : 0
  const upper = english === english.toUpperCase()
  const single = open.every((i) => tiles[i].text.length === 1)
  const present = new Set(open.map((i) => tiles[i].text.toLowerCase()))
  const extra = shuffle(single ? EXTRA_LETTERS : EXTRA_CHUNKS)
    .filter((text) => !present.has(text))
    .slice(0, extraCount)
    .map((text) => (upper ? text.toUpperCase() : text))

  let choices = shuffle([...need, ...extra])
  // 不要一打散就是答案；像 aa 這種怎麼排都一樣的試幾次就好
  for (let i = 0; i < 10 && choices.join() === need.join(); i++)
    choices = shuffle(choices)
  return { tiles, gaps, choices }
}

/**
 * 把方塊拖到某一格。filled 是每一格放的方塊（null 為空格），choice 可以來自其他格或下方的方塊區。
 * insert（字母重組）：格子已有方塊時插入，其他方塊往旁邊讓；否則（字母填空，格子不相鄰）互換或取代。
 */
export function moveTile(
  filled: (number | null)[],
  choice: number,
  to: number,
  insert: boolean,
): (number | null)[] {
  const next = [...filled]
  const from = next.indexOf(choice)
  const taken = next[to] !== null
  // 從下方插入時，往右（沒有就往左）最近的空格擠過去
  let gap = from
  if (from < 0 && taken) {
    gap = next.indexOf(null, to)
    if (gap < 0) gap = next.lastIndexOf(null, to)
  }
  if (insert && taken && gap >= 0) {
    next.splice(gap, 1)
    next.splice(to, 0, choice)
    return next
  }
  if (from >= 0) next[from] = next[to]
  next[to] = choice
  return next
}

/* ------------------------------ 作答紀錄 ------------------------------ */

/** 一輪單字練習的紀錄。questionResults 留空，v4.4 以前的版本讀到時會略過逐題內容。 */
export function buildWordRecord(
  subject: SubjectConfig,
  words: WordResult[],
  startedAt: Date,
  now = new Date(),
): HistoryRecord {
  const totalCorrect = words.filter((word) => word.isCorrect).length
  return {
    id: `${now.getTime()}${Math.random().toString(36).slice(2, 6)}`,
    subject: {
      id: subject.id,
      name: subject.name,
      baseQuestionType: 'vocabulary',
    },
    recordType: 'standard',
    flowMode: 'practice',
    date: now,
    duration: now.getTime() - startedAt.getTime(),
    results: {
      totalCorrect,
      totalQuestions: words.length,
      overallCorrectRate: `${Math.round((totalCorrect / Math.max(words.length, 1)) * 100)}%`,
      questionResults: [],
      words,
    },
  }
}

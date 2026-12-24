import type { Question } from '@/types/questions'
import { shuffle } from './pick-questions'

// 語意上屬於「彙整前面選項」的尾部選項（如：以上皆是、以上皆非、以上都是、以上皆可、以上皆有、以上方式皆佳、上述皆是…）
// 洗牌時固定釘選在最後，維持原本的相對順序，避免洗到前面導致語意錯亂
const PINNED_TAIL_PATTERN = /^(以上|上述)[^，。,.]{0,6}(皆|都)/

/** 該選項是否為應釘選在尾部的彙整選項（如「以上皆是」「以上皆非」）。 */
export function isPinnedTailOption(option: string): boolean {
  return PINNED_TAIL_PATTERN.test(option.trim())
}

/** 該題是否可進行選項洗牌（單選／多選、未標記保留原順序、至少兩個可洗牌選項）。 */
export function isShuffleableChoiceQuestion(question: Question): boolean {
  if (question.type !== 'single_choice' && question.type !== 'multiple_choice')
    return false
  if (question.keepOptionOrder) return false
  if (question.options.length < 2) return false
  const movableCount = question.options.filter(
    (opt) => !isPinnedTailOption(opt),
  ).length
  return movableCount >= 2
}

/**
 * 檢查 optionOrder 是否與題目選項長度相符且為合法的 0..n-1 排列。
 * 歷史紀錄跨版本或資料不完整時，安全退回原順序 [0, 1, ..., n-1]。
 */
export function normalizeOptionOrder(
  optionCount: number,
  optionOrder?: readonly number[],
): number[] {
  const identity = Array.from({ length: optionCount }, (_, i) => i)
  if (!optionOrder || optionOrder.length !== optionCount) return identity
  const seen = new Set<number>()
  for (const idx of optionOrder) {
    if (
      !Number.isInteger(idx) ||
      idx < 0 ||
      idx >= optionCount ||
      seen.has(idx)
    ) {
      return identity
    }
    seen.add(idx)
  }
  return [...optionOrder]
}

/** 該排列是否確實改變了選項顯示順序（非 [0, 1, ..., n-1]）。 */
export function isShuffledOrder(optionOrder?: readonly number[]): boolean {
  if (!optionOrder) return false
  return optionOrder.some((origIdx, displayIdx) => origIdx !== displayIdx)
}

/**
 * 為題目產生選項顯示順序（每個元素為原 question.options 的索引）。
 * - 未啟用或題目不可洗牌時回傳 undefined（代表照原順序顯示）。
 * - 傳入 previousOrder（如「再練一次」）時，會保證洗出與上一輪不同的排列。
 */
export function buildOptionOrder(
  question: Question,
  enabled: boolean,
  previousOrder?: readonly number[],
): number[] | undefined {
  if (!enabled || !isShuffleableChoiceQuestion(question)) return undefined
  if (question.type !== 'single_choice' && question.type !== 'multiple_choice')
    return undefined

  const movable: number[] = []
  const pinnedTail: number[] = []
  question.options.forEach((opt, idx) => {
    if (isPinnedTailOption(opt)) pinnedTail.push(idx)
    else movable.push(idx)
  })

  if (movable.length < 2) return undefined

  const sameAs = (a: number[], b?: readonly number[]): boolean =>
    Boolean(b && a.length === b.length && a.every((v, i) => v === b[i]))

  let next = [...shuffle(movable), ...pinnedTail]
  if (previousOrder && sameAs(next, previousOrder)) {
    for (
      let attempt = 0;
      attempt < 5 && sameAs(next, previousOrder);
      attempt++
    ) {
      next = [...shuffle(movable), ...pinnedTail]
    }
    if (sameAs(next, previousOrder)) {
      ;[next[0], next[1]] = [next[1], next[0]]
    }
  }

  return next
}

/** 把原始選項索引轉成畫面顯示位置（0-based）；未洗牌或找不到時退回原索引。 */
export function toDisplayIndex(
  origIndex: number,
  optionOrder?: readonly number[],
): number {
  if (!optionOrder) return origIndex
  const displayIdx = optionOrder.indexOf(origIndex)
  return displayIdx >= 0 ? displayIdx : origIndex
}

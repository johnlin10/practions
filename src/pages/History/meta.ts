import type { HistoryRecord } from '@/types'
import { findSubject } from '@/data/subjects'
import { wordResultsOf } from '@/data/wrongQuestions'
import type { FlowMode } from '@/types/quiz-flows'

/** 練習的紀錄（錯題複習、隨手練）放在練習頁，其餘放在測驗頁。 */
export const isPracticeRecord = (flowMode?: FlowMode): boolean =>
  flowMode === 'review' || flowMode === 'practice'

/** 這種紀錄的列表網址；單筆紀錄在後面加上 `/紀錄 ID`。 */
export const historyPath = (flowMode?: FlowMode): string =>
  isPracticeRecord(flowMode) ? '/practice/history' : '/history'

/** 紀錄的流程（舊紀錄沒有 flowMode，依 recordType 推回） */
export const flowModeOf = (record: HistoryRecord): string =>
  record.flowMode || (record.recordType === 'pvqc' ? 'pvqc_custom' : 'standard')

export function recordModeLabel(record: HistoryRecord): string {
  const flowMode = flowModeOf(record)
  return flowMode === 'review'
    ? '錯題複習'
    : flowMode === 'practice'
      ? wordResultsOf(record).length > 0
        ? '單字練習'
        : '隨手練'
      : flowMode === 'pvqc_official'
        ? 'PVQC 官方'
        : flowMode === 'pvqc_custom'
          ? 'PVQC 自訂'
          : '標準'
}

/** 紀錄的題庫名稱：用 id 找目前題庫的名稱（改名後舊紀錄也跟著變），找不到才用紀錄裡存的 */
export const recordSubjectName = (record: HistoryRecord): string =>
  findSubject(record.subject?.id ?? '')?.name ||
  record.subject?.name ||
  '未知測驗'

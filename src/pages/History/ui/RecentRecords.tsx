import React from 'react'
import SlideLink from '@/components/SlideLink/SlideLink'
import { useHistoryReady, useHistoryStore } from '@/data/historyStore'
import { findSubject } from '@/data/subjects'
import { isPracticeRecord } from '../meta'
import HistoryItem from './HistoryItem'
import type { HistoryRecord } from '@/types'

const TREND_COUNT = 10
const RECENT_COUNT = 3

const rateOf = (record: HistoryRecord): number =>
  parseFloat(record.results?.overallCorrectRate || record.correctRate || '0') ||
  0

/**
 * [component] RecentRecords
 * 測驗頁、練習頁下方：這個題庫最近 3 筆紀錄與全部紀錄的連結；
 * 測驗另有最近幾次的正確率折線（練習的走勢在個人中心）
 */
function RecentRecords({
  subjectId,
  scope,
}: {
  subjectId: string
  scope: 'quiz' | 'practice'
}): React.ReactElement {
  const practice = scope === 'practice'
  const page = practice ? '/practice' : '/quiz'
  const list = practice ? '/practice/history' : '/history'
  const noun = practice ? '練習' : '測驗'
  const ready = useHistoryReady()
  // 新到舊
  const records = useHistoryStore()
    .filter(
      (record) =>
        isPracticeRecord(record.flowMode) === practice &&
        findSubject(record.subject?.id ?? '')?.id === subjectId,
    )
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())

  // 折線由舊到新
  const rates = practice
    ? []
    : records.slice(0, TREND_COUNT).map(rateOf).reverse()

  return (
    <div className="recent-area">
      {rates.length >= 2 && <Trend rates={rates} />}

      <div className="history-section history-day has-title recent-records">
        <h5>最近{noun}</h5>
        {records.length > 0 ? (
          records.slice(0, RECENT_COUNT).map((record) => (
            <div key={record.id} className="history-swipe">
              <HistoryItem
                record={record}
                to={`${list}/${record.id}`}
                from={page}
              />
            </div>
          ))
        ) : (
          <p className="recent-records-empty">
            {ready
              ? `完成${noun}後，紀錄會顯示在這裡。`
              : `正在載入${noun}紀錄…`}
          </p>
        )}
      </div>

      {records.length > 0 && (
        <SlideLink to={list} className="recent-records-link no-style">
          查看全部紀錄
          <span className="material-symbols-rounded" aria-hidden="true">
            chevron_right
          </span>
        </SlideLink>
      )}
    </div>
  )
}

/** 正確率折線：只標最近一次與跟上一次比；平均、最高等統計放在個人中心 */
function Trend({ rates }: { rates: number[] }): React.ReactElement {
  const last = Math.round(rates[rates.length - 1])
  const delta = last - Math.round(rates[rates.length - 2])
  const points = rates
    .map(
      (rate, i) => `${(i / (rates.length - 1)) * 136 + 2},${38 - rate * 0.36}`,
    )
    .join(' ')
  return (
    <div className="recent-trend has-title">
      <h5>最近 {rates.length} 次正確率</h5>
      <p className="recent-trend-last">
        <span>最近一次</span>
        <strong>{last}%</strong>
        <small className={delta > 0 ? 'up' : delta < 0 ? 'down' : undefined}>
          {delta === 0
            ? '與上次相同'
            : `比上次 ${delta > 0 ? '+' : ''}${delta}%`}
        </small>
      </p>
      <svg
        viewBox="0 0 140 40"
        preserveAspectRatio="none"
        role="img"
        aria-label={`每次的正確率：${rates.map(Math.round).join('%、')}%`}
      >
        <polyline points={points} vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  )
}

export default RecentRecords

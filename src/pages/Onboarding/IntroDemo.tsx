import React, { useEffect, useState } from 'react'

export type DemoKind = 'quiz' | 'practice' | 'bank' | 'sync'

interface DemoQuestion {
  q: string
  options: string[]
  pick: number
  answer: number
}

// 每題三步：看題 → 按下選項 → 放開（測驗只標選取；練習直接標對錯），再換下一題
const STEPS_PER_QUESTION = 3
const STEP_MS = [1100, 250, 1700]

// 減少動態效果時停在第一題作答後
function useDemoStep(total: number, ms: number[] = STEP_MS): number {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const [step, setStep] = useState(reduce ? STEPS_PER_QUESTION - 1 : 0)
  useEffect(() => {
    if (reduce) return
    const id = setTimeout(
      () => setStep((s) => (s + 1) % total),
      ms[step % STEPS_PER_QUESTION],
    )
    return () => clearTimeout(id)
  }, [reduce, step, total, ms])
  return step
}

// 登入示意：每輪三步，作答紀錄逐輪 +1
const SYNC_ROUNDS = 5
const SYNC_MS = [1400, 900, 1800]

const SAMPLE: Record<
  'standard' | 'vocabulary',
  { quiz: DemoQuestion[]; practice: DemoQuestion[]; bank: string[][] }
> = {
  standard: {
    quiz: [
      {
        q: '企業導入 ERP 系統最主要的目的為何？',
        options: [
          '降低網路速度',
          '整合內部資源與流程',
          '只用於會計作帳',
          '取代紙本合約',
        ],
        pick: 1,
        answer: 1,
      },
      {
        q: 'MRP 的中文名稱為何？',
        options: ['客戶關係管理', '供應鏈管理', '物料需求規劃', '人力資源管理'],
        pick: 0,
        answer: 2,
      },
    ],
    practice: [
      {
        q: '下列何者屬於 ERP 的核心模組？',
        options: ['財務會計', '影片剪輯', '遊戲設計', '社群經營'],
        pick: 2,
        answer: 0,
      },
      {
        q: 'MRP 的中文名稱為何？',
        options: ['客戶關係管理', '供應鏈管理', '物料需求規劃', '人力資源管理'],
        pick: 2,
        answer: 2,
      },
    ],
    bank: [
      ['企業導入 ERP 系統最主要的目的為何？', 'B. 整合內部資源與流程'],
      ['下列何者屬於 ERP 的核心模組？', 'A. 財務會計'],
      ['MRP 的中文名稱為何？', 'C. 物料需求規劃'],
    ],
  },
  vocabulary: {
    quiz: [
      {
        q: '選出 algorithm 的中文意思',
        options: ['演算法', '頻寬', '介面', '加密'],
        pick: 0,
        answer: 0,
      },
      {
        q: '選出 stream 的中文意思',
        options: ['伺服器', '串流', '解析度', '門檻'],
        pick: 2,
        answer: 1,
      },
    ],
    practice: [
      {
        q: '選出 threshold 的中文意思',
        options: ['門檻；閾值', '串流', '解析度', '伺服器'],
        pick: 1,
        answer: 0,
      },
      {
        q: '選出 algorithm 的中文意思',
        options: ['頻寬', '演算法', '介面', '加密'],
        pick: 1,
        answer: 1,
      },
    ],
    bank: [
      ['algorithm', '(n)演算法'],
      ['heuristic', '(adj)啟發式的'],
      ['threshold', '(n)門檻；閾值'],
      ['stream', '(n)串流'],
    ],
  },
}

/**
 * [component] IntroDemo
 * 新手引導功能介紹的示意畫面：
 * - 測驗：限時、作答時只標選取不公布對錯，接著換下一題
 * - 練習：選完立刻標出對錯，答錯收進錯題複習
 * - 題庫：搜尋並瀏覽所有題目與答案
 */
function IntroDemo({
  kind,
  vocabulary,
}: {
  kind: DemoKind
  vocabulary: boolean
}): React.ReactElement {
  const data = vocabulary ? SAMPLE.vocabulary : SAMPLE.standard
  const questions = kind === 'practice' ? data.practice : data.quiz
  const step = useDemoStep(
    kind === 'sync'
      ? SYNC_ROUNDS * STEPS_PER_QUESTION
      : questions.length * STEPS_PER_QUESTION,
    kind === 'sync' ? SYNC_MS : STEP_MS,
  )

  // 登入：資料存在帳號裡，每次作答完自動備份（作答紀錄 +1 → 同步中 → 已備份）
  if (kind === 'sync') {
    const round = Math.floor(step / STEPS_PER_QUESTION)
    const phase = step % STEPS_PER_QUESTION // 0 已備份、1 剛作答完同步中、2 已備份
    const syncing = phase === 1
    const records = 128 + round + (phase >= 1 ? 1 : 0)
    const rows = [
      ['library_books', '我的題庫', '3 個', false],
      ['history', '作答紀錄', `${records} 筆`, syncing],
      ['replay', '待複習錯題', '89 題', false],
    ] as const
    return (
      <div className="intro-demo" aria-hidden="true">
        <div className="intro-demo-head intro-demo-account">
          <span>
            <span className="material-symbols-rounded fill">
              account_circle
            </span>
            我的帳號
          </span>
          <span className="intro-demo-sync">
            <span className="material-symbols-outlined">
              {syncing ? 'sync' : 'check'}
            </span>
            {syncing ? '同步中' : '已同步'}
          </span>
        </div>
        <ul className="intro-demo-records">
          {rows.map(([icon, label, value, busy]) => (
            <li key={label}>
              <span className="material-symbols-rounded">{icon}</span>
              {label}
              <strong>{value}</strong>
              <span
                className={`material-symbols-rounded intro-demo-cloud${
                  busy ? ' busy' : ''
                }`}
              >
                {busy ? 'cloud_sync' : 'cloud_done'}
              </span>
            </li>
          ))}
        </ul>
      </div>
    )
  }

  if (kind === 'bank') {
    return (
      <div className="intro-demo" aria-hidden="true">
        <div className="intro-demo-search">
          <span className="material-symbols-rounded">search</span>
          {vocabulary ? '搜尋英文或中文單字' : '搜尋題目、選項'}
        </div>
        <ul className={`intro-demo-bank${vocabulary ? ' vocabulary' : ''}`}>
          {data.bank.map(([a, b]) => (
            <li key={a}>
              {vocabulary && (
                <span className="material-symbols-rounded">volume_up</span>
              )}
              <strong>{a}</strong>
              <span>{b}</span>
            </li>
          ))}
        </ul>
      </div>
    )
  }

  const index = Math.floor(step / STEPS_PER_QUESTION)
  const phase = step % STEPS_PER_QUESTION // 0 看題、1 按下、2 放開
  const { q, options, pick, answer } = questions[index]
  const revealed = kind === 'practice' && phase === 2
  const correct = pick === answer

  const optionClass = (i: number): string => {
    if (phase === 0 || (i !== pick && !(revealed && i === answer))) return ''
    if (phase === 1) return 'pressed'
    if (!revealed) return 'selected'
    return i === answer ? 'correct' : 'wrong'
  }

  return (
    <div className="intro-demo" aria-hidden="true">
      {kind === 'quiz' && (
        <>
          <div className="intro-demo-head">
            <span>第 {12 + index} / 50 題</span>
            <span className="intro-demo-timer">
              <span className="material-symbols-rounded">timer</span>
              42:{String(18 - step).padStart(2, '0')}
            </span>
          </div>
          <div className="intro-demo-progress">
            <span style={{ width: `${((12 + index) / 50) * 100}%` }} />
          </div>
        </>
      )}
      {/* key 換題時重新淡入 */}
      <div key={index} className="intro-demo-body">
        <p className="intro-demo-question">{q}</p>
        <div className="intro-demo-options">
          {options.map((text, i) => (
            <button
              key={text}
              type="button"
              tabIndex={-1}
              className={optionClass(i)}
            >
              <span className="option-letter">
                {String.fromCharCode(65 + i)}
              </span>
              {text}
            </button>
          ))}
        </div>
      </div>
      {kind === 'practice' && (
        <div
          className={`intro-demo-feedback${revealed ? ' show' : ''}${
            correct ? ' correct' : ''
          }`}
        >
          <span className="material-symbols-rounded fill">
            {correct ? 'check_circle' : 'cancel'}
          </span>
          {correct ? '答對了！' : '答錯了，已收進錯題複習'}
        </div>
      )}
    </div>
  )
}

export default IntroDemo

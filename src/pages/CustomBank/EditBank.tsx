import React, { useEffect, useRef, useState } from 'react'
import { useLocation, useParams } from 'react-router-dom'
import SegmentedControl from '@/components/SegmentedControl/SegmentedControl'
import SubjectNotFound from '@/components/SubjectNotFound/SubjectNotFound'
import { useCustomBanks } from '@/data/customBankStore'
import {
  archiveSubject,
  deleteCustomSubject,
  useEnrollment,
} from '@/data/enrollmentStore'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import { useSwipeToClose } from '@/hooks/useSwipeToClose'
import {
  getSearchPlaceholder,
  matchesSearch,
} from '@/pages/Bank/utils/bankHelpers'
import {
  CUSTOM_BANK_LIMITS,
  isPlayable,
  type CustomBank,
} from '@/schemas/custom-bank'
import type { VocabularyQuestion } from '@/types/questions'
import { saveFile } from '@/utils/backup'
import { showAlert, showConfirm } from '@/utils/dialog'
import InfoModal from './InfoModal'
import WordModal from './WordModal'
import { bankToCsv } from './table'
import { describeAnswer } from './utils'
import '../MySubjects/MySubjects.scss'
import './CustomBank.scss'

type Tab = 'questions' | 'settings'

// 打開這頁的頁面（我的題庫、題庫），關閉後回去。
// 存在模組裡：進入編輯題目再回來時，網址的 state 已經不同，仍記得最初從哪裡打開
let openedFrom: string | undefined

/**
 * [page] EditBank
 * 編輯自訂題庫：題目（或單字）列表與題庫設定
 */
function EditBank(): React.ReactElement {
  const { bankId = '' } = useParams()
  const slideTo = useSlideNavigate()
  const pageRef = useRef<HTMLDivElement>(null)
  const from = (useLocation().state as { from?: string } | null)?.from
  useEffect(() => {
    if (from) openedFrom = from
  }, [from])

  const enrolled = useEnrollment().enrolled.includes(bankId)
  const live = useCustomBanks().get(bankId)
  // 刪除後、離開這頁前仍顯示原本的內容，不會閃過「找不到這個題庫」
  const [deleted, setDeleted] = useState<CustomBank>()
  const bank = live ?? deleted

  const [tab, setTab] = useState<Tab>('questions')
  const [searchTerm, setSearchTerm] = useState('')
  // key 每次開啟都不同，彈窗內容從頭開始；關閉時只改 open，保留內容播放關閉動畫
  const [wordModal, setWordModal] = useState<{
    key: number
    open: boolean
    word?: VocabularyQuestion
  }>({ key: 0, open: false })
  const [infoModal, setInfoModal] = useState<{
    key: number
    open: boolean
    field: 'name' | 'description'
  }>({ key: 0, open: false, field: 'name' })

  const close = (): void => slideTo(from ?? openedFrom ?? '/subjects', 'down')
  useSwipeToClose(pageRef, close)

  if (!bank) return <SubjectNotFound subjectId={bankId} />

  const isVocabulary = bank.kind === 'vocabulary'
  const noun = isVocabulary ? '單字' : '題目'
  const count = bank.questions.length
  const full = count >= CUSTOM_BANK_LIMITS.questions
  const path = `/subjects/${bankId}`
  const shown = bank.questions.filter((q) => matchesSearch(q, searchTerm))

  const openWord = (word?: VocabularyQuestion): void =>
    setWordModal(({ key }) => ({ key: key + 1, open: true, word }))
  const openInfo = (field: 'name' | 'description'): void =>
    setInfoModal(({ key }) => ({ key: key + 1, open: true, field }))

  const exportFile = (): Promise<void> =>
    saveFile(
      new File(
        [bankToCsv(bank)],
        // 檔名不能使用的符號
        `${bank.name.replace(/[\\/:*?"<>|]/g, '-')}.csv`,
        { type: 'text/csv' },
      ),
    )

  const archive = async (): Promise<void> => {
    const ok = await showConfirm(
      `封存「${bank.name}」會將它從我的題庫移出，題目與作答紀錄都會保留，可以從探索題庫重新加入。`,
      { title: '要封存這個題庫嗎？', confirmText: '封存' },
    )
    if (!ok) return
    archiveSubject(bankId)
    slideTo('/subjects', 'down')
  }

  const remove = async (): Promise<void> => {
    const ok = await showConfirm(
      `「${bank.name}」${count > 0 ? `的 ${count} ${isVocabulary ? '個單字' : '題'}` : ''}會從這台裝置刪除，無法復原。測驗與練習紀錄仍會保留。${count > 0 ? `如需保留${noun}，請先匯出。` : ''}`,
      { title: '要刪除這個題庫嗎？', confirmText: '刪除', danger: true },
    )
    if (!ok) return
    setDeleted(bank)
    try {
      await deleteCustomSubject(bankId)
      slideTo('/subjects', 'down', { replace: true })
    } catch (error) {
      console.error('[EditBank] 刪除題庫失敗：', error)
      setDeleted(undefined)
      void showAlert('題庫沒有刪除，請再試一次。', { title: '無法刪除' })
    }
  }

  return (
    <div className="page my-subjects-page custom-bank-page" ref={pageRef}>
      <button
        type="button"
        className="close-btn"
        aria-label="關閉"
        onClick={close}
      >
        <span className="material-symbols-rounded" aria-hidden="true">
          close
        </span>
      </button>
      <div className="page-container">
        <h1>{bank.name}</h1>
        <div className="custom-bank-status">
          <span className="material-symbols-rounded" aria-hidden="true">
            smartphone
          </span>
          <span>只儲存在這台裝置</span>
        </div>
        <SegmentedControl
          className="my-subjects-switch"
          size="lg"
          label="切換編輯內容"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'questions', label: `${noun} (${count})` },
            { value: 'settings', label: '設定' },
          ]}
        />

        {tab === 'settings' ? (
          <div className="custom-bank-section">
            <section className="custom-bank-group has-title">
              <h5>題庫資料</h5>
              <button
                type="button"
                className="custom-bank-row"
                onClick={() => openInfo('name')}
              >
                <span className="custom-bank-row-main">
                  <strong>名稱</strong>
                </span>
                <span className="custom-bank-meta value">{bank.name}</span>
                <span
                  className="material-symbols-rounded custom-bank-icon"
                  aria-hidden="true"
                >
                  chevron_right
                </span>
              </button>
              <button
                type="button"
                className="custom-bank-row"
                onClick={() => openInfo('description')}
              >
                <span className="custom-bank-row-main">
                  <strong>說明</strong>
                </span>
                <span className="custom-bank-meta value">
                  {bank.description || '未填寫'}
                </span>
                <span
                  className="material-symbols-rounded custom-bank-icon"
                  aria-hidden="true"
                >
                  chevron_right
                </span>
              </button>
              <div className="custom-bank-row">
                <span className="custom-bank-row-main">
                  <strong>種類</strong>
                </span>
                <span className="custom-bank-meta">{noun}</span>
              </div>
            </section>
            {count > 0 && (
              <>
                <section className="custom-bank-group has-title">
                  <h5>檔案</h5>
                  <button
                    type="button"
                    className="custom-bank-row"
                    onClick={() => void exportFile()}
                  >
                    <span className="custom-bank-row-main">
                      <strong>匯出{noun}</strong>
                      <span className="custom-bank-meta">
                        儲存為 CSV 檔案，可用試算表開啟
                      </span>
                    </span>
                    <span
                      className="material-symbols-rounded custom-bank-icon"
                      aria-hidden="true"
                    >
                      download
                    </span>
                  </button>
                </section>
                <p className="custom-bank-note">
                  檔案包含題目 ID。修改內容後重新匯入，會更新原本的{noun}
                  ，不會重複新增。
                </p>
              </>
            )}
            <section className="custom-bank-group has-title">
              <h5>管理</h5>
              {enrolled && (
                <button
                  type="button"
                  className="custom-bank-row"
                  onClick={() => void archive()}
                >
                  <span className="custom-bank-row-main">
                    <strong>封存題庫</strong>
                    <span className="custom-bank-meta">
                      從我的題庫移除，保留題目與作答紀錄
                    </span>
                  </span>
                </button>
              )}
              <button
                type="button"
                className="custom-bank-row danger"
                onClick={() => void remove()}
              >
                <span className="custom-bank-row-main">
                  <strong>刪除題庫</strong>
                </span>
              </button>
            </section>
          </div>
        ) : count === 0 ? (
          <div className="custom-bank-section">
            <div className="custom-bank-empty">
              <p>尚未新增{noun}。</p>
              <p>
                可以逐{isVocabulary ? '個' : '題'}新增，或從試算表一次匯入。
              </p>
              {isVocabulary && (
                <p>
                  新增至少 {CUSTOM_BANK_LIMITS.minWords}{' '}
                  個不同的單字後，就能開始練習。
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="custom-bank-section compact">
            <input
              type="text"
              className="custom-bank-input"
              aria-label={`搜尋${noun}`}
              placeholder={getSearchPlaceholder(
                isVocabulary ? 'vocabulary' : 'single_choice',
              )}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            {shown.length === 0 ? (
              <p className="custom-bank-note">沒有符合的{noun}。</p>
            ) : (
              <div className="custom-bank-group">
                {shown.map((question) => (
                  <button
                    key={question.id}
                    type="button"
                    className="custom-bank-row"
                    onClick={() =>
                      question.type === 'vocabulary'
                        ? openWord(question)
                        : slideTo(`${path}/${question.id}`, 'up')
                    }
                  >
                    {question.type !== 'vocabulary' && (
                      <span className="custom-bank-number">#{question.id}</span>
                    )}
                    <span className="custom-bank-row-main">
                      <span
                        className={`custom-bank-text${isVocabulary ? ' word' : ''}`}
                      >
                        {question.type === 'vocabulary'
                          ? question.english
                          : question.question}
                      </span>
                      <span className="custom-bank-meta">
                        {describeAnswer(question)}
                      </span>
                    </span>
                    <span
                      className="material-symbols-rounded custom-bank-icon"
                      aria-hidden="true"
                    >
                      chevron_right
                    </span>
                  </button>
                ))}
              </div>
            )}
            {isVocabulary && (
              <p className="custom-bank-note">
                {isPlayable(bank)
                  ? '發音使用裝置內建語音。'
                  : `至少需要 ${CUSTOM_BANK_LIMITS.minWords} 個不同的單字才能開始練習。`}
              </p>
            )}
          </div>
        )}
      </div>

      {tab === 'questions' && (
        <div className="custom-bank-dock">
          <button type="button" onClick={() => slideTo(`${path}/import`, 'up')}>
            <span className="material-symbols-rounded" aria-hidden="true">
              upload_file
            </span>
            匯入
          </button>
          <button
            type="button"
            className="primary"
            disabled={full}
            onClick={() =>
              isVocabulary ? openWord() : slideTo(`${path}/new`, 'up')
            }
          >
            {!full && (
              <span className="material-symbols-rounded" aria-hidden="true">
                add
              </span>
            )}
            {full ? `已達 ${count.toLocaleString()} 題上限` : `新增${noun}`}
          </button>
        </div>
      )}

      {isVocabulary && (
        <WordModal
          key={`word-${wordModal.key}`}
          bankId={bankId}
          open={wordModal.open}
          word={wordModal.word}
          onClose={() => setWordModal((prev) => ({ ...prev, open: false }))}
        />
      )}
      <InfoModal
        key={`info-${infoModal.key}`}
        bank={bank}
        field={infoModal.field}
        open={infoModal.open}
        onClose={() => setInfoModal((prev) => ({ ...prev, open: false }))}
      />
    </div>
  )
}

export default EditBank

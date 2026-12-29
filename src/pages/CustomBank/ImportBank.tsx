import React, { useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import Modal from '@/components/Modal/Modal'
import SegmentedControl from '@/components/SegmentedControl/SegmentedControl'
import SubjectNotFound from '@/components/SubjectNotFound/SubjectNotFound'
import { useCustomBanks } from '@/data/customBankStore'
import { useBankSync } from '@/data/customBankSync'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import { useSwipeToClose } from '@/hooks/useSwipeToClose'
import { CUSTOM_BANK_LIMITS, type CustomBank } from '@/schemas/custom-bank'
import type { Question } from '@/types/questions'
import { saveFile } from '@/utils/backup'
import { listCategories } from '@/utils/categories'
import { showAlert, showConfirm } from '@/utils/dialog'
import Field from './Field'
import FixRowModal from './FixRowModal'
import OfflineNote from './OfflineNote'
import {
  applyRows,
  decodeText,
  ImportError,
  readRows,
  sortRows,
  templateCsv,
  type ImportRow,
} from './table'
import {
  confirmDiscard,
  describeAnswer,
  saveBank,
  useUnsavedGuard,
} from './utils'
import '../MySubjects/MySubjects.scss'
import './CustomBank.scss'

type Source = 'paste' | 'file'

interface Preview {
  // 內容的來源，顯示在標題下方
  source: string
  rows: ImportRow[]
  // 讀到的列數；按「略過」的列會從 rows 移除
  total: number
  ignored: string[]
  // 已經修正或略過過
  touched: boolean
}

// 2,000 題、每題 1,000 字的檔案約 6 MB
const MAX_FILE_SIZE = 10 * 1024 * 1024

// 可匯入的題目先顯示幾題
const COLLAPSED_COUNT = 3

const CATEGORY_COLUMN = `選填，最多 ${CUSTOM_BANK_LIMITS.category} 字。整欄省略時，更新的內容會保留原本的分類。`

const COLUMNS: Record<CustomBank['kind'], [string, string][]> = {
  questions: [
    ['題型', '單選、多選或是非。留空時依選項與答案判斷。'],
    ['題目', '必填。'],
    [
      '選項A 至 選項F',
      `單選與多選至少填 ${CUSTOM_BANK_LIMITS.minOptions} 個，是非題留空。`,
    ],
    ['正確答案', '單選填 B，多選填 ABD，是非填 O 或 X。'],
    ['分類', CATEGORY_COLUMN],
    ['題目ID', '匯出時自動填入，用來更新原本的題目。新題目留空。'],
  ],
  vocabulary: [
    ['英文', '必填，單字或片語。'],
    ['中文', '必填。'],
    ['分類', CATEGORY_COLUMN],
    ['題目ID', '匯出時自動填入，用來更新原本的單字。新單字留空。'],
  ],
}

/**
 * [page] ImportBank
 * 匯入題目：貼上試算表內容或選擇 CSV 檔案，確認內容後加入題庫
 */
function ImportBank(): React.ReactElement {
  const { bankId = '' } = useParams()
  const bank = useCustomBanks().get(bankId)
  return bank ? (
    <Importer bank={bank} />
  ) : (
    <SubjectNotFound subjectId={bankId} />
  )
}

function Importer({ bank }: { bank: CustomBank }): React.ReactElement {
  const slideTo = useSlideNavigate()
  const pageRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [source, setSource] = useState<Source>('paste')
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<Preview>()
  const [showAll, setShowAll] = useState(false)
  const [columnsOpen, setColumnsOpen] = useState(false)
  // key 每次開啟都不同，彈窗內容從頭開始；關閉時只改 open，保留內容播放關閉動畫
  const [fix, setFix] = useState<{
    key: number
    open: boolean
    row?: ImportRow
  }>({ key: 0, open: false })
  const [saving, setSaving] = useState(false)
  const confirmLeave = useUnsavedGuard(
    !saving && (preview !== undefined || text.trim() !== ''),
  )

  const isVocabulary = bank.kind === 'vocabulary'
  const noun = isVocabulary ? '單字' : '題目'
  const unit = isVocabulary ? '個單字' : '題'

  const leave = (): void => slideTo(`/subjects/${bank.id}`, 'down')

  // 確認畫面先回到輸入內容，再按一次才離開
  const close = async (): Promise<void> => {
    if (!preview) {
      if (await confirmLeave()) leave()
    } else if (!preview.touched || (await confirmDiscard())) {
      setPreview(undefined)
      window.scrollTo({ top: 0 })
    }
  }
  useSwipeToClose(
    pageRef,
    () => void close(),
    !saving,
    preview !== undefined || text.trim() !== '',
  )

  /** 檢查內容並進入確認畫面；整份無法讀取時回傳原因。 */
  const check = (content: string, from: string): string => {
    try {
      const { rows, ignored } = readRows(content, bank)
      setPreview({
        source: from,
        rows,
        total: rows.length,
        ignored,
        touched: false,
      })
      setShowAll(false)
      window.scrollTo({ top: 0 })
      return ''
    } catch (e) {
      if (e instanceof ImportError) return e.message
      console.error('[ImportBank] 讀取內容失敗：', e)
      return '無法讀取這份內容，請確認格式後再試一次。'
    }
  }

  const openFile = async (file: File): Promise<void> => {
    const fail = (message: string): void =>
      void showAlert(message, { title: '無法讀取檔案' })
    if (file.size > MAX_FILE_SIZE)
      return fail('檔案超過 10 MB，請分成多個檔案匯入。')
    let buffer: ArrayBuffer
    try {
      buffer = await file.arrayBuffer()
    } catch (e) {
      console.error('[ImportBank] 讀取檔案失敗：', e)
      return fail('檔案讀取失敗，請再試一次。')
    }
    // 試算表檔案的開頭：.xlsx、.numbers、.ods 是 ZIP（PK），.xls 是 D0 CF
    const [a, b] = new Uint8Array(buffer)
    if ((a === 0x50 && b === 0x4b) || (a === 0xd0 && b === 0xcf)) {
      const paste = await showConfirm(
        '目前支援 CSV 檔案。可以改用以下任一方式：\n\n1. 在試算表中選取並複製內容，再使用「貼上」。\n2. 在試算表中另存為 CSV，再選擇檔案。',
        { title: '無法讀取試算表檔案', confirmText: '改用貼上' },
      )
      if (paste) setSource('paste')
      return
    }
    const message = check(decodeText(buffer), `「${file.name}」`)
    if (message) fail(message)
  }

  const replaceRow = (row: ImportRow, next?: ImportRow): void => {
    setPreview(
      (prev) =>
        prev && {
          ...prev,
          touched: true,
          rows: prev.rows.flatMap((r) =>
            r.line === row.line ? (next ? [next] : []) : [r],
          ),
        },
    )
    setFix((prev) => ({ ...prev, open: false }))
  }

  const save = async (): Promise<void> => {
    if (!preview) return
    setSaving(true)
    // 以儲存當下的題庫為準，跟畫面上的數字分開計算
    let result = sortRows(preview.rows, bank.questions)
    const updated = await saveBank(bank.id, ({ questions }) => {
      result = sortRows(preview.rows, questions)
      return { questions: applyRows(preview.rows, questions) }
    })
    if (!updated) {
      setSaving(false)
      return
    }
    const { added, updated: changed, same } = result
    const skipped =
      preview.total - preview.rows.filter((r) => r.question).length
    leave()
    void showAlert(
      [
        [
          added.length > 0 && `已新增 ${added.length} ${unit}`,
          changed.length > 0 && `已更新 ${changed.length} ${unit}`,
        ]
          .filter(Boolean)
          .join('，') + '。',
        same > 0 && `${same} ${unit}的內容相同，沒有重複加入。`,
        skipped > 0 && `${skipped} ${unit}未修正，沒有匯入。`,
      ]
        .filter(Boolean)
        .join('\n'),
      { title: '匯入完成' },
    )
  }

  return (
    <div className="page my-subjects-page custom-bank-page" ref={pageRef}>
      <button
        type="button"
        className="close-btn"
        aria-label={preview ? '返回' : '關閉'}
        onClick={() => void close()}
      >
        <span className="material-symbols-rounded" aria-hidden="true">
          close
        </span>
      </button>
      {preview ? (
        <PreviewContent
          bank={bank}
          preview={preview}
          noun={noun}
          unit={unit}
          showAll={showAll}
          saving={saving}
          onShowAll={() => setShowAll(true)}
          onFix={(row) =>
            setFix(({ key }) => ({ key: key + 1, open: true, row }))
          }
          onSave={() => void save()}
        />
      ) : (
        <>
          <div className="page-container">
            <h1>匯入{noun}</h1>
            <SegmentedControl
              className="my-subjects-switch"
              size="lg"
              label="匯入方式"
              value={source}
              onChange={setSource}
              options={[
                { value: 'paste', label: '貼上' },
                { value: 'file', label: '選擇檔案' },
              ]}
            />
            <div className="custom-bank-section">
              {source === 'paste' ? (
                <Field label="試算表內容" error={error || undefined}>
                  <textarea
                    className="custom-bank-textarea paste"
                    aria-label="試算表內容"
                    placeholder="在試算表依範本填好內容，連同標題列一起複製後貼到這裡。"
                    spellCheck={false}
                    autoCapitalize="none"
                    value={text}
                    onChange={(e) => {
                      setText(e.target.value)
                      setError('')
                    }}
                  />
                </Field>
              ) : (
                <>
                  <div className="custom-bank-empty file">
                    <span
                      className="material-symbols-rounded"
                      aria-hidden="true"
                    >
                      upload_file
                    </span>
                    <p>支援 CSV 檔案</p>
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                    >
                      選擇檔案
                    </button>
                  </div>
                  {/* 不限制檔案類型：選到試算表檔案時才能說明如何處理 */}
                  <input
                    ref={fileRef}
                    type="file"
                    hidden
                    onChange={(e) => {
                      const [file] = e.target.files ?? []
                      // 清掉選擇，修改檔案後可以再選同一個
                      e.target.value = ''
                      if (file) void openFile(file)
                    }}
                  />
                  <p className="custom-bank-note">
                    Excel 檔案（.xlsx）請複製內容後改用「貼上」，或另存為 CSV
                    再選擇。
                  </p>
                </>
              )}
              <section className="custom-bank-group has-title">
                <h5>範本</h5>
                <button
                  type="button"
                  className="custom-bank-row"
                  onClick={() =>
                    void saveFile(
                      new File(
                        [templateCsv(bank.kind)],
                        `Practions ${noun}範本.csv`,
                        { type: 'text/csv' },
                      ),
                    )
                  }
                >
                  <span className="custom-bank-row-main">
                    <strong>下載範本</strong>
                    <span className="custom-bank-meta">
                      CSV 檔案，標示「（範例）」的列不會匯入
                    </span>
                  </span>
                  <span
                    className="material-symbols-rounded custom-bank-icon"
                    aria-hidden="true"
                  >
                    download
                  </span>
                </button>
                <button
                  type="button"
                  className="custom-bank-row"
                  onClick={() => setColumnsOpen(true)}
                >
                  <span className="custom-bank-row-main">
                    <strong>欄位說明</strong>
                    <span className="custom-bank-meta">
                      {isVocabulary
                        ? '英文、中文、分類'
                        : '題型、題目、選項A 至 選項F、正確答案、分類'}
                    </span>
                  </span>
                  <span
                    className="material-symbols-rounded custom-bank-icon"
                    aria-hidden="true"
                  >
                    chevron_right
                  </span>
                </button>
              </section>
            </div>
          </div>
          {source === 'paste' && (
            <div className="custom-bank-dock">
              <button
                type="button"
                className="primary"
                disabled={!text.trim()}
                onClick={() => setError(check(text, '貼上的內容'))}
              >
                檢查內容
              </button>
            </div>
          )}
        </>
      )}

      <Modal
        open={columnsOpen}
        onClose={() => setColumnsOpen(false)}
        title="欄位說明"
        actions={
          <button type="button" onClick={() => setColumnsOpen(false)}>
            關閉
          </button>
        }
      >
        <dl className="custom-bank-columns">
          {COLUMNS[bank.kind].map(([name, description]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{description}</dd>
            </div>
          ))}
        </dl>
      </Modal>
      {fix.row && (
        <FixRowModal
          key={fix.key}
          open={fix.open}
          row={fix.row}
          categories={listCategories(bank.questions)}
          onClose={() => setFix((prev) => ({ ...prev, open: false }))}
          onApply={(next) => replaceRow(fix.row!, next)}
          onSkip={() => replaceRow(fix.row!)}
        />
      )}
    </div>
  )
}

const rowTitle = (question?: Question, row?: ImportRow): string => {
  if (question)
    return question.type === 'vocabulary' ? question.english : question.question
  return (
    row?.form?.question ||
    row?.word?.english ||
    row?.word?.chinese ||
    (row?.word ? '（沒有英文）' : '（沒有題目）')
  )
}

interface PreviewContentProps {
  bank: CustomBank
  preview: Preview
  noun: string
  unit: string
  showAll: boolean
  saving: boolean
  onShowAll: () => void
  onFix: (row: ImportRow) => void
  onSave: () => void
}

/** 確認匯入內容：數量、待修正的列與可匯入的題目 */
function PreviewContent({
  bank,
  preview,
  noun,
  unit,
  showAll,
  saving,
  onShowAll,
  onFix,
  onSave,
}: PreviewContentProps): React.ReactElement {
  const invalid = preview.rows.filter((row) => !row.question)
  const { added, updated, same } = sortRows(preview.rows, bank.questions)
  const ready = [...updated, ...added]
  const shown = showAll ? ready : ready.slice(0, COLLAPSED_COUNT)
  const total = bank.questions.length + added.length
  const offline = useBankSync(bank).status === 'offline'
  const full = total > CUSTOM_BANK_LIMITS.questions

  return (
    <>
      <div className="page-container">
        <h1>確認匯入內容</h1>
        {offline && <OfflineNote />}
        <div className="custom-bank-status">
          <span className="material-symbols-rounded" aria-hidden="true">
            table_rows
          </span>
          <span>
            {preview.source}共 {preview.total} 列
          </span>
        </div>
        <div className="custom-bank-section">
          <div className="custom-bank-stats" role="status">
            <div>
              <strong>{added.length}</strong>新增
            </div>
            <div>
              <strong>{updated.length}</strong>更新
            </div>
            <div className={invalid.length > 0 ? 'warn' : undefined}>
              <strong>{invalid.length}</strong>待修正
            </div>
          </div>
          {full && (
            <p className="custom-bank-note custom-bank-reason">
              匯入後共 {total.toLocaleString()} {unit}，超過每個題庫{' '}
              {CUSTOM_BANK_LIMITS.questions.toLocaleString()} {unit}
              的上限。請減少內容後再匯入。
            </p>
          )}
          {same > 0 && (
            <p className="custom-bank-note">
              {same} {unit}的內容相同，不會重複加入。
            </p>
          )}
          {preview.ignored.length > 0 && (
            <p className="custom-bank-note">
              不會匯入的欄位：{preview.ignored.join('、')}
            </p>
          )}
          {invalid.length > 0 && (
            <>
              <section className="custom-bank-group has-title">
                <h5>待修正</h5>
                {invalid.map((row) => (
                  <div key={row.line} className="custom-bank-row">
                    <span className="custom-bank-row-main">
                      <span className="custom-bank-text">
                        {rowTitle(undefined, row)}
                      </span>
                      <span className="custom-bank-meta">第 {row.line} 列</span>
                      <span className="custom-bank-reason">{row.message}</span>
                    </span>
                    <button
                      type="button"
                      className="custom-bank-row-action"
                      aria-label={`修正第 ${row.line} 列`}
                      onClick={() => onFix(row)}
                    >
                      修正
                    </button>
                  </div>
                ))}
              </section>
              <p className="custom-bank-note">未修正的{noun}不會匯入。</p>
            </>
          )}
          {ready.length > 0 && (
            <section className="custom-bank-group has-title">
              <h5>可匯入</h5>
              {shown.map((question, index) => (
                <div key={index} className="custom-bank-row">
                  <span className="custom-bank-row-main">
                    <span
                      className={`custom-bank-text${question.type === 'vocabulary' ? ' word' : ''}`}
                    >
                      {rowTitle(question)}
                    </span>
                    <span className="custom-bank-meta">
                      {index < updated.length && `更新 #${question.id} · `}
                      {describeAnswer(question)}
                    </span>
                  </span>
                </div>
              ))}
              {shown.length < ready.length && (
                <button
                  type="button"
                  className="custom-bank-row"
                  onClick={onShowAll}
                >
                  <span className="custom-bank-row-main">
                    <strong>
                      顯示全部 {ready.length} {unit}
                    </strong>
                  </span>
                  <span
                    className="material-symbols-rounded custom-bank-icon"
                    aria-hidden="true"
                  >
                    expand_more
                  </span>
                </button>
              )}
            </section>
          )}
        </div>
      </div>
      <div className="custom-bank-dock">
        <button
          type="button"
          className="primary"
          disabled={saving || offline || full || ready.length === 0}
          onClick={onSave}
        >
          {ready.length === 0
            ? `沒有可匯入的${noun}`
            : saving
              ? '匯入中'
              : `匯入 ${ready.length} ${unit}`}
        </button>
      </div>
    </>
  )
}

export default ImportBank

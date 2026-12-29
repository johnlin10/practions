import React, { useRef, useState } from 'react'
import { Navigate, useLocation, useParams } from 'react-router-dom'
import SubjectNotFound from '@/components/SubjectNotFound/SubjectNotFound'
import { getCustomBank, useCustomBanks } from '@/data/customBankStore'
import { useBankSync } from '@/data/customBankSync'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import { useSwipeToClose } from '@/hooks/useSwipeToClose'
import type { CustomBank } from '@/schemas/custom-bank'
import type { Question } from '@/types/questions'
import { listCategories } from '@/utils/categories'
import OfflineNote from './OfflineNote'
import { QuestionFields, QuestionTypeSwitch } from './QuestionFields'
import {
  deleteQuestion,
  emptyForm,
  parseForm,
  saveQuestion,
  toForm,
  useUnsavedGuard,
  type FormError,
  type QuestionForm,
} from './utils'
import '../MySubjects/MySubjects.scss'
import './CustomBank.scss'

/**
 * [page] EditQuestion
 * 新增或編輯一題（單選、多選、是非）。題庫或題目不存在時改顯示對應畫面。
 */
function EditQuestion(): React.ReactElement {
  const { bankId = '', questionId } = useParams()
  // 只在開啟時讀取一次：編輯途中其他分頁的修改不會換掉正在輸入的內容，儲存時再比對
  const [opened] = useState(() => {
    const bank = getCustomBank(bankId)
    return { bank, original: bank?.questions.find((q) => q.id === questionId) }
  })
  if (!opened.bank) return <SubjectNotFound subjectId={bankId} />
  if (
    opened.bank.kind === 'vocabulary' ||
    (questionId !== undefined && !opened.original)
  )
    return <Navigate to={`/subjects/${bankId}`} replace />
  return <QuestionEditor bank={opened.bank} original={opened.original} />
}

function QuestionEditor({
  bank,
  original,
}: {
  bank: CustomBank
  original?: Question
}): React.ReactElement {
  const slideTo = useSlideNavigate()
  const pageRef = useRef<HTMLDivElement>(null)
  const from = (useLocation().state as { from?: string } | null)?.from
  const [initial, setInitial] = useState<QuestionForm>(() =>
    original ? toForm(original) : emptyForm(),
  )
  const [form, setForm] = useState(initial)
  const [error, setError] = useState<FormError>()
  const [saved, setSaved] = useState('')
  const [saving, setSaving] = useState(false)
  // 分類取自最新的題庫：剛儲存的分類，下一題就能選
  const live = useCustomBanks().get(bank.id)
  const offline = useBankSync(live).status === 'offline'
  const questionRef = useRef<HTMLTextAreaElement>(null)

  // 只換題型不算輸入內容
  const dirty =
    JSON.stringify({ ...form, type: original && form.type }) !==
    JSON.stringify({ ...initial, type: original && initial.type })
  const confirmLeave = useUnsavedGuard(dirty && !saving)

  const leave = (): void => slideTo(from ?? `/subjects/${bank.id}`, 'down')
  const close = async (): Promise<void> => {
    if (await confirmLeave()) leave()
  }
  useSwipeToClose(pageRef, () => void close(), !saving, dirty)

  const update = (next: QuestionForm): void => {
    setForm(next)
    setError(undefined)
  }

  const save = async (next: boolean): Promise<void> => {
    const result = parseForm(form, original?.id ?? '')
    if ('error' in result) {
      setError(result.error)
      return
    }
    setSaving(true)
    const updated = await saveQuestion(bank.id, result.question, original)
    if (!updated) {
      setSaving(false)
      return
    }
    if (!next) return leave()
    const blank = emptyForm(form.type)
    setInitial(blank)
    setForm(blank)
    setSaving(false)
    setSaved(`已儲存 #${updated.nextQuestionNumber - 1}`)
    window.scrollTo({ top: 0 })
    questionRef.current?.focus()
  }

  const remove = async (): Promise<void> => {
    if (!original || !(await deleteQuestion(bank.id, original))) return
    leave()
  }

  return (
    <div className="page my-subjects-page custom-bank-page" ref={pageRef}>
      <button
        type="button"
        className="close-btn"
        aria-label="關閉"
        onClick={() => void close()}
      >
        <span className="material-symbols-rounded" aria-hidden="true">
          close
        </span>
      </button>
      <div className="page-container">
        <h1>{original ? `編輯題目 #${original.id}` : '新增題目'}</h1>
        <div role="status">
          {offline && <OfflineNote />}
          {!offline && saved && (
            <div className="custom-bank-status">
              <span className="material-symbols-rounded" aria-hidden="true">
                check
              </span>
              <span>{saved}</span>
            </div>
          )}
        </div>
        <QuestionTypeSwitch form={form} onChange={update} />
        <div className="custom-bank-section">
          <QuestionFields
            form={form}
            categories={listCategories((live ?? bank).questions)}
            error={error}
            questionRef={questionRef}
            onChange={update}
          />

          {original && (
            <section className="custom-bank-group">
              <button
                type="button"
                className="custom-bank-row danger"
                disabled={saving || offline}
                onClick={() => void remove()}
              >
                <span className="custom-bank-row-main">
                  <strong>刪除題目</strong>
                </span>
                <span
                  className="material-symbols-rounded custom-bank-icon"
                  aria-hidden="true"
                >
                  delete
                </span>
              </button>
            </section>
          )}
        </div>
      </div>
      <div className="custom-bank-dock">
        {!original && (
          <button
            type="button"
            disabled={saving || offline}
            onClick={() => void save(true)}
          >
            儲存並新增下一題
          </button>
        )}
        <button
          type="button"
          className="primary"
          disabled={saving || offline}
          onClick={() => void save(false)}
        >
          {saving ? '儲存中' : '儲存'}
        </button>
      </div>
    </div>
  )
}

export default EditQuestion

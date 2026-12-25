import React, { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useSlideNavigate } from '@/hooks/useSlideNavigate'
import SlideLink from '@/components/SlideLink/SlideLink'
import './PVQCSetup.scss'

// types
import { QuizModeId } from '../../types/quiz-modes'
import { QuizFlowConfig } from '../../types/quiz-flows'
import { DEFAULT_SETTINGS, PVQC_LIMITS } from '../../types/settings'

// components
import Stepper from '../../components/Stepper/Stepper'
import BankNotReady from '../../components/BankNotReady/BankNotReady'
import Switch from '../../components/Switch/Switch'
import SegmentedControl from '../../components/SegmentedControl/SegmentedControl'
import SubjectPicker from '../../components/SubjectPicker/SubjectPicker'
import MasteryBar, {
  MasteryModes,
  MasteryPercent,
} from '../../components/MasteryBar/MasteryBar'

// hooks
import { usePVQCSettings } from '../../hooks/useSettings'

// data
import { buildOfficialFlow } from '../../data/pvqc-official'
import { findSubject, subjects } from '../../data/subjects'
import { masteryPercent, useMastery } from '../../data/mastery'
import { showAlert, showConfirm } from '../../utils/dialog'
import { prepareQuizAudio } from '@/utils/quiz-audio'
import { suggestPvqcMinutes } from '@/utils/quiz-plan'
import {
  setActiveSubject,
  useActiveSubject,
  useEnrollment,
  useEnrollmentReady,
} from '@/data/enrollmentStore'
import { isSubjectLocked } from '../Bank/utils/bankHelpers'
import { isCustomBankId } from '@/schemas/custom-bank'

// 可用於 PVQC 的題庫：所有單字題庫
const PVQC_SUBJECTS = Object.values(subjects).filter(
  (s) => s.baseQuestionType === 'vocabulary',
)

// 設定模式
type SetupMode = 'official' | 'custom'

// PVQC 測驗模式（自訂用）
const PVQC_MODES = [
  { id: 'pvqc_write', name: '測驗一：寫', desc: '看中拼英' },
  { id: 'pvqc_read', name: '測驗二：讀', desc: '看英選中' },
  { id: 'pvqc_listen_chinese', name: '測驗三：聽', desc: '聽英選中' },
  { id: 'pvqc_listen_english', name: '測驗四：聽', desc: '聽英選英' },
  { id: 'pvqc_pronunciation', name: '測驗五：聽', desc: '看中選發音' },
  { id: 'pvqc_read_listen', name: '測驗六：讀聽', desc: '看英聽選發音' },
]

/**
 * [page] PVQCSetup component
 * PVQC 測驗設定：
 * - embeddedSubjectId 有值時，內嵌於 /quiz 頁（當前題庫即為 PVQC）
 * - 獨立造訪舊網址 /pvqc 時，自動導向 /quiz 或探索題庫
 */
function PVQCSetup({
  embeddedSubjectId,
}: {
  embeddedSubjectId?: string
}): React.ReactElement {
  const slideTo = useSlideNavigate()
  const enrollmentReady = useEnrollmentReady()
  const enrollment = useEnrollment()
  const activeSubject = useActiveSubject()

  // 舊網址 /pvqc 相容導向：若已加入 PVQC 題庫則切過去並導至 /quiz
  useEffect(() => {
    if (embeddedSubjectId || !enrollmentReady) return
    if (activeSubject?.baseQuestionType === 'vocabulary') {
      slideTo('/quiz', 'jump', { replace: true })
      return
    }
    const enrolledPvqc = enrollment.enrolled.find(
      (id) => findSubject(id)?.baseQuestionType === 'vocabulary',
    )
    if (enrolledPvqc) {
      setActiveSubject(enrolledPvqc)
      slideTo('/quiz', 'jump', { replace: true })
    }
  }, [
    embeddedSubjectId,
    enrollmentReady,
    activeSubject,
    enrollment.enrolled,
    slideTo,
  ])

  const { pvqcSettings, updatePVQCSettings } = usePVQCSettings()
  // 單字較少的自訂題庫，每個測驗最多就是全部單字
  const custom = isCustomBankId(embeddedSubjectId ?? '')
  const maxCount = Math.min(
    PVQC_LIMITS.questionCount.max,
    custom
      ? (findSubject(embeddedSubjectId ?? '')?.questions.length ?? 0)
      : Infinity,
  )
  const questionCount = Math.min(maxCount, pvqcSettings.defaultQuestionCount)
  const autoTime = pvqcSettings.autoTime
  // 自動建議開著時，時間跟著題數算；手動調時間就關掉自動建議
  const timePerStage = autoTime
    ? suggestPvqcMinutes(questionCount)
    : pvqcSettings.defaultTimePerStage
  const isDefault =
    pvqcSettings.defaultQuestionCount ===
      DEFAULT_SETTINGS.pvqc.defaultQuestionCount &&
    autoTime === DEFAULT_SETTINGS.pvqc.autoTime
  // 自訂題庫沒有官方模擬（每階段 100 題、固定及格標準）
  const [pickedMode, setSetupMode] = useState<SetupMode>('official')
  const setupMode = custom ? 'custom' : pickedMode
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(
    embeddedSubjectId ?? PVQC_SUBJECTS[0]?.id ?? '',
  )
  const subjectId = embeddedSubjectId ?? selectedSubjectId
  const [pickerOpen, setPickerOpen] = useState(false)
  const mastery = useMastery().get(subjectId)
  const [includeSpelling, setIncludeSpelling] = useState<boolean>(false)
  const [selectedModes, setSelectedModes] = useState<string[]>([])

  if (!embeddedSubjectId) {
    if (!enrollmentReady) return <div className="page" />
    if (enrollment.enrolled.length === 0) {
      return (
        <Navigate
          to={
            enrollment.onboardingCompleted
              ? '/onboarding?mode=pick'
              : '/onboarding'
          }
          replace
        />
      )
    }
    const hasEnrolledPvqc = enrollment.enrolled.some(
      (id) => findSubject(id)?.baseQuestionType === 'vocabulary',
    )
    if (!hasEnrolledPvqc) {
      return <Navigate to="/subjects?tab=catalog" replace />
    }
    return <div className="page" />
  }

  /**
   * [function] toggleMode
   * 切換測驗模式
   * @param {string} modeId - 測驗模式 ID
   * @returns {void}
   */
  const toggleMode = (modeId: string): void => {
    setSelectedModes((prev) =>
      prev.includes(modeId)
        ? prev.filter((id) => id !== modeId)
        : [...prev, modeId],
    )
  }

  /**
   * [function] startPVQC
   * 開始 PVQC 測驗
   * @returns {void}
   */
  const startPVQC = async (): Promise<void> => {
    const subject = findSubject(subjectId)
    if (!subject) return
    if (isSubjectLocked(subject)) {
      void showAlert('此科目目前處於鎖定狀態，無法進行測驗')
      return
    }
    let flowConfig: QuizFlowConfig

    if (setupMode === 'official') {
      flowConfig = buildOfficialFlow(includeSpelling)
      const stageCount = flowConfig.stages.length
      const totalMin = flowConfig.totalTimeLimit
      const ok = await showConfirm(
        `· ${stageCount} 階段，總時長 ${totalMin} 分鐘\n` +
          `· 每階段 100 題\n` +
          `· 時間到自動進入下一階段\n` +
          `· 不可中途調整設定`,
        {
          title: '即將開始 PVQC 官方模擬',
          confirmText: '開始',
          onConfirm: () => prepareQuizAudio(subject, flowConfig),
        },
      )
      if (!ok) return
    } else {
      // 自訂模式
      if (selectedModes.length === 0) {
        void showAlert('請至少選擇一種測驗類型')
        return
      }
      const totalTimeLimit = selectedModes.length * timePerStage
      flowConfig = {
        id: 'pvqc_custom',
        name: 'PVQC 自訂測驗',
        type: 'multi_stage',
        flowMode: 'pvqc_custom',
        enforceStageTimer: false,
        stages: selectedModes
          .sort((a, b) => {
            const order = [
              'pvqc_write',
              'pvqc_read',
              'pvqc_listen_chinese',
              'pvqc_listen_english',
              'pvqc_pronunciation',
              'pvqc_read_listen',
            ]
            return order.indexOf(a) - order.indexOf(b)
          })
          .map((modeId, index) => ({
            stageId: `stage_${index + 1}`,
            mode: modeId as QuizModeId,
            questionCount,
            timeLimit: timePerStage,
          })),
        totalTimeLimit,
      }
      prepareQuizAudio(subject, flowConfig)
    }

    // 導航到測驗頁面，並傳遞配置
    slideTo(`/quiz/${subjectId}`, 'jump', {
      state: {
        customFlowConfig: flowConfig,
      },
    })
  }

  const isStartDisabled = setupMode === 'custom' && selectedModes.length === 0

  // 官方模擬模式預覽資訊
  const officialPreview = buildOfficialFlow(includeSpelling)
  const currentSubject = findSubject(subjectId)
  const locked = currentSubject ? isSubjectLocked(currentSubject) : false

  const body = locked ? (
    <div className="pvqc-setup-section">
      <p className="setup-description">
        這個題庫目前處於正式考試鎖定期間，暫時無法開始測驗。可點擊左上角的題庫名稱切換其他題庫。
      </p>
    </div>
  ) : custom && currentSubject && !currentSubject.quizOpen ? (
    <BankNotReady subject={currentSubject} />
  ) : (
    <>
      {!embeddedSubjectId && (
        <div className="pvqc-setup-section">
          <SubjectPicker
            subjects={PVQC_SUBJECTS}
            value={PVQC_SUBJECTS.find((s) => s.id === subjectId)}
            onChange={(s) => setSelectedSubjectId(s.id)}
            open={pickerOpen}
            onOpenChange={setPickerOpen}
            detail={(s) => `${s.questions.length} 字`}
          />
        </div>
      )}

      {/* 掌握度：點開看各作答方式；內嵌於測驗頁時只在題庫頁顯示 */}
      {mastery && !embeddedSubjectId && (
        <div className="pvqc-setup-section">
          <details className="pvqc-mastery">
            <summary>
              <span className="pvqc-mastery-title">
                <span>掌握度</span>
                <strong>
                  <MasteryPercent percent={masteryPercent(mastery)} />
                </strong>
                <span className="material-symbols-rounded">expand_more</span>
              </span>
              <MasteryBar percent={masteryPercent(mastery)} />
            </summary>
            <MasteryModes modes={mastery.modes} />
          </details>
        </div>
      )}

      {/* 模式切換 */}
      {!custom && (
        <SegmentedControl
          className="setup-mode-switch"
          size="lg"
          label="設定模式"
          value={setupMode}
          onChange={setSetupMode}
          options={[
            { value: 'official', label: '官方模擬', icon: 'verified' },
            { value: 'custom', label: '自訂測驗', icon: 'tune' },
          ]}
        />
      )}

      {setupMode === 'official' ? (
        <>
          <div className="pvqc-setup-section">
            <p className="setup-description">
              依官方規範：每階段 100
              題，時間到自動進入下一階段，未作答視為錯誤。
              所有階段都需達到及格門檻才算整體通過。
            </p>

            <button
              className={`spelling-toggle ${includeSpelling ? 'selected' : ''}`}
              onClick={() => setIncludeSpelling(!includeSpelling)}
              aria-pressed={includeSpelling}
            >
              <span className="material-symbols-rounded">
                {includeSpelling ? 'check_box' : 'check_box_outline_blank'}
              </span>
              <div>
                <h3>包含 Spelling 選考</h3>
                <p>測驗一：看中拼英 / 20 分鐘 / 及格 40</p>
              </div>
            </button>

            <div className="official-stages-preview">
              {officialPreview.stages.map((stage, idx) => (
                <div className="official-stage-row" key={stage.stageId}>
                  <span className="stage-index">{idx + 1}</span>
                  <span className="stage-label">{stage.label}</span>
                  <span className="stage-meta">
                    {stage.timeLimit} 分鐘 · {stage.questionCount} 題 · 及格{' '}
                    {stage.passingScore}
                  </span>
                </div>
              ))}
              <div className="official-stage-total">
                共 {officialPreview.stages.length} 階段，總時長{' '}
                {officialPreview.totalTimeLimit} 分鐘
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="pvqc-setup-section">
            <h2>選擇測驗類型（可複選）</h2>
            <div className="mode-selection">
              {PVQC_MODES.map((mode) => (
                <button
                  key={mode.id}
                  className={`mode-card ${
                    selectedModes.includes(mode.id) ? 'selected' : ''
                  }`}
                  onClick={() => toggleMode(mode.id)}
                >
                  <span className="material-symbols-rounded">
                    {selectedModes.includes(mode.id)
                      ? 'check_box'
                      : 'check_box_outline_blank'}
                  </span>
                  <div>
                    <h3>{mode.name}</h3>
                    <p>{mode.desc}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="pvqc-setup-section">
            <h2>測驗設定</h2>
            <div className="config-inputs">
              <div className="config-row">
                <p>每個測驗題數</p>
                <Stepper
                  label="每個測驗題數"
                  value={questionCount}
                  onChange={(v) =>
                    updatePVQCSettings({ defaultQuestionCount: v })
                  }
                  {...PVQC_LIMITS.questionCount}
                  min={Math.min(PVQC_LIMITS.questionCount.min, maxCount)}
                  max={maxCount}
                  unit="題"
                />
              </div>
              <div className="config-row">
                <p>
                  每個測驗時間
                  <small>{autoTime ? '依題數自動估計' : '手動設定'}</small>
                </p>
                <Stepper
                  label="每個測驗時間"
                  value={timePerStage}
                  onChange={(v) =>
                    updatePVQCSettings({
                      autoTime: false,
                      defaultTimePerStage: v,
                    })
                  }
                  {...PVQC_LIMITS.timePerStage}
                  unit="分鐘"
                />
              </div>
              <label className="config-row">
                <p>
                  自動建議時間
                  <small>依題數估計</small>
                </p>
                <Switch
                  checked={autoTime}
                  onChange={(value) =>
                    updatePVQCSettings({
                      autoTime: value,
                      // 關掉時從目前看到的時間開始手動調
                      defaultTimePerStage: timePerStage,
                    })
                  }
                />
              </label>
              <div className="config-row">
                <p>重置設定</p>
                <button
                  onClick={() => updatePVQCSettings(DEFAULT_SETTINGS.pvqc)}
                  disabled={isDefault}
                >
                  恢復預設
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      <button
        className="pvqc-start-button"
        onClick={startPVQC}
        disabled={isStartDisabled}
      >
        {setupMode === 'official' ? '開始官方模擬' : '開始測驗'}
      </button>
    </>
  )

  if (embeddedSubjectId) {
    return <div className="pvqc-setup-page pvqc-embedded">{body}</div>
  }

  return (
    <div className="page pvqc-setup-page">
      <div className="page-container">
        <h1>
          <SlideLink direction="pop" className="pre-path no-style" to="/quiz">
            測驗 /
          </SlideLink>{' '}
          PVQC
        </h1>
        {body}
      </div>
    </div>
  )
}

export default PVQCSetup

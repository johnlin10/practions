import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  archiveSubject,
  attachEnrollmentCloud,
  clearEnrollment,
  completeOnboarding,
  enrollSubject,
  getEnrollment,
  isReconcilePending,
  migrateFromHistory,
  receiveEnrollment,
  reconcileEnrollmentWithHistory,
  removeSubject,
  setActiveSubject,
  setPendingOnboardingSelection,
} from '../enrollmentStore'
import type { HistoryRecord } from '@/types'

function makeRecord(subjectId: string, isoDate: string): HistoryRecord {
  return {
    id: `${subjectId}-${isoDate}`,
    subject: {
      id: subjectId,
      name: subjectId,
      baseQuestionType: 'single_choice',
    },
    recordType: 'standard',
    flowMode: 'standard',
    date: new Date(isoDate),
    duration: 1000,
    results: {
      totalCorrect: 1,
      totalQuestions: 1,
      overallCorrectRate: '100',
      questionResults: [],
    },
  }
}

describe('enrollmentStore', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    clearEnrollment()
  })

  it('完成 Onboarding 會記錄已加入題庫並以第一個為當前題庫', () => {
    completeOnboarding(['erp_distribution', 'pvqc_ai'])
    const state = getEnrollment()
    expect(state.onboardingCompleted).toBe(true)
    expect(state.enrolled).toEqual(['erp_distribution', 'pvqc_ai'])
    expect(state.activeSubjectId).toBe('erp_distribution')
  })

  it('封存最後一個題庫會退回空清單，但保留 onboardingCompleted 與 archivedAt', () => {
    completeOnboarding(['erp_distribution'])
    archiveSubject('erp_distribution')
    const state = getEnrollment()
    expect(state.onboardingCompleted).toBe(true)
    expect(state.enrolled).toEqual([])
    expect(state.activeSubjectId).toBeNull()
    expect(state.archivedAt.erp_distribution).toBeTypeOf('number')
  })

  it('解除封存會從 archivedAt 移除並重新加入清單', () => {
    completeOnboarding(['erp_distribution', 'accounting'])
    archiveSubject('erp_distribution')
    expect(getEnrollment().activeSubjectId).toBe('accounting')

    enrollSubject('erp_distribution', { activate: true })
    const state = getEnrollment()
    expect(state.enrolled).toEqual(['accounting', 'erp_distribution'])
    expect(state.activeSubjectId).toBe('erp_distribution')
    expect(state.archivedAt.erp_distribution).toBeUndefined()
  })

  it('有舊紀錄還沒轉成題庫清單時算未就緒，轉完才就緒', () => {
    const history = [makeRecord('erp_distribution', '2026-12-01T10:00:00Z')]
    expect(isReconcilePending([])).toBe(false)
    expect(isReconcilePending(history)).toBe(true)
    reconcileEnrollmentWithHistory(history)
    expect(isReconcilePending(history)).toBe(false)
  })

  it('依歷史紀錄自動遷移老用戶（含舊 AIL ID），並以最近一次為當前題庫', () => {
    const migrated = migrateFromHistory([
      makeRecord('ail_certification_exam_once_choice', '2026-10-01T10:00:00Z'),
      makeRecord('accounting', '2026-12-01T10:00:00Z'),
    ])
    expect(migrated).toBe(true)
    const state = getEnrollment()
    expect(state.onboardingCompleted).toBe(true)
    expect(state.enrolled).toEqual(['accounting', 'ail_certification_exam'])
    expect(state.activeSubjectId).toBe('accounting')
  })

  it('Onboarding Step 5 登入舊帳號時，與雲端清單取聯集並以剛選的為當前題庫', () => {
    const save = vi.fn()
    setPendingOnboardingSelection(['erp_distribution'])
    const cloudJson = JSON.stringify({
      onboardingCompleted: true,
      enrolled: ['pvqc_ai'],
      activeSubjectId: 'pvqc_ai',
      archivedAt: { erp_distribution: 1700000000000 },
      updatedAt: 1700000000000,
    })

    receiveEnrollment(cloudJson, save)
    const state = getEnrollment()
    expect(state.enrolled).toEqual(['erp_distribution', 'pvqc_ai'])
    expect(state.activeSubjectId).toBe('erp_distribution')
    expect(state.archivedAt.erp_distribution).toBeUndefined()
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('Step 5 登入後一取得帳號就先套用剛選的題庫，雲端到達後仍與原有清單合併', () => {
    setPendingOnboardingSelection(['erp_distribution'])
    attachEnrollmentCloud()
    expect(getEnrollment().enrolled).toEqual(['erp_distribution'])

    receiveEnrollment(
      JSON.stringify({
        onboardingCompleted: true,
        enrolled: ['pvqc_ai'],
        activeSubjectId: 'pvqc_ai',
        archivedAt: {},
        updatedAt: 1700000000000,
      }),
      vi.fn(),
    )
    const state = getEnrollment()
    expect(state.enrolled).toEqual(['erp_distribution', 'pvqc_ai'])
    expect(state.activeSubjectId).toBe('erp_distribution')
  })

  it('setActiveSubject 可切換當前題庫並寫回雲端', () => {
    const save = vi.fn()
    receiveEnrollment(undefined, save)
    completeOnboarding(['erp_distribution', 'accounting'])
    save.mockClear()

    setActiveSubject('accounting')
    expect(getEnrollment().activeSubjectId).toBe('accounting')
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('removeSubject 可完全移出無紀錄的題庫，不留下 archivedAt 痕跡', () => {
    completeOnboarding(['erp_distribution'])
    removeSubject('erp_distribution')
    const state = getEnrollment()
    expect(state.enrolled).toEqual([])
    expect(state.activeSubjectId).toBeNull()
    expect(state.archivedAt.erp_distribution).toBeUndefined()
  })

  it('本機訪客先選了空 ERP 後登入既有老帳號，不會用空 ERP 覆蓋雲端歷史紀錄', () => {
    // 1. 訪客先在本機加入 ERP
    completeOnboarding(['erp_distribution'])

    // 2. 登入既有老帳號：雲端 profile 尚未有 enrollment 欄位
    const save = vi.fn()
    receiveEnrollment(undefined, save)
    // 還沒收到雲端紀錄前，絕不能把訪客的空 ERP 上傳到雲端
    expect(save).not.toHaveBeenCalled()

    // 3. 雲端歷史紀錄到達後協調：以老帳號的雲端紀錄為準
    const migrated = reconcileEnrollmentWithHistory([
      makeRecord('pvqc_ai', '2026-11-01T10:00:00Z'),
      makeRecord('accounting', '2026-12-10T10:00:00Z'),
    ])
    expect(migrated).toBe(true)
    const state = getEnrollment()
    expect(state.enrolled).toEqual(['accounting', 'pvqc_ai'])
    expect(state.activeSubjectId).toBe('accounting')
    expect(save).toHaveBeenCalledTimes(1)
  })
})

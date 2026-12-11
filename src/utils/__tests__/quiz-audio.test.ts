import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { QuizFlowConfig, SubjectConfig } from '@/types/quiz-flows'

const mockGetSettings = vi.fn()
const mockPrimeAudioPack = vi.fn()
const mockPrimeSpeech = vi.fn()
const mockUnlockSound = vi.fn()

vi.mock('@/data/settingsStore', () => ({
  getSettings: () => mockGetSettings(),
}))

vi.mock('../audio-pack', () => ({
  primeAudioPackPlayback: () => mockPrimeAudioPack(),
}))

vi.mock('../tts', () => ({
  primeSpeech: () => mockPrimeSpeech(),
}))

vi.mock('../sound', () => ({
  unlockSound: () => mockUnlockSound(),
}))

import { isAutoSpeechMode, prepareQuizAudio } from '../quiz-audio'

const standardSubject: SubjectConfig = {
  id: 'erp_distribution',
  name: 'ERP',
  quizOpen: true,
  baseQuestionType: 'single_choice',
  questions: [],
  flowConfig: {
    id: 'std',
    name: '標準測驗',
    type: 'single_stage',
    stages: [
      {
        stageId: 's1',
        mode: 'standard',
        questionCount: 10,
        timeLimit: 10,
      },
    ],
    totalTimeLimit: 10,
  },
}

const vocabSubject: SubjectConfig = {
  id: 'pvqc_ai',
  name: 'PVQC AI',
  quizOpen: true,
  baseQuestionType: 'vocabulary',
  questions: [],
  flowConfig: {
    id: 'pvqc',
    name: 'PVQC',
    type: 'multi_stage',
    stages: [
      {
        stageId: 's1',
        mode: 'pvqc_read',
        questionCount: 100,
        timeLimit: 10,
      },
      {
        stageId: 's2',
        mode: 'pvqc_listen_chinese',
        questionCount: 100,
        timeLimit: 10,
      },
    ],
    totalTimeLimit: 20,
  },
}

describe('isAutoSpeechMode', () => {
  it('僅對自動播音的 PVQC 聽力題型回傳 true', () => {
    expect(isAutoSpeechMode('pvqc_listen_chinese')).toBe(true)
    expect(isAutoSpeechMode('pvqc_listen_english')).toBe(true)
    expect(isAutoSpeechMode('pvqc_read')).toBe(false)
    expect(isAutoSpeechMode('pvqc_write')).toBe(false)
    expect(isAutoSpeechMode('pvqc_pronunciation')).toBe(false)
    expect(isAutoSpeechMode('standard')).toBe(false)
    expect(isAutoSpeechMode(undefined)).toBe(false)
  })
})

describe('prepareQuizAudio', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetSettings.mockReturnValue({
      sound: true,
      readAloud: false,
      autoReadAloud: false,
    })
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('標準題未開啟自動朗讀時，不預先解鎖 <audio> 或 speechSynthesis', () => {
    prepareQuizAudio(standardSubject)
    expect(mockUnlockSound).toHaveBeenCalledTimes(1)
    expect(mockPrimeAudioPack).not.toHaveBeenCalled()
    expect(mockPrimeSpeech).not.toHaveBeenCalled()
  })

  it('標準題開啟「朗讀題目」但未開啟「自動朗讀」時，不預先解鎖朗讀音訊', () => {
    mockGetSettings.mockReturnValue({
      sound: true,
      readAloud: true,
      autoReadAloud: false,
    })
    prepareQuizAudio(standardSubject)
    expect(mockUnlockSound).toHaveBeenCalledTimes(1)
    expect(mockPrimeAudioPack).not.toHaveBeenCalled()
    expect(mockPrimeSpeech).not.toHaveBeenCalled()
  })

  it('標準題同時開啟「朗讀題目」與「自動朗讀」時，預先解鎖語音包與備援語音', () => {
    mockGetSettings.mockReturnValue({
      sound: true,
      readAloud: true,
      autoReadAloud: true,
    })
    prepareQuizAudio(standardSubject)
    expect(mockUnlockSound).toHaveBeenCalledTimes(1)
    expect(mockPrimeAudioPack).toHaveBeenCalledTimes(1)
    expect(mockPrimeSpeech).toHaveBeenCalledTimes(1)
  })

  it('PVQC 依序流程第一階段為閱讀題時，開始時不預先解鎖語音合成', () => {
    prepareQuizAudio(vocabSubject)
    expect(mockUnlockSound).toHaveBeenCalledTimes(1)
    expect(mockPrimeAudioPack).not.toHaveBeenCalled()
    expect(mockPrimeSpeech).not.toHaveBeenCalled()
  })

  it('PVQC 第一階段為自動聽力題，或混排流程包含自動聽力題時，解鎖語音合成', () => {
    const listenFirstFlow: QuizFlowConfig = {
      id: 'custom',
      name: '自訂',
      type: 'single_stage',
      stages: [
        {
          stageId: 's1',
          mode: 'pvqc_listen_chinese',
          questionCount: 10,
          timeLimit: 10,
        },
      ],
      totalTimeLimit: 10,
    }
    prepareQuizAudio(vocabSubject, listenFirstFlow)
    expect(mockPrimeSpeech).toHaveBeenCalledTimes(1)
    expect(mockPrimeAudioPack).not.toHaveBeenCalled()

    vi.clearAllMocks()

    const mixedPracticeFlow: QuizFlowConfig = {
      id: 'practice',
      name: '隨手練',
      type: 'multi_stage',
      mixStages: true,
      stages: [
        {
          stageId: 's1',
          mode: 'pvqc_read',
          questionCount: 5,
          timeLimit: 0,
        },
        {
          stageId: 's2',
          mode: 'pvqc_listen_english',
          questionCount: 5,
          timeLimit: 0,
        },
      ],
      totalTimeLimit: 0,
    }
    prepareQuizAudio(vocabSubject, mixedPracticeFlow)
    expect(mockPrimeSpeech).toHaveBeenCalledTimes(1)
    expect(mockPrimeAudioPack).not.toHaveBeenCalled()
  })
})

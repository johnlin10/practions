/**
 * 作答音訊預解鎖工具
 *
 * iOS Safari / PWA 只有在「使用者互動事件」內預先解鎖對應音訊管道，之後經過「正在準備」
 * 畫面或非同步讀取 IndexedDB 才能自動出聲。這裡集中判斷該次作答實際會用到哪些音訊，
 * 只在點擊「開始作答／下一階段」時按需解鎖，避免平時瀏覽或切頁打斷系統正在播放的媒體。
 */

import { getSettings } from '@/data/settingsStore'
import type { QuizFlowConfig, SubjectConfig } from '@/types/quiz-flows'
import type { QuizModeId } from '@/types/quiz-modes'
import { primeAudioPackPlayback } from './audio-pack'
import { unlockSound } from './sound'
import { primeSpeech } from './tts'

const AUTO_SPEECH_MODES = new Set<QuizModeId>([
  'pvqc_listen_chinese',
  'pvqc_listen_english',
])

/** 該作答模式是否會在進題時自動朗讀題目（PVQC 聽英選中／聽英選英）。 */
export function isAutoSpeechMode(mode?: QuizModeId): boolean {
  return mode !== undefined && AUTO_SPEECH_MODES.has(mode)
}

/**
 * 在使用者點擊「開始作答」的互動事件中呼叫，依本次測驗內容與設定按需解鎖音訊：
 * - 作答音效：設定開啟時解鎖 Web Audio（ambient 模式，不影響背景音樂）
 * - PVQC 自動聽力：第一階段就是聽力，或混排流程含聽力題時，才解鎖 speechSynthesis
 * - 標準題自動朗讀：同時開啟「朗讀題目」與「自動朗讀」時，才解鎖 <audio> 與備援語音
 */
export function prepareQuizAudio(
  subject: SubjectConfig,
  customFlowConfig?: QuizFlowConfig,
): void {
  unlockSound()

  const flow = customFlowConfig ?? subject.flowConfig
  const needsAutoSpeechNow = flow.mixStages
    ? flow.stages.some((stage) => isAutoSpeechMode(stage.mode))
    : isAutoSpeechMode(flow.stages[0]?.mode)

  if (needsAutoSpeechNow) {
    primeSpeech()
  }

  const { readAloud, autoReadAloud } = getSettings()
  if (
    readAloud &&
    autoReadAloud &&
    subject.baseQuestionType !== 'vocabulary'
  ) {
    primeAudioPackPlayback()
    primeSpeech()
  }
}

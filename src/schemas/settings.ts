/**
 * AppSettings 的 zod 驗證 schema
 *
 * 每個欄位都帶 .default()，因此即使 localStorage 內是部分/舊版設定，
 * 缺漏欄位也會自動補上預設值（取代原本 loadSettingsFromStorage 的手動合併）。
 */
import { z } from 'zod'
import {
  BANK_GROUPS,
  BANK_MASKS,
  BANK_OPTIONS,
  BANK_SORTS,
  DEFAULT_SETTINGS,
  FIREWORK_INTENSITIES,
  FIREWORK_SIZES,
  FIREWORK_STYLES,
  FIREWORK_THEMES,
  FONT_SIZES,
  PRACTICE_LIMITS,
  REVIEW_LIMITS,
  SNOW_AMOUNTS,
  SNOW_WINDS,
  SPEECH_RATES,
  WORD_LIMITS,
  WORD_NEW_LIMITS,
  type SpeechRate,
} from '@/types/settings'
import { suggestPvqcMinutes } from '@/utils/quiz-plan'

export const pvqcSettingsSchema = z
  .object({
    defaultQuestionCount: z
      .number()
      .default(DEFAULT_SETTINGS.pvqc.defaultQuestionCount),
    defaultTimePerStage: z
      .number()
      .default(DEFAULT_SETTINGS.pvqc.defaultTimePerStage),
    autoTime: z.boolean().optional().catch(undefined),
  })
  // 舊版設定沒有 autoTime：時間跟建議值一樣才當作自動建議，手動調過的時間保留
  .transform((pvqc) => ({
    ...pvqc,
    autoTime:
      pvqc.autoTime ??
      pvqc.defaultTimePerStage ===
        suggestPvqcMinutes(pvqc.defaultQuestionCount),
  }))

export const appSettingsSchema = z.object({
  pvqc: pvqcSettingsSchema.default(DEFAULT_SETTINGS.pvqc),
  // 缺漏或不合法時退回預設，不讓整份設定（含 PVQC）一起被丟棄
  theme: z.enum(['system', 'light', 'dark']).catch(DEFAULT_SETTINGS.theme),
  reviewLimit: z
    .number()
    .int()
    .min(REVIEW_LIMITS.min)
    .max(REVIEW_LIMITS.max)
    .multipleOf(REVIEW_LIMITS.step)
    .catch(DEFAULT_SETTINGS.reviewLimit),
  quizPlans: z
    .record(
      z.string(),
      z.object({
        count: z.number().int().positive(),
        autoTime: z.boolean(),
        minutes: z.number().int().positive(),
        listening: z.boolean().optional(),
        spelling: z.boolean().optional(),
      }),
    )
    .catch(DEFAULT_SETTINGS.quizPlans),
  practiceLimit: z
    .number()
    .int()
    .min(PRACTICE_LIMITS.min)
    .max(PRACTICE_LIMITS.max)
    .catch(DEFAULT_SETTINGS.practiceLimit),
  practiceSpelling: z.boolean().catch(DEFAULT_SETTINGS.practiceSpelling),
  wordLimit: z
    .number()
    .refine((v) => WORD_LIMITS.includes(v))
    .catch(DEFAULT_SETTINGS.wordLimit),
  wordNewLimit: z
    .number()
    .refine((v) => WORD_NEW_LIMITS.includes(v))
    .catch(DEFAULT_SETTINGS.wordNewLimit),
  practiceSubject: z.string().catch(DEFAULT_SETTINGS.practiceSubject),
  practiceSubjectAt: z.number().catch(DEFAULT_SETTINGS.practiceSubjectAt),
  shuffleOptions: z.boolean().catch(DEFAULT_SETTINGS.shuffleOptions),
  sound: z.boolean().catch(DEFAULT_SETTINGS.sound),
  fontSize: z.enum(FONT_SIZES).catch(DEFAULT_SETTINGS.fontSize),
  readAloud: z.boolean().catch(DEFAULT_SETTINGS.readAloud),
  autoReadAloud: z.boolean().catch(DEFAULT_SETTINGS.autoReadAloud),
  speechRate: z
    .number()
    .refine((v): v is SpeechRate => SPEECH_RATES.includes(v as SpeechRate))
    .catch(DEFAULT_SETTINGS.speechRate),
  bankMask: z.enum(BANK_MASKS).catch(DEFAULT_SETTINGS.bankMask),
  bankSort: z.enum(BANK_SORTS).catch(DEFAULT_SETTINGS.bankSort),
  bankGroup: z.enum(BANK_GROUPS).catch(DEFAULT_SETTINGS.bankGroup),
  bankOptions: z.enum(BANK_OPTIONS).catch(DEFAULT_SETTINGS.bankOptions),
  bankByCategory: z.boolean().catch(DEFAULT_SETTINGS.bankByCategory),
  christmasSnow: z.boolean().catch(DEFAULT_SETTINGS.christmasSnow),
  snowAmount: z.enum(SNOW_AMOUNTS).catch(DEFAULT_SETTINGS.snowAmount),
  snowWind: z.enum(SNOW_WINDS).catch(DEFAULT_SETTINGS.snowWind),
  fireworkSize: z.enum(FIREWORK_SIZES).catch(DEFAULT_SETTINGS.fireworkSize),
  fireworkIntensity: z
    .enum(FIREWORK_INTENSITIES)
    .catch(DEFAULT_SETTINGS.fireworkIntensity),
  fireworkTheme: z.enum(FIREWORK_THEMES).catch(DEFAULT_SETTINGS.fireworkTheme),
  fireworkStyle: z.enum(FIREWORK_STYLES).catch(DEFAULT_SETTINGS.fireworkStyle),
  fireworkAutoLaunch: z.boolean().catch(DEFAULT_SETTINGS.fireworkAutoLaunch),
})

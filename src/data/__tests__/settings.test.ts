import { describe, expect, it } from 'vitest'
import { appSettingsSchema } from '@/schemas/settings'

describe('appSettingsSchema theme', () => {
  const pvqc = { defaultQuestionCount: 30, defaultTimePerStage: 5 }

  it('舊版設定沒有 theme 時預設跟隨系統', () => {
    expect(appSettingsSchema.parse({ pvqc }).theme).toBe('system')
  })

  it('theme 不合法時退回跟隨系統，PVQC 設定保留', () => {
    const settings = appSettingsSchema.parse({ pvqc, theme: 'blue' })
    expect(settings.theme).toBe('system')
    // 舊版沒有 autoTime：手動設的 5 分鐘不是 30 題的建議值（10 分鐘），保留手動
    expect(settings.pvqc).toEqual({ ...pvqc, autoTime: false })
  })

  it('保留手動選擇的深淺色', () => {
    expect(appSettingsSchema.parse({ pvqc, theme: 'dark' }).theme).toBe('dark')
  })
})

describe('appSettingsSchema pvqc.autoTime', () => {
  it('舊版時間等於建議值時開啟自動建議', () => {
    const pvqc = { defaultQuestionCount: 50, defaultTimePerStage: 10 }
    expect(appSettingsSchema.parse({ pvqc }).pvqc.autoTime).toBe(true)
  })

  it('已經存過的開關照原樣保留', () => {
    const pvqc = {
      defaultQuestionCount: 30,
      defaultTimePerStage: 5,
      autoTime: true,
    }
    expect(appSettingsSchema.parse({ pvqc }).pvqc.autoTime).toBe(true)
  })
})

describe('appSettingsSchema reviewLimit', () => {
  const pvqc = { defaultQuestionCount: 30, defaultTimePerStage: 5 }

  it('舊版設定沒有複習題數、音效時預設 15 題、開啟音效，其他設定保留', () => {
    const settings = appSettingsSchema.parse({ pvqc, theme: 'dark' })
    expect(settings.reviewLimit).toBe(15)
    expect(settings.sound).toBe(true)
    expect(settings.theme).toBe('dark')
    // 舊版沒有 autoTime：手動設的 5 分鐘不是 30 題的建議值（10 分鐘），保留手動
    expect(settings.pvqc).toEqual({ ...pvqc, autoTime: false })
  })

  it('不在 5～30、每次 5 題範圍內的題數退回 15 題', () => {
    for (const reviewLimit of [7, '10', null, -5, 0, 35]) {
      expect(appSettingsSchema.parse({ pvqc, reviewLimit }).reviewLimit).toBe(
        15,
      )
    }
  })

  it('保留選擇的題數', () => {
    for (const reviewLimit of [5, 20, 30]) {
      expect(appSettingsSchema.parse({ pvqc, reviewLimit }).reviewLimit).toBe(
        reviewLimit,
      )
    }
  })
})

describe('appSettingsSchema readAloud', () => {
  const pvqc = { defaultQuestionCount: 30, defaultTimePerStage: 5 }

  it('舊版設定沒有朗讀題目欄位時預設關閉', () => {
    const settings = appSettingsSchema.parse({ pvqc })
    expect(settings.readAloud).toBe(false)
    expect(settings.autoReadAloud).toBe(false)
  })

  it('型別不合法時退回預設關閉，保留合法布林值', () => {
    const invalid = appSettingsSchema.parse({
      pvqc,
      readAloud: 'yes',
      autoReadAloud: 1,
    })
    expect(invalid.readAloud).toBe(false)
    expect(invalid.autoReadAloud).toBe(false)

    const valid = appSettingsSchema.parse({
      pvqc,
      readAloud: true,
      autoReadAloud: true,
    })
    expect(valid.readAloud).toBe(true)
    expect(valid.autoReadAloud).toBe(true)
  })
})

describe('appSettingsSchema fontSize', () => {
  const pvqc = { defaultQuestionCount: 30, defaultTimePerStage: 5 }

  it('舊版設定沒有 fontSize 時預設為 default', () => {
    expect(appSettingsSchema.parse({ pvqc }).fontSize).toBe('default')
  })

  it('不合法的 fontSize 退回 default，保留合法三檔設定', () => {
    expect(appSettingsSchema.parse({ pvqc, fontSize: 'huge' }).fontSize).toBe(
      'default',
    )
    for (const fontSize of ['small', 'default', 'large'] as const) {
      expect(appSettingsSchema.parse({ pvqc, fontSize }).fontSize).toBe(
        fontSize,
      )
    }
  })
})

describe('appSettingsSchema speechRate', () => {
  const pvqc = { defaultQuestionCount: 30, defaultTimePerStage: 5 }

  it('舊版設定沒有朗讀語速時預設 1 倍', () => {
    expect(appSettingsSchema.parse({ pvqc }).speechRate).toBe(1)
  })

  it('不在五個檔位裡的語速退回 1 倍', () => {
    for (const speechRate of [0.5, 2, '1.25', null, 1.1]) {
      expect(appSettingsSchema.parse({ pvqc, speechRate }).speechRate).toBe(1)
    }
  })

  it('保留選擇的語速', () => {
    for (const speechRate of [0.75, 0.85, 1, 1.25, 1.5]) {
      expect(appSettingsSchema.parse({ pvqc, speechRate }).speechRate).toBe(
        speechRate,
      )
    }
  })
})

describe('appSettingsSchema christmasSnow', () => {
  const pvqc = { defaultQuestionCount: 30, defaultTimePerStage: 5 }

  it('舊版設定沒有 christmasSnow 時預設開啟', () => {
    expect(appSettingsSchema.parse({ pvqc }).christmasSnow).toBe(true)
  })

  it('型別不合法時退回預設開啟，保留合法布林值', () => {
    expect(
      appSettingsSchema.parse({ pvqc, christmasSnow: 'on' }).christmasSnow,
    ).toBe(true)
    expect(
      appSettingsSchema.parse({ pvqc, christmasSnow: false }).christmasSnow,
    ).toBe(false)
  })

  it('雪量與風勢缺漏或不合法時退回預設，合法檔位照原樣保留', () => {
    const defaults = appSettingsSchema.parse({ pvqc })
    expect(defaults.snowAmount).toBe('default')
    expect(defaults.snowWind).toBe('still')

    const invalid = appSettingsSchema.parse({
      pvqc,
      snowAmount: 'mega',
      snowWind: 'typhoon',
    })
    expect(invalid.snowAmount).toBe('default')
    expect(invalid.snowWind).toBe('still')

    for (const snowAmount of [
      'sparse',
      'light',
      'default',
      'heavy',
      'blizzard',
    ] as const) {
      expect(appSettingsSchema.parse({ pvqc, snowAmount }).snowAmount).toBe(
        snowAmount,
      )
    }
    for (const snowWind of [
      'still',
      'calm',
      'breeze',
      'strong',
      'gale',
    ] as const) {
      expect(appSettingsSchema.parse({ pvqc, snowWind }).snowWind).toBe(
        snowWind,
      )
    }
  })
})

describe('appSettingsSchema shuffleOptions', () => {
  const pvqc = { defaultQuestionCount: 30, defaultTimePerStage: 5 }

  it('舊版設定沒有 shuffleOptions 時預設開啟', () => {
    expect(appSettingsSchema.parse({ pvqc }).shuffleOptions).toBe(true)
  })

  it('型別不合法時退回預設開啟，並保留手動關閉的設定', () => {
    expect(
      appSettingsSchema.parse({ pvqc, shuffleOptions: 'yes' }).shuffleOptions,
    ).toBe(true)
    expect(
      appSettingsSchema.parse({ pvqc, shuffleOptions: false }).shuffleOptions,
    ).toBe(false)
  })
})

describe('appSettingsSchema new year fireworks', () => {
  const pvqc = { defaultQuestionCount: 30, defaultTimePerStage: 5 }

  it('跨年煙火設定缺漏或不合法時退回預設，合法值照原樣保留', () => {
    const defaults = appSettingsSchema.parse({ pvqc })
    expect(defaults.fireworkSize).toBe('default')
    expect(defaults.fireworkIntensity).toBe('default')
    expect(defaults.fireworkTheme).toBe('champagne')
    expect(defaults.fireworkStyle).toBe('mixed')
    expect(defaults.fireworkAutoLaunch).toBe(false)

    const invalid = appSettingsSchema.parse({
      pvqc,
      fireworkSize: 'giant',
      fireworkIntensity: 'max',
      fireworkTheme: 'rainbow',
      fireworkStyle: 'laser',
      fireworkAutoLaunch: 'yes',
    })
    expect(invalid.fireworkSize).toBe('default')
    expect(invalid.fireworkIntensity).toBe('default')
    expect(invalid.fireworkTheme).toBe('champagne')
    expect(invalid.fireworkStyle).toBe('mixed')
    expect(invalid.fireworkAutoLaunch).toBe(false)

    const valid = appSettingsSchema.parse({
      pvqc,
      fireworkSize: 'huge',
      fireworkIntensity: 'festival',
      fireworkTheme: 'midnight',
      fireworkStyle: 'bloom',
      fireworkAutoLaunch: true,
    })
    expect(valid.fireworkSize).toBe('huge')
    expect(valid.fireworkIntensity).toBe('festival')
    expect(valid.fireworkTheme).toBe('midnight')
    expect(valid.fireworkStyle).toBe('bloom')
    expect(valid.fireworkAutoLaunch).toBe(true)
  })
})

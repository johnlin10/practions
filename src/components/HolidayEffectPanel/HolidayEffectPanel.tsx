import React, { useEffect } from 'react'
import Slider from '@/components/Slider/Slider'
import SegmentedControl from '@/components/SegmentedControl/SegmentedControl'
import Switch from '@/components/Switch/Switch'
import { updateSettings, useSettingsStore } from '@/data/settingsStore'
import {
  DEFAULT_SETTINGS,
  type FireworkIntensity,
  type FireworkSize,
  type FireworkStyle,
  type FireworkTheme,
  type SnowAmount,
  type SnowWind,
} from '@/types/settings'
import type { HolidayId } from '@/utils/holiday'
import './HolidayEffectPanel.scss'

const SNOW_AMOUNT_OPTIONS: { value: SnowAmount; label: string }[] = [
  { value: 'sparse', label: '微雪' },
  { value: 'light', label: '小雪' },
  { value: 'default', label: '適中' },
  { value: 'heavy', label: '大雪' },
  { value: 'blizzard', label: '暴雪' },
]

const SNOW_WIND_OPTIONS: { value: SnowWind; label: string }[] = [
  { value: 'still', label: '無風' },
  { value: 'calm', label: '微風' },
  { value: 'breeze', label: '和風' },
  { value: 'strong', label: '強風' },
  { value: 'gale', label: '暴風' },
]

const FIREWORK_SIZE_OPTIONS: { value: FireworkSize; label: string }[] = [
  { value: 'mini', label: '特小' },
  { value: 'small', label: '小' },
  { value: 'default', label: '適中' },
  { value: 'grand', label: '大' },
  { value: 'huge', label: '特大' },
]

const FIREWORK_INTENSITY_OPTIONS: {
  value: FireworkIntensity
  label: string
}[] = [
  { value: 'single', label: '很少' },
  { value: 'light', label: '較少' },
  { value: 'default', label: '適中' },
  { value: 'lively', label: '較多' },
  { value: 'festival', label: '很多' },
]

const FIREWORK_THEME_OPTIONS: { value: FireworkTheme; label: string }[] = [
  { value: 'champagne', label: '香檳' },
  { value: 'midnight', label: '午夜' },
  { value: 'crimson', label: '金紅' },
  { value: 'aurora', label: '極光' },
]

const FIREWORK_STYLE_OPTIONS: { value: FireworkStyle; label: string }[] = [
  { value: 'mixed', label: '混合' },
  { value: 'bloom', label: '綻放' },
  { value: 'starburst', label: '星芒' },
  { value: 'geometric', label: '幾何' },
]

// 開啟後往下捲超過這個距離就收起，避免蓋住首頁的介紹內容
const CLOSE_SCROLL_PX = 24

interface EffectSliderProps<T extends string> {
  label: string
  value: T
  options: readonly { value: T; label: string }[]
  onChange: (value: T) => void
}

/** 一行的拉桿列：名稱、拉桿、目前檔位。 */
function EffectSlider<T extends string>({
  label,
  value,
  options,
  onChange,
}: EffectSliderProps<T>): React.ReactElement {
  return (
    <div className="holiday-effect-item slider-item">
      <p>{label}</p>
      <Slider
        label={label}
        value={value}
        onChange={onChange}
        options={options}
        showFill={false}
      />
      <span className="holiday-effect-value" aria-hidden="true">
        {options.find((option) => option.value === value)?.label}
      </span>
    </div>
  )
}

export interface HolidayEffectPanelProps {
  id: string
  open: boolean
  holiday: Exclude<HolidayId, null>
  onClose: () => void
}

/**
 * [component] HolidayEffectPanel
 * 首頁「節日特效」面板：依當期節日（聖誕／跨年）顯示對應的調整項目。
 * 浮在導覽列上方、不鎖住背景，調整時直接看首頁上的實際效果，也能同時點 Logo。
 */
function HolidayEffectPanel({
  id,
  open,
  holiday,
  onClose,
}: HolidayEffectPanelProps): React.ReactElement {
  const settings = useSettingsStore()

  useEffect(() => {
    if (!open) return
    const startY = window.scrollY
    const onScroll = (): void => {
      if (window.scrollY - startY > CLOSE_SCROLL_PX) onClose()
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onClose])

  const isSnowDefault =
    settings.snowAmount === DEFAULT_SETTINGS.snowAmount &&
    settings.snowWind === DEFAULT_SETTINGS.snowWind

  const isFireworkDefault =
    settings.fireworkSize === DEFAULT_SETTINGS.fireworkSize &&
    settings.fireworkIntensity === DEFAULT_SETTINGS.fireworkIntensity &&
    settings.fireworkTheme === DEFAULT_SETTINGS.fireworkTheme &&
    settings.fireworkStyle === DEFAULT_SETTINGS.fireworkStyle &&
    settings.fireworkAutoLaunch === DEFAULT_SETTINGS.fireworkAutoLaunch

  const isDefault = holiday === 'christmas' ? isSnowDefault : isFireworkDefault

  const handleReset = (): void => {
    if (holiday === 'christmas') {
      updateSettings({
        snowAmount: DEFAULT_SETTINGS.snowAmount,
        snowWind: DEFAULT_SETTINGS.snowWind,
      })
    } else {
      updateSettings({
        fireworkSize: DEFAULT_SETTINGS.fireworkSize,
        fireworkIntensity: DEFAULT_SETTINGS.fireworkIntensity,
        fireworkTheme: DEFAULT_SETTINGS.fireworkTheme,
        fireworkStyle: DEFAULT_SETTINGS.fireworkStyle,
        fireworkAutoLaunch: DEFAULT_SETTINGS.fireworkAutoLaunch,
      })
    }
  }

  const title = holiday === 'christmas' ? '聖誕特效' : '跨年煙火'

  return (
    <div
      id={id}
      className={`holiday-effect-panel ${holiday}${open ? ' open' : ''}`}
      role="group"
      aria-label={title}
    >
      <div className="holiday-effect-header">
        <h3>{title}</h3>
        <button type="button" onClick={handleReset} disabled={isDefault}>
          恢復預設
        </button>
        <button
          type="button"
          className="holiday-effect-close"
          onClick={onClose}
          aria-label="關閉"
        >
          <span className="material-symbols-rounded" aria-hidden="true">
            close
          </span>
        </button>
      </div>
      <div className="holiday-effect-list">
        {holiday === 'christmas' ? (
          <>
            <EffectSlider
              label="雪量"
              value={settings.snowAmount}
              options={SNOW_AMOUNT_OPTIONS}
              onChange={(snowAmount) => updateSettings({ snowAmount })}
            />
            <EffectSlider
              label="風勢"
              value={settings.snowWind}
              options={SNOW_WIND_OPTIONS}
              onChange={(snowWind) => updateSettings({ snowWind })}
            />
          </>
        ) : (
          <>
            <EffectSlider
              label="大小"
              value={settings.fireworkSize}
              options={FIREWORK_SIZE_OPTIONS}
              onChange={(fireworkSize) => updateSettings({ fireworkSize })}
            />
            <EffectSlider
              label="數量"
              value={settings.fireworkIntensity}
              options={FIREWORK_INTENSITY_OPTIONS}
              onChange={(fireworkIntensity) =>
                updateSettings({ fireworkIntensity })
              }
            />
            <div className="holiday-effect-item">
              <p>配色</p>
              <SegmentedControl
                label="配色"
                value={settings.fireworkTheme}
                onChange={(fireworkTheme) => updateSettings({ fireworkTheme })}
                options={FIREWORK_THEME_OPTIONS}
              />
            </div>
            <div className="holiday-effect-item">
              <p>造型</p>
              <SegmentedControl
                label="造型"
                value={settings.fireworkStyle}
                onChange={(fireworkStyle) => updateSettings({ fireworkStyle })}
                options={FIREWORK_STYLE_OPTIONS}
              />
            </div>
            <label className="holiday-effect-item action">
              <p>持續施放</p>
              <Switch
                checked={settings.fireworkAutoLaunch}
                onChange={(fireworkAutoLaunch) =>
                  updateSettings({ fireworkAutoLaunch })
                }
              />
            </label>
          </>
        )}
      </div>
    </div>
  )
}

export default HolidayEffectPanel

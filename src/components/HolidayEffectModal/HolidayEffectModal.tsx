import React from 'react'
import Modal from '@/components/Modal/Modal'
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
import FireworkPreviewStage from './FireworkPreviewStage'
import './HolidayEffectModal.scss'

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
  { value: 'mini', label: '迷你' },
  { value: 'small', label: '小' },
  { value: 'default', label: '適中' },
  { value: 'grand', label: '盛大' },
  { value: 'huge', label: '滿屏' },
]

const FIREWORK_INTENSITY_OPTIONS: {
  value: FireworkIntensity
  label: string
}[] = [
  { value: 'single', label: '單發' },
  { value: 'light', label: '輕量' },
  { value: 'default', label: '適中' },
  { value: 'lively', label: '熱鬧' },
  { value: 'festival', label: '狂歡' },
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

export interface HolidayEffectModalProps {
  open: boolean
  holiday: Exclude<HolidayId, null>
  onClose: () => void
}

/**
 * 首頁「節日特效」自訂彈窗：
 * 依當期節日（聖誕／跨年）動態顯示對應的參數調整項目；
 * 跨年期間頂部固定顯示即時煙火預覽舞台，捲動選項時保持吸附於頂部。
 */
function HolidayEffectModal({
  open,
  holiday,
  onClose,
}: HolidayEffectModalProps): React.ReactElement {
  const settings = useSettingsStore()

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

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={holiday === 'christmas' ? '聖誕特效' : '跨年煙火'}
      actions={
        <>
          {!isDefault && (
            <button type="button" onClick={handleReset}>
              恢復預設
            </button>
          )}
          <button type="button" onClick={onClose}>
            完成
          </button>
        </>
      }
    >
      {holiday === 'newyear' && (
        <FireworkPreviewStage
          open={open}
          size={settings.fireworkSize}
          intensity={settings.fireworkIntensity}
          colorTheme={settings.fireworkTheme}
          style={settings.fireworkStyle}
        />
      )}
      <div className="holiday-effect-scroll">
        <div className="holiday-effect-list">
          {holiday === 'christmas' ? (
            <>
              <div className="holiday-effect-item slider-item">
                <p>雪量</p>
                <Slider
                  label="雪量"
                  value={settings.snowAmount}
                  onChange={(snowAmount) => updateSettings({ snowAmount })}
                  options={SNOW_AMOUNT_OPTIONS}
                  showFill={false}
                />
              </div>
              <div className="holiday-effect-item slider-item">
                <p>風勢</p>
                <Slider
                  label="風勢"
                  value={settings.snowWind}
                  onChange={(snowWind) => updateSettings({ snowWind })}
                  options={SNOW_WIND_OPTIONS}
                  showFill={false}
                />
              </div>
            </>
          ) : (
            <>
              <div className="holiday-effect-item slider-item">
                <p>煙火規模</p>
                <Slider
                  label="煙火規模"
                  value={settings.fireworkSize}
                  onChange={(fireworkSize) => updateSettings({ fireworkSize })}
                  options={FIREWORK_SIZE_OPTIONS}
                  showFill={false}
                />
              </div>
              <div className="holiday-effect-item slider-item">
                <p>施放量</p>
                <Slider
                  label="施放量"
                  value={settings.fireworkIntensity}
                  onChange={(fireworkIntensity) =>
                    updateSettings({ fireworkIntensity })
                  }
                  options={FIREWORK_INTENSITY_OPTIONS}
                  showFill={false}
                />
              </div>
              <div className="holiday-effect-item segmented-item">
                <p>煙火配色</p>
                <SegmentedControl
                  label="煙火配色"
                  value={settings.fireworkTheme}
                  onChange={(fireworkTheme) =>
                    updateSettings({ fireworkTheme })
                  }
                  options={FIREWORK_THEME_OPTIONS}
                />
              </div>
              <div className="holiday-effect-item segmented-item">
                <p>煙火造型</p>
                <SegmentedControl
                  label="煙火造型"
                  value={settings.fireworkStyle}
                  onChange={(fireworkStyle) =>
                    updateSettings({ fireworkStyle })
                  }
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
    </Modal>
  )
}

export default HolidayEffectModal

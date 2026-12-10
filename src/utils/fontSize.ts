/**
 * 全站字體大小（輔助功能）
 *
 * 套用為 <html data-font-size>，由 public/theme.css 調整根元素 font-size（87.5% / 100% / 125%）。
 * 首次繪製前由 index.html 的內嵌腳本先套用一次，避免重整時字體閃跳。
 */
import { getSettings, subscribeSettings } from '@/data/settingsStore'

function applyFontSize(): void {
  document.documentElement.dataset.fontSize = getSettings().fontSize
}

/** 套用字體大小，並在設定改變時即時更新。 */
export function initFontSize(): void {
  applyFontSize()
  subscribeSettings(applyFontSize)
}

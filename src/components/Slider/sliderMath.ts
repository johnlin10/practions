// 預設檔位磁吸強度（0 = 無吸附自由拖動，1 = 最強吸附）
export const DEFAULT_MAGNETIC_STRENGTH = 0.88
const MAGNETIC_EXPONENT = 4.5

export const clamp01 = (value: number): number =>
  Math.min(1, Math.max(0, value))

/**
 * 計算吸附後的視覺進度（0..1）：
 * 每個檔位附近會產生柔和磁力阻力，跨過兩檔中點時自然加速吸向下一檔；
 * 整條曲線在所有位置（含檔位中心與中點）皆連續且單調遞增。
 */
export function applyMagneticSnap(
  rawProgress: number,
  stopCount: number,
  strength = DEFAULT_MAGNETIC_STRENGTH,
): number {
  const clamped = clamp01(rawProgress)
  if (stopCount < 2 || strength <= 0) return clamped

  const m = clamp01(strength)
  const step = 1 / (stopCount - 1)
  const nearestIndex = Math.round(clamped / step)
  const stopCenter = nearestIndex * step
  const halfStep = step / 2

  // u ∈ [-1, 1]：0 在檔位中心，±1 在相鄰兩檔正中間
  const u = (clamped - stopCenter) / halfStep
  const absU = Math.min(1, Math.abs(u))
  const warped =
    Math.sign(u) * ((1 - m) * absU + m * Math.pow(absU, MAGNETIC_EXPONENT))

  return clamp01(stopCenter + warped * halfStep)
}

/** 依原始進度（0..1）取得最近的檔位索引。 */
export function getNearestStopIndex(
  rawProgress: number,
  stopCount: number,
): number {
  if (stopCount <= 1) return 0
  return Math.round(clamp01(rawProgress) * (stopCount - 1))
}

/** 將檔位索引轉為 0..1 進度。 */
export function stopIndexToProgress(index: number, stopCount: number): number {
  if (stopCount <= 1) return 0
  const clampedIndex = Math.min(stopCount - 1, Math.max(0, index))
  return clampedIndex / (stopCount - 1)
}

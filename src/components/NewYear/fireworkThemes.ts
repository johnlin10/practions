import type { FireworkTheme } from '@/types/settings'
import type { ResolvedTheme } from '@/utils/theme'

export type FireworkPaletteColors = [string, string, string, string]

export const FIREWORK_THEME_PALETTES: Record<
  FireworkTheme,
  { light: FireworkPaletteColors; dark: FireworkPaletteColors }
> = {
  champagne: {
    light: ['#c98a12', '#df5a78', '#5b67d8', '#ea7c3c'],
    dark: ['#f2c14e', '#f5829d', '#8b95f6', '#fb9f65'],
  },
  midnight: {
    light: ['#d4941a', '#7c5ce6', '#e64980', '#12b5a6'],
    dark: ['#f4c459', '#a78bfa', '#f472b6', '#2dd4bf'],
  },
  crimson: {
    light: ['#c98a12', '#d9383a', '#e8682c', '#e6a020'],
    dark: ['#f2c14e', '#f86b6b', '#fb923c', '#fcd34d'],
  },
  aurora: {
    light: ['#29a8d6', '#12b5a6', '#7c5ce6', '#5b8def'],
    dark: ['#56bde2', '#2dd4bf', '#a78bfa', '#93c5fd'],
  },
}

export function resolveFireworkPalette(
  colorTheme: FireworkTheme,
  resolvedTheme: ResolvedTheme,
): FireworkPaletteColors {
  if (colorTheme === 'champagne' && typeof document !== 'undefined') {
    const styles = getComputedStyle(document.documentElement)
    const fallback = FIREWORK_THEME_PALETTES.champagne[resolvedTheme]
    return [
      styles.getPropertyValue('--newyear-gold').trim() || fallback[0],
      styles.getPropertyValue('--newyear-rose').trim() || fallback[1],
      styles.getPropertyValue('--newyear-indigo').trim() || fallback[2],
      styles.getPropertyValue('--newyear-amber').trim() || fallback[3],
    ]
  }
  return FIREWORK_THEME_PALETTES[colorTheme][resolvedTheme]
}

import React from 'react'
import {
  WORDMARK_LETTERS,
  WORDMARK_VIEWBOX_HEIGHT,
  WORDMARK_VIEWBOX_WIDTH,
} from './wordmarkData'

/**
 * [component] Wordmark
 * 首頁 Practions 標題字（Montserrat 700 同規格向量版），顏色跟著 currentColor，
 * 供聖誕彩蛋依每個字母的精準上緣曲線貼合積雪，跨系統零字型誤差。
 */
function Wordmark({ className }: { className?: string }): React.ReactElement {
  return (
    <svg
      className={className}
      viewBox={`0 0 ${WORDMARK_VIEWBOX_WIDTH} ${WORDMARK_VIEWBOX_HEIGHT}`}
      fill="currentColor"
      aria-hidden="true"
    >
      {WORDMARK_LETTERS.map((letter) => (
        <path key={letter.char} d={letter.d} />
      ))}
    </svg>
  )
}

export default Wordmark

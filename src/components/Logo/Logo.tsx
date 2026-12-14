import React from 'react'

/**
 * [component] Logo
 * Practions Logo：透明底，方塊顏色跟著 currentColor；外框圓角同 App 圖示
 * 同一頁只放一個（clipPath 的 id 固定）
 */
function Logo({ className }: { className?: string }): React.ReactElement {
  return (
    <svg
      className={className}
      viewBox="0 0 1024 1024"
      fill="currentColor"
      aria-hidden="true"
    >
      <clipPath id="logo-clip">
        <path d="M381.7 0H642.3C786.1 0 868.8 0 946.4 77.6C1024 155.2 1024 237.9 1024 381.7V642.3C1024 786.1 1024 868.8 946.4 946.4C868.8 1024 786.1 1024 642.3 1024H381.7C237.9 1024 155.2 1024 77.6 946.4C0 868.8 0 786.1 0 642.3V381.7C0 237.9 0 155.2 77.6 77.6C155.2 0 237.9 0 381.7 0Z" />
      </clipPath>
      <path
        clipPath="url(#logo-clip)"
        d="M0 0H674V240H392.2C334.5 240 303 240 271.5 271.5C240 303 240 334.5 240 392.2V674H0ZM784 0H1024V240H784ZM380.2 350H674V643.8C674 654.7 674 660.2 667.1 667.1C660.2 674 654.7 674 643.8 674H350V380.2C350 369.3 350 363.8 356.9 356.9C363.8 350 369.3 350 380.2 350ZM784 350H1024V1024H350V784H631.8C689.5 784 721 784 752.5 752.5C784 721 784 689.5 784 631.8ZM0 784H240V1024H0Z"
      />
    </svg>
  )
}

export default Logo

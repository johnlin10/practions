declare module 'virtual:debug-ui' {
  import type { ComponentType } from 'react'
  import type { RouteObject } from 'react-router-dom'

  export const debugRoutes: RouteObject[]
  export const DebugSettingsSection: ComponentType | null
}

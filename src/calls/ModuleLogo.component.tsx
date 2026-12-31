import type { CallModule } from './callTreeTypes'
import { moduleLogos } from './moduleLogos'

interface ModuleLogoProps {
  module: CallModule | null
  size?: number
}

export function ModuleLogo({ module, size = 16 }: ModuleLogoProps) {
  if (!module) {
    return (
      <svg className="module-logo" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.400" aria-hidden="true">
        <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM5.700 5.700l12.600 12.600" />
      </svg>
    )
  }
  const { path } = moduleLogos[module]
  return (
    <svg className="module-logo" width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d={path} />
    </svg>
  )
}

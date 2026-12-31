import type { CallFunction, CallModule } from './callTreeTypes'
import { t } from './texts'

export type ModuleChoice = CallModule | 'auto' | 'none'

export const moduleNames: Record<CallModule, string> = {
  nextjs: 'Next.js',
  react: 'React',
  nestjs: 'NestJS',
  laravel: 'Laravel',
  'laravel-hexagonal': 'Laravel hexagonal',
  'laravel-modular': 'Laravel modular'
}

export const allModules = Object.keys(moduleNames) as CallModule[]

export function fitsModule(functions: CallFunction[], module: CallModule): boolean {
  return functions.some((item) => item.roles[module] !== undefined)
}

export function roleText(item: CallFunction, module: CallModule | null): string {
  const role = module ? item.roles[module] : undefined
  if (!role) return ''
  const key = `role-${role}`
  const text = t(key)
  return text === key ? role : text
}

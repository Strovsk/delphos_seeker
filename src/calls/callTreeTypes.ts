export type CallModule = 'nextjs' | 'react' | 'nestjs' | 'laravel' | 'laravel-hexagonal' | 'laravel-modular'
export type CallKind = 'call' | 'render' | 'new' | 'reference' | 'contains' | 'dispatch'

export interface CallFunction {
  file: string
  name: string
  kind: string
  line: number
  roles: Partial<Record<CallModule, string>>
}

export interface CallLink {
  from: number
  to: number
  kind: CallKind
  line: number
  text: string
}

export interface CallFlow {
  kind: string
  label: string
  entryFile: string
  roots: number[]
  targets: number[]
  calls: number[]
}

export type CallWithoutTargetReason = 'missing' | 'variable' | 'member'

export interface CallWithoutTarget {
  name: string
  line: number
  text: string
  reason: CallWithoutTargetReason
}

export interface FileCalls {
  functions: CallFunction[]
  calls: CallLink[]
  flows: CallFlow[]
  withoutTarget: CallWithoutTarget[]
}

export type CallTreeProblem = 'php' | 'language' | 'outside' | 'unavailable'

export interface CallTreeAnswer {
  module: CallModule | null
  problem: CallTreeProblem | null
  calls: FileCalls | null
}

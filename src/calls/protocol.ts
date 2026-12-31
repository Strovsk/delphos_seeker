import type { CallTreeAnswer } from './callTreeTypes'
import type { ChangedFile } from './changedFile'
import type { FileGraph } from './fileGraphTypes'

export type Reply<Data> = { ok: true; data: Data } | { ok: false; error: string }

export interface ReadProgress {
  processed: number
  total: number
}

export interface PanelState {
  root: string | null
  file: string | null
  opened: number
  version: number
  changed: ChangedFile[]
}

export type HostMessage =
  | { type: 'state'; state: PanelState; stored: Record<string, unknown> }
  | { type: 'progress'; progress: ReadProgress }
  | { type: 'reply'; id: number; reply: Reply<CallTreeAnswer | FileGraph> }

export type PanelMessage =
  | { type: 'ready' }
  | { type: 'calls'; id: number; root: string; file: string }
  | { type: 'graph'; id: number; root: string }
  | { type: 'open'; root: string; file: string }
  | { type: 'drop'; uri: string }
  | { type: 'store'; key: string; value: unknown }

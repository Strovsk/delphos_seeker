import type { CallTreeAnswer } from './callTreeTypes'
import type { FileGraph } from './fileGraphTypes'
import type { ReadProgress, Reply } from './protocol'

declare global {
  interface Window {
    delphos: {
      calls: (root: string, file: string) => Promise<Reply<CallTreeAnswer>>
      graph: (root: string) => Promise<Reply<FileGraph>>
      onProgress: (listen: (progress: ReadProgress) => void) => () => void
      read: (key: string) => unknown
      save: (key: string, value: unknown) => void
    }
  }
}

import type { CallTreeAnswer } from './callTreeTypes'
import type { FileGraph } from './fileGraphTypes'
import type { HostMessage, PanelMessage, PanelState, ReadProgress, Reply } from './protocol'

interface EditorApi {
  postMessage: (message: PanelMessage) => void
}

declare function acquireVsCodeApi(): EditorApi

const editor = acquireVsCodeApi()
const waiting = new Map<number, (reply: Reply<never>) => void>()
const progressListeners = new Set<(progress: ReadProgress) => void>()
const stored = new Map<string, unknown>()
let nextId = 1

export function send(message: PanelMessage): void {
  editor.postMessage(message)
}

function ask<Data>(build: (id: number) => PanelMessage): Promise<Reply<Data>> {
  const id = nextId++
  return new Promise((resolve) => {
    waiting.set(id, resolve)
    send(build(id))
  })
}

window.delphos = {
  calls: (root, file) => ask<CallTreeAnswer>((id) => ({ type: 'calls', id, root, file })),
  graph: (root) => ask<FileGraph>((id) => ({ type: 'graph', id, root })),
  onProgress: (listen) => {
    progressListeners.add(listen)
    return () => {
      progressListeners.delete(listen)
    }
  },
  read: (key) => stored.get(key),
  save: (key, value) => {
    stored.set(key, value)
    send({ type: 'store', key, value })
  }
}

export function connect(onState: (state: PanelState) => void): void {
  window.addEventListener('message', ({ data }: MessageEvent<HostMessage>) => {
    if (data.type === 'progress') progressListeners.forEach((listen) => listen(data.progress))
    if (data.type === 'reply') {
      waiting.get(data.id)?.(data.reply as Reply<never>)
      waiting.delete(data.id)
    }
    if (data.type === 'state') {
      for (const [key, value] of Object.entries(data.stored)) stored.set(key, value)
      onState(data.state)
    }
  })
  send({ type: 'ready' })
}

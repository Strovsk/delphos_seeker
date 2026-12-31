import type { CallFlow } from './callTreeTypes'
import { FileIcon } from './FileIcon.component'
import { fileName } from './names'

const drawings: Record<string, string> = {
  page: 'M3.500 4.500h17v15h-17zM3.500 9h17',
  route: 'M12 2.500L21.500 12 12 21.500 2.500 12zM8 12h8M13 9l3 3-3 3',
  command: 'M3.500 4.500h17v15h-17zM7 9l3 3-3 3M12.500 15H17',
  job: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3.500 2'
}

export function EntryGlyph({ flow }: { flow: CallFlow }) {
  const { kind, entryFile } = flow
  const drawing = drawings[kind]
  if (!drawing) return <FileIcon name={fileName(entryFile)} size={18} />
  return (
    <svg className="entry-glyph" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.400" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={drawing} />
    </svg>
  )
}

import { useMemo } from 'react'
import type { CallModule, FileCalls } from './callTreeTypes'
import type { ChangedFile } from './changedFile'
import { useStoredState } from './useStoredState'
import { CallDetail } from './CallDetail.component'
import { FlowBar } from './FlowBar.component'
import { FlowWindow } from './FlowWindow.component'
import { LevelBar } from './LevelBar.component'
import { ModulePicker } from './ModulePicker.component'
import type { ModuleChoice } from './modules'
import { TreeStage } from './TreeStage.component'
import { useTreeState } from './useTreeState'
import { ViewPicker, type CallView } from './ViewPicker.component'
import { WithoutTarget } from './WithoutTarget.component'

interface CallTreeProps {
  path: string
  file: string
  calls: FileCalls
  detected: CallModule | null
  changed: ChangedFile[]
  view: CallView
  onView: (view: CallView) => void
  onOpen: (file: string) => void
  onFocus: (file: string) => void
}

export function CallTree({ path, file, calls, detected, changed, view, onView, onOpen, onFocus }: CallTreeProps) {
  const [choice, setChoice] = useStoredState<ModuleChoice>(`delphos.module.${path}`, 'auto')
  const changes = useMemo(() => new Map(changed.map((item) => [item.path, item])), [changed])
  const module = choice === 'auto' ? detected : choice === 'none' ? null : choice
  const tree = useTreeState(calls, view, module)
  return (
    <div className="call-tree">
      <FlowBar tree={tree}>
        <ModulePicker choice={choice} detected={detected} functions={calls.functions} onChoose={setChoice} />
        <WithoutTarget file={file} calls={calls.withoutTarget} />
      </FlowBar>
      <LevelBar tree={tree}>
        <ViewPicker view={view} onChoose={onView} />
      </LevelBar>
      <TreeStage key={view} file={file} tree={tree} module={module} changes={changes} />
      <CallDetail file={file} tree={tree} module={module} onOpen={onOpen} onFocus={onFocus} />
      {tree.flowWindow.isOpen && <FlowWindow tree={tree} />}
    </div>
  )
}

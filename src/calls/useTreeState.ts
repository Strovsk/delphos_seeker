import { useCallback, useMemo, useState } from 'react'
import type { CallModule, FileCalls } from './callTreeTypes'
import { callGraph, hasTests, insideFile, onlyTests } from './callGraph'
import { shortName } from './nodeDetail'
import { laneLayout } from './laneModel'
import { fitsModule } from './modules'
import { columnLayout } from './columnModel'
import { layoutWithFlow } from './flowLayout'
import { useFlowChoice } from './useFlowChoice'
import { useFlowWindow } from './useFlowWindow'
import { centerId, type TreeOptions } from './treeModel'
import type { CallView } from './ViewPicker.component'

const shownFunctions = 8
const none: ReadonlySet<number> = new Set()

export function useTreeState(calls: FileCalls, view: CallView, module: CallModule | null) {
  const [withTests, setWithTests] = useState(false)
  const [toggled, setToggled] = useState<ReadonlyMap<string, boolean>>(new Map())
  const [uncut, setUncut] = useState<ReadonlySet<string>>(new Set())
  const [allOpen, setAllOpen] = useState(false)
  const [onlyChanged, setOnlyChanged] = useState(false)
  const [functionName, setFunctionName] = useState<string | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  const [wantsHidden, setHidesRest] = useState(false)
  const [isSearchOpen, setSearchOpen] = useState(false)
  const [searchText, setSearchText] = useState('')

  const testsOnly = onlyTests(calls)
  const showsTests = withTests || testsOnly
  const graph = useMemo(() => callGraph(calls, showsTests), [calls, showsTests])
  const choice = useFlowChoice(graph)
  const { chosen } = choice
  const flowWindow = useFlowWindow(graph, chosen)
  const hasHighlight = chosen.size > 0 || focused !== null
  if (wantsHidden && !hasHighlight) setHidesRest(false)

  const functions = useMemo(() => {
    const flowsOf = (id: number) => graph.flows.flatMap((item, index) => (item.targets.includes(id) ? [index] : []))
    const named = graph.targets.filter((id) => calls.functions[id].name !== '')
    const linked = named.filter((id) => graph.incoming[id].length + graph.outgoing[id].length > 0)
    return linked.map((id) => ({ id, name: calls.functions[id].name, shownName: shortName(calls.functions[id].name, calls.functions[id].file), flows: flowsOf(id) }))
  }, [graph, calls])
  const shown = functions.slice(0, shownFunctions)
  const hiddenFunctions = functions.length - shown.length
  const lines = shown.length + (hiddenFunctions > 0 ? 1 : 0)

  const build = useCallback((options: TreeOptions) => {
    if (view !== 'lanes') return columnLayout(graph, lines, options)
    const laneModule = module && fitsModule(calls.functions, module) ? module : null
    return laneLayout(graph, lines, options, laneModule)
  }, [graph, lines, view, module, calls])
  const options = useMemo(() => ({ toggled, uncut, allOpen, chosen: none, kept: null, held: null }), [toggled, uncut, allOpen])
  const still = useMemo(() => build(options), [build, options])
  const layout = useMemo(() => layoutWithFlow(build, options, still, chosen), [build, options, still, chosen])

  const functionScope = useMemo(() => {
    const chosen = functions.find((item) => item.name === functionName)
    if (!chosen) return null
    const flows = new Set(graph.flows.map((_flow, index) => index))
    return { in: new Set(insideFile(graph, 'in', [chosen.id], flows)), out: new Set(insideFile(graph, 'out', [chosen.id], flows)) }
  }, [functions, functionName, graph])

  const toggle = useCallback((id: string, open: boolean) => setToggled((current) => new Map(current).set(id, open)), [])
  const uncover = useCallback((id: string) => setUncut((current) => new Set(current).add(id)), [])
  const { toggleFlow: switchFlow } = choice
  const toggleFlow = useCallback((index: number) => {
    setFocused(null)
    switchFlow(index)
  }, [switchFlow])
  const flowFilter = useMemo(() => ({ chosen, toggleFlow }), [chosen, toggleFlow])
  const markFlows = (indexes: number[], isOn: boolean) => {
    setFocused(null)
    choice.markFlows(indexes, isOn)
  }
  const clearFlows = () => {
    setFocused(null)
    choice.clearFlows()
  }
  const chooseFunction = (name: string | null) => {
    setFocused(null)
    setFunctionName(name)
  }
  const pick = useCallback((id: string) => {
    setPicked(id)
    setFocused((current) => (current === id || id === centerId ? null : id))
  }, [])
  const unfocus = useCallback(() => setFocused(null), [])
  const toggleAll = () => {
    setToggled(new Map())
    setAllOpen(!allOpen)
  }
  const reveal = (files: string[]) => {
    const open = build({ ...options, toggled: new Map(), allOpen: true })
    const shownFiles = new Set(open.nodes.map((node) => node.file))
    const cutKeys = open.nodes.filter((node) => node.hidden > 0).map((node) => node.hiddenKey)
    const isCut = files.some((file) => !shownFiles.has(file))
    setToggled(new Map())
    setAllOpen(true)
    if (isCut) setUncut((current) => new Set([...current, ...cutKeys]))
  }
  return {
    isSearchOpen, setSearchOpen, searchText, setSearchText, reveal,
    graph, layout, chosen, toggleFlow, markFlows, clearFlows, flowWindow, flowFilter, hasHighlight, hidesRest: wantsHidden && hasHighlight, setHidesRest, functions: shown, hiddenFunctions, functionName, chooseFunction, functionScope,
    toggle, uncover, allOpen, toggleAll, onlyChanged, setOnlyChanged, picked, pick, focused, unfocus,
    canShowTests: hasTests(calls) && !testsOnly, withTests, setWithTests
  }
}

export type TreeState = ReturnType<typeof useTreeState>

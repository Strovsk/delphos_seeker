import { useCallback, useDeferredValue, useMemo, useRef, useState, type RefObject } from 'react'
import { searchWords } from './search'
import { closedFiles, everyVisit, foundNodes } from './nodeSearch'
import { useFindShortcut } from './useFindShortcut'
import type { TreeState } from './useTreeState'

export function useNodeSearch(stage: RefObject<HTMLElement | null>, tree: TreeState, gone: ReadonlySet<string>, file: string, goTo: (id: string) => void) {
  const { graph, layout, isSearchOpen, setSearchOpen, searchText, setSearchText, reveal } = tree
  const input = useRef<HTMLInputElement>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const visited = useRef<string | null>(null)
  const wanted = useDeferredValue(searchText.trim())
  const isSearching = wanted !== ''
  const visits = useMemo(() => (isSearching ? everyVisit(graph) : []), [graph, isSearching])
  const matches = useMemo(() => searchWords(wanted), [wanted])
  const list = useMemo(() => (isSearching ? foundNodes(graph, layout, gone, file, matches) : []), [graph, layout, gone, file, matches, isSearching])
  const closed = useMemo(() => (isSearching ? closedFiles(graph, layout, visits, matches) : []), [graph, layout, visits, matches, isSearching])
  const found = useMemo(() => (isSearching ? new Set(list) : null), [list, isSearching])
  const current = chosen !== null && list.includes(chosen) ? chosen : (list[0] ?? null)

  const write = (text: string) => {
    visited.current = null
    setChosen(null)
    setSearchText(text)
  }
  const open = useCallback(() => {
    setSearchOpen(true)
    input.current?.select()
  }, [setSearchOpen])
  useFindShortcut(stage, open)
  const close = () => {
    write('')
    setSearchOpen(false)
  }
  const step = (by: number) => {
    if (current === null) return
    const place = (list.indexOf(current) + by + list.length) % list.length
    const next = visited.current === current ? list[place] : current
    visited.current = next
    setChosen(next)
    goTo(next)
  }
  return {
    input, isOpen: isSearchOpen, close,
    text: searchText, write, step, found, current, isSearching,
    at: current === null ? 0 : list.indexOf(current) + 1,
    count: list.length,
    closed: closed.length,
    openClosed: () => reveal(closed)
  }
}

export type NodeSearchState = ReturnType<typeof useNodeSearch>

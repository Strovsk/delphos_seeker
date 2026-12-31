import { useState } from 'react'

export function useStoredState<Value>(key: string, initial: Value): [Value, (value: Value) => void] {
  const [value, setValue] = useState<Value>(() => (window.delphos.read(key) as Value | undefined) ?? initial)
  const save = (next: Value) => {
    setValue(next)
    window.delphos.save(key, next)
  }
  return [value, save]
}

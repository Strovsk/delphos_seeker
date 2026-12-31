import { splitName } from './names'

export function CutName({ name }: { name: string }) {
  const { start, end } = splitName(name)
  return (
    <span className="dx-name">
      <span className="dx-name__start">{start}</span>
      <span className="dx-name__end">{end}</span>
    </span>
  )
}

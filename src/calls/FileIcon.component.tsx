const longest = 4

export function FileIcon({ name, size = 18 }: { name: string; size?: number }) {
  const extension = name.slice(name.lastIndexOf('.') + 1).slice(0, longest)
  return (
    <svg className="file-mark" width={size} height={size} viewBox="0 0 18 18" fill="none" stroke="currentColor" aria-hidden="true">
      <path d="M.5 .5h17v17H.5z" />
      <text x="9" y="11.700" textAnchor="middle" fill="currentColor" stroke="none" fontSize={extension.length > 2 ? 6.5 : 8}>{extension.toUpperCase()}</text>
    </svg>
  )
}

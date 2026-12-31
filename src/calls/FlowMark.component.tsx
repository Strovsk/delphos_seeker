const shapes = [
  'M5 1a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  'M5 .8L9.400 8.800H.6z',
  'M1.400 1.400h7.200v7.200H1.400z',
  'M5 .4L9.600 5 5 9.600.4 5z',
  'M.6 1.200h8.800L5 9.200z',
  'M5 .5l4 2.250v4.500L5 9.500 1 7.250v-4.500z'
]

export function FlowMark({ flow }: { flow: number }) {
  const isHollow = Math.floor(flow / shapes.length) % 2 === 1
  return (
    <svg className="flow-mark" width="10" height="10" viewBox="0 0 10 10" fill={isHollow ? 'none' : 'currentColor'} stroke="currentColor" strokeWidth="1" strokeLinejoin="round" aria-hidden="true">
      <path d={shapes[flow % shapes.length]} />
    </svg>
  )
}

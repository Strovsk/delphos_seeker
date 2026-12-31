const paths = {
  home: 'M4 11l8-7 8 7v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  uncommitted: 'M6 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM6 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM18 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM6 7v10M18 10c0 4-6 3-11 7',
  graph: 'M12 21V11M12 11L6 6M12 11l6-5M12 15l-5-2M5 3.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM19 3.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM6 11.500a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3z',
  inspect: 'M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM20 20l-4.700-4.700M4 10.500h3.500M13.500 10.500H17M10.500 8.500a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  branch: 'M6 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM6 17a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM18 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM6 7v10M18 9c0 5-7 3-11 8',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  commit: 'M12 8.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7zM3 12h5.500M15.500 12H21',
  tree: 'M5 5h6M9 12h10M9 19h10M5 5v14h4M5 12h4',
  list: 'M5 6h14M5 12h14M5 18h14',
  fold: 'M6 4l6 5 6-5M6 20l6-5 6 5M5 12h14',
  filter: 'M4 6h16l-6 7v5l-4 2v-7z',
  split: 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM12 5v14',
  inline: 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM7 10h10M7 14h10',
  alert: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  test: 'M10 4v5l-5 9a1.500 1.500 0 0 0 1.300 2.200h11.400A1.500 1.500 0 0 0 19 18l-5-9V4M8.500 4h7M7.500 15h9',
  calls: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM4.800 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM19.500 5.500a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM14.500 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM6.400 7.300l3 2.500M17.700 8.500l-2.800 1.800M14 18.100l-.9-2.800',
  preview: 'M2.500 12s3.500-6.500 9.500-6.500S21.500 12 21.500 12s-3.500 6.500-9.500 6.500S2.500 12 2.500 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  hidden: 'M4 4l16 16M9.900 5.700A9.800 9.800 0 0 1 12 5.500c6 0 9.500 6.500 9.500 6.500a17 17 0 0 1-3 3.700M6.200 7.700A16.500 16.500 0 0 0 2.500 12S6 18.500 12 18.500c1.500 0 2.900-.4 4.100-1M9.900 9.900a3 3 0 0 0 4.200 4.200',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  wave: 'M4 14c3-5 5-5 8-2s5 3 8-2',
  focus: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v3M12 18v3M3 12h3M18 12h3'
}

export type GlyphName = keyof typeof paths

export function Glyph({ name, size = 16, weight = 1.4 }: { name: GlyphName; size?: number; weight?: number }) {
  return (
    <svg className="dx-glyph" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  )
}

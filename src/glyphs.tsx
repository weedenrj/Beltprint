const paths = {
  grip: 'M9 5h.3M15 5h.3M9 12h.3M15 12h.3M9 19h.3M15 19h.3',
  down: 'm6 9 6 6 6-6',
  up: 'm6 15 6-6 6 6',
  left: 'm15 6-6 6 6 6',
  right: 'm9 6 6 6-6 6',
  minus: 'M5 12h14',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  alert: 'M12 3.5 22 20H2ZM12 10v4.5m0 2.6v.1',
  area: 'M4 8V4h4m3 0h2m3 0h4v4m0 3v2m0 3v4h-4m-3 0h-2m-3 0H4v-4m0-3v-2',
  close: 'm6 6 12 12M6 18 18 6',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  io: 'M3 7h17m-5-5 5 5-5 5m6 5H4l5 5m-5-5 5-5',
  target: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
  plus: 'M5 12h14M12 5v14',
  import: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  export: 'M12 15V3m5 5-5-5-5 5M4 15v5h16v-5',
  blocks: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  book: 'M4 5q0-2 2-2h13v18H6q-2 0-2-2Zm0 14q0-2 2-2h13M8 7h7M8 10h4',
  search: 'M17 10a7 7 0 1 0-14 0 7 7 0 0 0 14 0Zm-2 5 6 6',
  grid: 'M3 7h18M3 17h18M7 3v18M17 3v18',
  list: 'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
  undo: 'M8 5 3 10l5 5M4 10h10q6 0 6 6v2',
  redo: 'm16 5 5 5-5 5m4-5H10q-6 0-6 6v2',
  pointer: 'M4 3 20 11l-7 2 5 6-3 2-5-7-4 6Z',
  hand: 'M7 12V6a1.5 1.5 0 1 1 3 0v5-7a1.5 1.5 0 1 1 3 0v7-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 1 1 3 0v7a7 7 0 0 1-13 4l-4-6a1.7 1.7 0 0 1 3-1l2 2Z',
  pick: 'M4 17 14 7l3 3L7 20H4Zm8-12 7 7m-5-5 4-4a2 2 0 0 1 3 3l-4 4M4 20l-1 1',
  eraser: 'm3 14 11-11q1-1 2 0l5 5q1 1 0 2L11 20H8l-5-5q-1-1 0-1Zm5-5 7 7m-4 4h10',
  rotate: 'M20 10a8 8 0 1 0 0 5m0-11v6h-6',
  fit: 'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5',
  keyboard:
    'M2 5h20v14H2zM6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8',
  copy: 'M9 9h12v12H9zM5 15H3V3h12v2',
  trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  pen: 'M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4',
  link: 'M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4L12 5.6M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2',
  more: 'M5 12h.1M12 12h.1M19 12h.1',
  globe:
    'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM3.5 9h17M3.5 15h17M12 3c-6 5-6 13 0 18 6-5 6-13 0-18Z',
  agent: 'M12 3v4M5 8h14v11H5zM2 12v4M22 12v4M9 12.5v1.5M15 12.5v1.5',
}
export type GlyphName = keyof typeof paths
export function Glyph({ id, size = 18 }: { id: GlyphName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[id]} />
    </svg>
  )
}

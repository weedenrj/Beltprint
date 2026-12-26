// The short facts a library row shows, and the small map beside it.
import { bounds, empty, pages, rect, starter } from './blueprint'
import { newBook } from './book'
import { parts } from './data'
import { buildLine, parseGoal } from './goals'
import { productionSummary } from './rates'
import type { Blueprint, Document } from './types'

// Raise this when a calculation or a name below changes, so saved rows are described again.
export const summaryVersion = 1
export type Sheet = {
  name: string
  icon: string
  out: string
  item?: string
  machines: [name: string, count: number][]
  size: [w: number, h: number]
}
export type Summary = Sheet & {
  version: number
  book: boolean
  pages: number
  // One for each page of a book
  sheets?: Sheet[]
}

// Rows show names from any player, so none of them may fill the list.
const short = (text: string) => text.slice(0, 200)
const isMachine = (name: string) => {
  const p = parts.get(name)
  return p
    ? !!(p.categories || p.mining || p.lab || p.boiler)
    : /^[\w-]{1,80}(-furnace|-mining-drill)$/.test(name)
}
function count(sheets: Blueprint[]) {
  const counts = new Map<string, number>()
  for (const sheet of sheets)
    for (const { name } of sheet.entities || [])
      if (isMachine(name)) counts.set(name, (counts.get(name) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 2)
}
const size = (bp: Blueprint): Sheet['size'] => {
  const { w, h } = bounds(bp)
  return [w, h]
}

export function describe({ root, preferences }: Pick<Document, 'root' | 'preferences'>): Summary {
  const list = pages(root)
  const sheets = list.map((bp, i): Sheet => {
    const { out, icon, item } = productionSummary(root, i, preferences)
    const [w, h] = size(bp)
    return {
      name: short(bp.label || (root.blueprint_book ? 'Page ' + (i + 1) : 'Untitled blueprint')),
      icon: short(bp.icons?.[0]?.signal?.name || icon || 'blueprint'),
      out: w ? out : 'Empty',
      item,
      machines: count([bp]),
      size: [w, h],
    }
  })
  const book = root.blueprint_book
  if (!book) return { ...sheets[0], version: summaryVersion, book: false, pages: 1 }
  return {
    version: summaryVersion,
    name: short(book.label || 'Untitled book'),
    icon: short(book.icons?.[0]?.signal?.name || 'blueprint-book'),
    out: sheets.length + (sheets.length === 1 ? ' page' : ' pages'),
    machines: count(list),
    size: sheets[0].size,
    book: true,
    pages: sheets.length,
    sheets,
  }
}

// Everyone can open these two. Editing one saves a copy.
export function starters(): (Pick<Document, 'root' | 'preferences'> & { id: string })[] {
  const target = '50 red chips/min'
  const red = empty('Red circuits')
  Object.assign(red.blueprint, buildLine(parseGoal(target)!))
  return [
    { id: 'green-circuits', root: starter(), preferences: {} },
    {
      id: 'starter-book',
      root: newBook('Starter book', [starter(), red]),
      preferences: { goals: { 1: target } },
    },
  ]
}

const floor = '#8a8783'
function color(name: string) {
  if (name.endsWith('belt') || name.endsWith('splitter')) {
    if (name.startsWith('express-')) return '#4aa3d9'
    return name.startsWith('fast-') ? '#d9534a' : '#d9a441'
  }
  if (name.endsWith('inserter')) return '#efe6c8'
  if (name.startsWith('assembling-machine-')) return '#6f93b8'
  if (name.endsWith('-furnace')) return '#c08552'
  if (['chemical-plant', 'oil-refinery', 'pumpjack'].includes(name)) return '#5fae7a'
  if (name.endsWith('mining-drill')) return '#c9a653'
  if (name.endsWith('electric-pole') || name === 'substation') return '#e09a3a'
  if (/pipe|pump|storage-tank/.test(name)) return '#8d7fd0'
  if (name === 'lab') return '#dcdce6'
  if (name.endsWith('chest')) return '#a07f4f'
  if (name.startsWith('factory-')) return '#9aa0aa'
  return floor
}
// A footprint map of one page. A crowded page is drawn on a grid of up to 80 by 80 squares with one
// part in each, so its picture stays small.
export function preview(bp: Blueprint) {
  const box = bounds(bp)
  const side = Math.max(box.w, box.h, 1)
  const pad = side * 0.05
  const crowded = (bp.entities?.length ?? 0) + (bp.tiles?.length ?? 0) > 5000
  const square = Math.ceil(side / 80)
  const taken = new Set<string>()
  const n = (v: number) => String(Math.round(v * 100) / 100)
  // The floor comes first, so everything else is drawn over it.
  const paths = new Map([[floor, '']])
  function add(fill: string, x: number, y: number, w: number, h: number) {
    if (crowded) {
      const column = Math.floor((x - box.x) / square)
      const row = Math.floor((y - box.y) / square)
      if (taken.has(column + ',' + row)) return
      taken.add(column + ',' + row)
      x = box.x + column * square
      y = box.y + row * square
      w = Math.max(w, square)
      h = Math.max(h, square)
    }
    paths.set(fill, (paths.get(fill) ?? '') + `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z`)
  }
  for (const e of bp.entities || []) {
    const r = rect(e)
    add(color(e.name), r.x, r.y, r.w - 0.12, r.h - 0.12)
  }
  for (const { position: p } of bp.tiles || []) add(floor, p.x, p.y, 1, 1)
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(box.x - pad)} ${n(box.y - pad)} ${n(box.w + pad * 2)} ${n(box.h + pad * 2)}">` +
    [...paths].map(([fill, d]) => `<path fill="${fill}" d="${d}"/>`).join('') +
    '</svg>'
  )
}

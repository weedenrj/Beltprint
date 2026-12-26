// How agents write a factory: whole tiles counted from the top left corner of each part, compass
// directions, and rows of equal parts folded into one line.
import {
  belt,
  directionOf,
  facing,
  hasRecipe,
  isArm,
  names,
  recipesFor,
  rect,
  size,
  spatialIndex,
} from './blueprint'
import { filterItems } from './catalog'
import { parts, recipes, terrain } from './data'
import type { Blueprint, Entity, Placed, Point, Rect, Tile } from './types'
import { wireReach, wiring } from './wires'

export const compass = ['north', 'east', 'south', 'west'] as const
// Agents can't change or check a page with more parts than this. It would keep the server too long.
export const crowd = 50_000
export type PartSpec = Point & {
  name: string
  facing?: (typeof compass)[number]
  // Rails and trains turn in sixteenths
  direction?: number
  recipe?: string
  filter?: string
  end?: 'entrance' | 'exit'
  mirror?: boolean
  // Size of a patch of floor
  w?: number
  h?: number
  repeat?: { count: number; dx?: number; dy?: number }
}

const isTunnel = (name: string) => name.endsWith('underground-belt')
export const needsFacing = (name: string) =>
  belt(name) ||
  isTunnel(name) ||
  name.endsWith('splitter') ||
  isArm(name) ||
  name === 'pump' ||
  name === 'pipe-to-ground'

const slug = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
export function closest(name: string, list: string[]) {
  const words = slug(name).split('-').filter(Boolean)
  return list
    .map((id) => ({
      id,
      score: words.filter((word) => id.includes(word)).length / id.split('-').length,
    }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map(({ id }) => id)
}
export function known(name: string, list: string[], what: string) {
  const id = slug(name)
  if (list.includes(id)) return id
  const near = closest(id, list)
  throw Error(
    `Unknown ${what} "${name}".` + (near.length ? ` Did you mean ${near.join(', ')}?` : ''),
  )
}

function repeated({ x, y, repeat }: PartSpec) {
  const { count = 1, dx = 0, dy = 0 } = repeat ?? {}
  if (count > 1 && !dx && !dy) throw Error('`repeat` needs dx or dy.')
  return Array.from({ length: count }, (_, i) => ({ x: x + dx * i, y: y + dy * i }))
}

function toEntities(spec: PartSpec) {
  const name = known(spec.name, names, 'part')
  const part = parts.get(name)
  if (needsFacing(name) && !spec.facing)
    throw Error(`${name} at ${spec.x},${spec.y} needs \`facing\`.`)
  const turn = spec.facing ? compass.indexOf(spec.facing) * 4 : (spec.direction ?? 0)
  const extra: Partial<Entity> = {}
  if (spec.recipe) {
    const recipe = known(spec.recipe, [...recipes.keys()], 'recipe')
    if (!hasRecipe(name)) throw Error(`${name} doesn't take a recipe.`)
    if (!recipesFor(name).includes(recipe)) {
      const makers = [...parts.keys()].filter((id) => recipesFor(id).includes(recipe))
      throw Error(`${name} can't make ${recipe}. Use ${makers.join(', ')}.`)
    }
    extra.recipe = recipe
  }
  if (spec.filter) {
    if (!isArm(name)) throw Error('Only inserters take a filter.')
    extra.use_filters = true
    extra.filter_mode = 'whitelist'
    extra.filters = [{ index: 1, name: known(spec.filter, filterItems, 'item') }]
  }
  if (isTunnel(name)) extra.type = spec.end === 'exit' ? 'output' : 'input'
  if (spec.mirror && part?.mirror) extra.mirror = true
  // The game stores the side an inserter picks from. Agents say where items go.
  const turned = { name, ...facing(name, isArm(name) ? (turn + 8) % 16 : turn) }
  const [w, h] = size(turned)
  return repeated(spec).map(({ x, y }): Placed & Partial<Entity> => {
    if (!part?.vehicle && !(Number.isInteger(x) && Number.isInteger(y)))
      throw Error(`${name} at ${x},${y} must sit on whole tiles.`)
    if (part?.grid === 2 && (x % 2 || y % 2))
      throw Error(`${name} at ${x},${y} must start on even tiles.`)
    return { ...turned, position: { x: x + w / 2, y: y + h / 2 }, ...extra }
  })
}

const touches = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
const tileKey = ({ x, y }: Point) => x + ',' + y
export const at = (e: Placed) => {
  const { x, y } = rect(e)
  return `${e.name} at ${x},${y}`
}

// Clear areas first, then add parts. Nothing changes unless every part fits.
export function applyLayout(
  bp: Blueprint,
  { remove = [], add = [] }: { remove?: Rect[]; add?: PartSpec[] },
) {
  const clear = (r: Rect) => remove.some((area) => touches(r, area))
  const kept = (bp.entities || []).filter((e) => !clear(rect(e)))
  const tiles = new Map<string, Tile>()
  for (const tile of bp.tiles || [])
    if (!clear({ ...tile.position, w: 1, h: 1 })) tiles.set(tileKey(tile.position), tile)
  const grid = spatialIndex(kept)
  const added: Entity[] = []
  const problems: string[] = []
  for (const spec of add) {
    try {
      if (terrain.has(slug(spec.name))) {
        const { w = 1, h = 1 } = spec
        for (const { x, y } of repeated(spec))
          for (let i = 0; i < w * h; i++) {
            const position = { x: x + (i % w), y: y + Math.floor(i / w) }
            tiles.set(tileKey(position), { name: slug(spec.name), position })
          }
        continue
      }
      for (const part of toEntities(spec)) {
        const other = grid.blocker(part)
        if (other) throw Error(`${at(part)} overlaps ${at(other)}.`)
        const entity: Entity = { ...part, entity_number: grid.next() }
        grid.insert(entity)
        added.push(entity)
      }
    } catch (error) {
      problems.push((error as Error).message)
      if (problems.length > 7) break
    }
  }
  if (problems.length) throw Error('Nothing changed. ' + problems.join('\n'))

  const removed = (bp.entities?.length || 0) - kept.length
  const ids = new Set(kept.map((e) => e.entity_number))
  if (bp.wires) bp.wires = bp.wires.filter(([a, , b]) => ids.has(a) && ids.has(b))
  if (tiles.size || bp.tiles) bp.tiles = [...tiles.values()]
  bp.entities = kept
  // Poles join one at a time in reading order, so a row becomes a chain.
  const poles = added
    .filter((e) => wireReach(e.name))
    .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)
  const wire = wiring(bp)
  for (const pole of poles) {
    kept.push(pole)
    wire(pole)
  }
  for (const e of added) if (!wireReach(e.name)) kept.push(e)
  return { added: added.length, removed }
}

function toSpec(e: Entity): PartSpec {
  const { x, y } = rect(e)
  const direction = isArm(e.name) ? (directionOf(e) + 8) % 16 : directionOf(e)
  const spec: PartSpec = { name: e.name, x, y }
  if (direction % 4) spec.direction = direction
  else if (direction || needsFacing(e.name)) spec.facing = compass[direction / 4]
  if (e.recipe) spec.recipe = e.recipe
  if (e.use_filters && e.filters?.[0]?.name) spec.filter = e.filters[0].name
  if (isTunnel(e.name)) spec.end = e.type === 'output' ? 'exit' : 'entrance'
  if (e.mirror) spec.mirror = true
  return spec
}

// Fold evenly spaced parts into runs, along rows first and then down columns.
function fold(specs: PartSpec[]) {
  for (const [along, across, step] of [
    ['x', 'y', 'dx'],
    ['y', 'x', 'dy'],
  ] as const) {
    const lines = new Map<string, PartSpec[]>()
    const result: PartSpec[] = []
    for (const spec of specs) {
      if (spec.repeat) {
        result.push(spec)
        continue
      }
      const key = JSON.stringify({ ...spec, x: 0, y: 0, [across]: spec[across] })
      if (!lines.has(key)) lines.set(key, [])
      lines.get(key)!.push(spec)
    }
    for (const line of lines.values()) {
      line.sort((a, b) => a[along] - b[along])
      for (let i = 0; i < line.length;) {
        const gap = i + 1 < line.length ? line[i + 1][along] - line[i][along] : 0
        let end = i + 1
        while (gap && end < line.length && line[end][along] - line[end - 1][along] === gap) end++
        if (end - i > 2) {
          result.push({ ...line[i], repeat: { count: end - i, [step]: gap } })
          i = end
        } else result.push(line[i++])
      }
    }
    specs = result
  }
  return specs.sort((a, b) => a.y - b.y || a.x - b.x)
}

// Floors read better as rectangles.
function patches(tiles: Tile[]) {
  const sorted = [...tiles].sort(
    (a, b) => a.position.y - b.position.y || a.position.x - b.position.x,
  )
  const rows: Required<Pick<PartSpec, 'name' | 'x' | 'y' | 'w' | 'h'>>[] = []
  for (const { name, position } of sorted) {
    const last = rows.at(-1)
    if (last?.name === name && last.y === position.y && last.x + last.w === position.x) last.w++
    else rows.push({ name, ...position, w: 1, h: 1 })
  }
  const open = new Map<string, (typeof rows)[number]>()
  return rows.filter((row) => {
    const key = [row.name, row.x, row.w].join()
    const above = open.get(key)
    if (above && above.y + above.h === row.y) {
      above.h++
      return false
    }
    open.set(key, row)
    return true
  })
}

export function readLayout(bp: Blueprint, area?: Rect): PartSpec[] {
  const entities = (bp.entities || []).filter((e) => !area || touches(rect(e), area))
  const tiles = (bp.tiles || []).filter(
    (t) => !area || touches({ ...t.position, w: 1, h: 1 }, area),
  )
  return [...patches(tiles), ...fold(entities.map(toSpec))]
}

// Everything the editor knows and can do. React draws the controls and the canvas paints itself.
import type { Design } from '../../shared/api'
import {
  belt,
  bounds,
  directionOf,
  facing,
  isArm,
  hasRecipe,
  label,
  pages,
  ports,
  rect,
  size,
  spatialIndex,
} from '../../shared/blueprint'
import type { SpatialIndex } from '../../shared/blueprint'
import { editPages, relabel } from '../../shared/book'
import type { PageEdit } from '../../shared/book'
import { parts, terrain } from '../../shared/data'
import { fluidNetwork } from '../../shared/fluids'
import { buildLine, linePorts, parseGoal } from '../../shared/goals'
import { isMine, pageProduction } from '../../shared/rates'
import type { PageProduction } from '../../shared/rates'
import type {
  Badge,
  Blueprint,
  Entity,
  PageSettings,
  Placed,
  Point,
  Preferences,
  Rect,
  Root,
} from '../../shared/types'
import { wirePole } from '../../shared/wires'
import { rename } from '../router'
import { announce, notify } from '../ui'
import { createRenderer } from './render'
import type { Scene, View } from './render'
import { reportFor } from './report'
import type { Report } from './report'
import { Saving } from './saving'

export type Tool = 'select' | 'hand' | 'area' | 'erase' | 'pick' | 'place'
export type Brush = Omit<Placed, 'position'> & Partial<Entity>
export type Window =
  | { kind: 'name'; page: boolean }
  | { kind: 'choose'; filter: boolean }
  | { kind: 'copy'; root: Root }
  | { kind: 'export' | 'import' | 'help' | 'credits' }
// One press of a tool, from the first tile it changes to the last
export type Stroke = { type: Tool; done?: boolean; last?: Entity }
type History = { back: string[]; forward: string[] }

const isTunnel = (name = '') => name.endsWith('underground-belt')
const compassPoints = [
  'north',
  'northeast',
  'east',
  'southeast',
  'south',
  'southwest',
  'west',
  'northwest',
]
const fixedShapes =
  /assembling|pole|substation|chest|lab|furnace|solar|accumulator|lamp|radar|roboport|panel|factory/
// Which way a part points, for the hint and for screen readers
export function heading(e: Omit<Placed, 'position'>) {
  if (terrain.has(e.name)) return 'paint floor'
  if (fixedShapes.test(e.name)) return ''
  const q = Math.round(directionOf(e) / 2) % 8
  return isArm(e.name) ? 'drops ' + compassPoints[(q + 4) % 8] : 'facing ' + compassPoints[q]
}
const defaultDirection = (name: string) =>
  belt(name) || name.endsWith('splitter') || isTunnel(name) ? 4 : 0
const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
const gridStep = (group: Iterable<Entity>) =>
  [...group].some((e) => parts.get(e.name)?.grid === 2) ? 2 : 1

export class Editor {
  root: Root
  preferences: Preferences
  page = 0
  bp!: Blueprint
  saving: Saving

  tool: Tool = 'select'
  brush: Brush | null = null
  selection = new Set<Entity>()
  hover: Entity | null = null
  // Tile under the pointer, and the tile the keyboard is on
  mouse: Point | null = null
  cursor: Point | null = null
  preview: Placed[] = []
  invalid = false
  marquee: Rect | null = null
  dragging: Set<Entity> | null = null
  filter: string | null = null
  // Material a control in the panel points at
  pointed: string | null = null
  readout = ''

  panel = false
  // Whether the panel shows the form for a target
  targeting = false
  palette = false
  list = false
  window: Window | null = null

  view: View = { x: 0, y: 0, scale: 36, w: 0, h: 0, grid: true, alt: true }
  autoFit = true
  // Space the title bar and the panel cover, measured by the page
  clearance = () => ({ left: 16, right: 16, top: 14, bottom: 74 })
  // Set by the grid. Focus goes there after a tool is chosen.
  focus = () => {}
  // Whether a press or drag is under way, and how to stop it
  busy = false
  cancel = () => {}
  // Space is held, so a drag pans
  panning = false

  grid!: SpatialIndex
  plumbing!: ReturnType<typeof fluidNetwork>
  annotations: Badge[] = []
  production!: PageProduction
  report: Report | null = null

  #histories = new Map<number, History>()
  #trail: Stroke | null = null
  #anchor: Point | null = null
  #renderer: ReturnType<typeof createRenderer> | null = null
  #listeners = new Set<() => void>()
  #version = 0

  constructor(root: Root, preferences: Preferences = {}, page = 0, design: Design | null = null) {
    this.root = root
    this.preferences = preferences
    this.saving = new Saving(
      design,
      () => ({ root: this.root, preferences: this.preferences }),
      (copied) => {
        this.#address()
        if (copied) notify('Saved as your own copy.')
        this.refresh()
      },
      (root, preferences) => this.#adopt(root, preferences),
    )
    this.openPage(page)
    const goal = !!preferences.goals?.[this.page]
    this.panel = this.compact ? goal && this.isEmpty : goal || !this.isEmpty
  }

  // ---- React reads a version number and draws again when it moves.
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => void this.#listeners.delete(listener)
  }
  version = () => this.#version
  refresh() {
    this.#version++
    for (const listener of this.#listeners) listener()
    this.paint()
  }
  get compact() {
    return matchMedia('(max-width: 760px)').matches
  }

  // ---- Canvas
  attach(base: HTMLCanvasElement, top: HTMLCanvasElement) {
    this.#renderer = createRenderer(base, top, this.view, () => this.#scene())
    const watcher = new ResizeObserver(() => {
      this.view.w = top.clientWidth
      this.view.h = top.clientHeight
      if (this.autoFit && this.view.w && this.view.h) this.fit()
      this.paint()
    })
    watcher.observe(top)
    return () => {
      watcher.disconnect()
      this.#renderer?.stop()
      this.#renderer = null
    }
  }
  paint = () => this.#renderer?.paint()
  #scene(): Scene {
    return {
      bp: this.bp,
      selected: this.selection,
      preview: this.preview,
      invalid: this.invalid,
      hover: this.hover,
      cursor: this.cursor,
      filter: this.filter,
      drag: this.dragging,
      erase: this.tool === 'erase',
      marquee: this.marquee,
      annotations: this.annotations,
      plumbing: this.plumbing,
      patch: isMine(this.bp) && this.preferences.patch !== false,
      spotlight: this.pointed ?? this.report?.limits,
    }
  }
  fit() {
    this.autoFit = true
    const { view } = this
    const b = bounds(this.bp)
    const pad = this.clearance()
    const w = Math.max(80, view.w - pad.left - pad.right),
      h = Math.max(50, view.h - pad.top - pad.bottom)
    view.scale = b.w ? Math.max(0.005, Math.min(68, w / (b.w + 4.5), h / (b.h + 2.1))) : 35
    view.x = b.x + b.w / 2 - (pad.left - pad.right) / 2 / view.scale
    view.y = b.y + b.h / 2 - (pad.top - pad.bottom) / 2 / view.scale
    this.paint()
  }
  // From pixels inside the canvas to tiles
  locate(x: number, y: number): Point {
    const { view } = this
    return { x: view.x + (x - view.w / 2) / view.scale, y: view.y + (y - view.h / 2) / view.scale }
  }
  zoom(scale: number, x = this.view.w / 2, y = this.view.h / 2) {
    this.autoFit = false
    const focus = this.locate(x, y)
    this.view.scale = Math.max(0.005, Math.min(150, scale))
    const after = this.locate(x, y)
    this.view.x += focus.x - after.x
    this.view.y += focus.y - after.y
    this.paint()
  }
  center({ x, y }: Point) {
    this.autoFit = false
    this.view.x = x
    this.view.y = y
    this.paint()
  }
  toggle(key: 'grid' | 'alt') {
    this.view[key] = !this.view[key]
    announce(`${key === 'grid' ? 'Grid' : 'Recipe icons'} ${this.view[key] ? 'on' : 'off'}`)
    this.refresh()
  }

  // ---- Document
  get name() {
    return this.root.blueprint_book?.label || this.bp.label || 'Untitled blueprint'
  }
  get isBook() {
    return !!this.root.blueprint_book
  }
  get isEmpty() {
    return !(this.bp.entities?.length || this.bp.tiles?.length)
  }
  get history() {
    return this.#histories.get(this.page)!
  }
  // The address keeps the page, so a reload or a shared link opens the same one.
  #address() {
    const { entry } = this.saving
    if (entry) rename(`/d/${entry.id}` + (this.page ? `?page=${this.page + 1}` : ''))
  }
  openPage(index: number) {
    const list = pages(this.root)
    this.page = list[index] ? index : 0
    this.bp = list[this.page]
    if (!this.#histories.has(this.page)) this.#histories.set(this.page, { back: [], forward: [] })
    this.cursor = this.#anchor = null
    this.targeting = false
    this.use('select')
    this.update()
    this.fit()
    this.#address()
  }
  stepPage(by: number) {
    const next = this.page + by
    if (next < 0 || next >= pages(this.root).length) return
    this.openPage(next)
    announce(`Page ${next + 1}, ${this.bp.label || 'unnamed'}`)
  }
  update() {
    this.grid = spatialIndex(this.bp.entities)
    this.#renderer?.invalidate()
    this.plumbing = fluidNetwork(this.bp.entities)
    this.annotations = [...ports(this.bp), ...linePorts(this.bp), ...this.plumbing.labels]
    this.updateRates()
  }
  updateRates() {
    this.production = pageProduction(this.root, this.bp, this.page, this.preferences)
    this.report = reportFor(this.production, this.bp, !!this.plumbing.mixed.size)
    this.refresh()
  }
  // Call before changing the page, so Undo can return to it.
  checkpoint(at = this.page) {
    const history = this.#histories.get(at)
    if (!history) return
    const snapshot = JSON.stringify(pages(this.root)[at])
    const limit = Math.max(2, Math.min(80, Math.floor(18_000_000 / snapshot.length)))
    if (history.back.length >= limit) history.back.splice(0, history.back.length - limit + 1)
    history.back.push(snapshot)
    history.forward.length = 0
  }
  changed() {
    this.update()
    this.saving.touch()
  }
  #restore(from: string[], to: string[], said: string) {
    if (!from.length || this.busy) return
    to.push(JSON.stringify(this.bp))
    const snapshot = JSON.parse(from.pop()!) as Blueprint
    for (const key of Object.keys(this.bp)) delete this.bp[key]
    Object.assign(this.bp, snapshot)
    this.use('select')
    this.changed()
    announce(said)
  }
  undo = () => this.#restore(this.history.back, this.history.forward, 'Undone')
  redo = () => this.#restore(this.history.forward, this.history.back, 'Redone')

  // Someone else saved this design. Show it, and let Undo return to what was here.
  #adopt(root: Root, preferences: Preferences) {
    this.cancel()
    const list = pages(root)
    const before = JSON.stringify(this.bp)
    if (list.length === pages(this.root).length) this.checkpoint()
    else this.#histories.clear()
    this.root = root
    this.preferences = preferences
    const { autoFit } = this
    const { x, y, scale } = this.view
    this.openPage(Math.min(this.page, list.length - 1))
    if (!autoFit) {
      Object.assign(this.view, { x, y, scale })
      this.autoFit = false
    }
    if (JSON.stringify(this.bp) === before) this.history.back.pop()
    notify('Updated with a change made elsewhere.')
  }

  setName(name: string, icon: string | null, page: boolean) {
    const subject = page || !this.root.blueprint_book ? this.bp : this.root.blueprint_book
    if (subject === this.bp) this.checkpoint()
    relabel(subject, name, icon)
    this.changed()
  }
  editBook(edit: PageEdit) {
    const doc = { root: this.root, page: this.page, preferences: this.preferences }
    const { index, order, removed } = editPages(doc, edit)
    // Pages that are still here keep their undo steps.
    const histories = new Map<number, History>()
    order.forEach((old, i) => {
      const history = old != null && this.#histories.get(old)
      if (history) histories.set(i, history)
    })
    this.#histories = histories
    this.preferences = doc.preferences
    this.openPage(edit.type === 'delete' ? doc.page : index)
    this.saving.touch()
    if (removed) {
      const name = removed.entry.blueprint.label || `Page ${removed.index + 1}`
      notify(`Deleted “${name}”.`, {
        label: 'Undo',
        run: () => this.editBook({ type: 'restore', removed }),
      })
    }
  }

  // ---- Targets and supplies. They stay here and never enter the game string.
  get goal() {
    return parseGoal(this.preferences.goals?.[this.page] || '')
  }
  setGoal(text: string) {
    this.targeting = false
    const goals = (this.preferences.goals ??= {})
    if (text) goals[this.page] = text
    else delete goals[this.page]
    if (this.brush?.recipe) this.use('select')
    this.updateRates()
    this.saving.touch()
  }
  settings() {
    return (this.preferences[this.production.key!] ??= {}) as PageSettings
  }
  change(edit: (settings: PageSettings) => void) {
    edit(this.settings())
    this.updateRates()
    this.saving.touch()
  }
  buildTarget = () => {
    const { goal } = this
    if (!goal || !this.isEmpty) return
    this.checkpoint()
    this.use('select')
    Object.assign(this.bp, buildLine(goal))
    this.changed()
    if (this.compact) this.panel = false
    this.fit()
    this.refresh()
    announce(`Built a line with ${this.bp.entities!.length} parts`)
  }
  openTarget = () => {
    this.panel = this.targeting = true
    this.refresh()
  }
  showPanel(on = !this.panel) {
    this.panel = on
    this.targeting = false
    this.refresh()
  }
  show(window: Window | null) {
    this.window = window
    this.refresh()
  }
  // Recipes and filters open from the part itself.
  openPart(e?: Entity | null) {
    if (!e || !(hasRecipe(e.name) || isArm(e.name))) return
    this.select(e)
    this.show({ kind: 'choose', filter: isArm(e.name) })
  }
  point(item: string | null) {
    if (this.pointed === item) return
    this.pointed = item
    this.paint()
  }

  // ---- Tools
  use(tool: Tool, brush: Brush | null = null) {
    this.tool = tool
    this.brush = brush
    this.selection.clear()
    this.#clear()
    this.list = false
    this.#trail = null
    if (this.cursor) this.#aim()
    this.refresh()
  }
  // For the buttons and keys that switch tools. Pressing one again goes back to selecting.
  choose(tool: Exclude<Tool, 'place'>) {
    const next = tool === this.tool ? 'select' : tool
    this.use(next)
    announce(
      {
        select: 'Select',
        hand: 'Pan',
        area: 'Select an area',
        erase: 'Erase',
        pick: 'Pick a part',
      }[next],
    )
  }
  #clear() {
    this.preview = []
    this.invalid = false
    this.marquee = this.hover = this.filter = this.dragging = null
  }
  place(name: string, extra: Partial<Entity> = {}) {
    this.palette = false
    this.use('place', {
      name,
      ...facing(name, defaultDirection(name)),
      ...(isTunnel(name) && { type: 'input' }),
      ...extra,
    })
    announce(`Placing ${label(name)}${extra.recipe ? ', ' + label(extra.recipe) : ''}`)
  }
  // One more of the machine the target needs
  placeMachine() {
    const { machine, recipe } = this.production.target!
    this.place(machine, recipe ? { recipe } : {})
    this.focus()
  }
  sample(e?: Entity | null) {
    if (!e) return
    const copy: Partial<Entity> = structuredClone(e)
    for (const key of ['position', 'entity_number', 'connections', 'neighbours']) delete copy[key]
    this.use('place', copy as Brush)
    announce(`Placing ${label(e.name)}`)
  }
  toggleList() {
    this.filter = null
    this.selection.clear()
    this.list = !this.list
    this.refresh()
  }
  showOnly(name: string) {
    this.filter = this.filter === name ? null : name
    this.refresh()
  }
  selectAll() {
    this.use('select')
    this.selection = new Set(this.bp.entities)
    this.refresh()
    announce(`${this.selection.size} parts selected`)
  }
  select(e: Entity | null | undefined, add = false) {
    if (!add) this.selection.clear()
    if (e && !this.selection.delete(e)) this.selection.add(e)
    this.list = false
    this.filter = null
    this.refresh()
  }
  selectIn(area: Rect) {
    for (const e of this.bp.entities ?? []) if (overlaps(rect(e), area)) this.selection.add(e)
  }
  // Show where the picked parts would go, then put them there.
  drag(group: Set<Entity>, by: Point) {
    const step = gridStep(group)
    const dx = Math.round(by.x / step) * step,
      dy = Math.round(by.y / step) * step
    this.preview = [...group].map((e) => ({
      ...e,
      position: { x: e.position.x + dx, y: e.position.y + dy },
    }))
    this.invalid = this.blocked(this.preview, group)
    this.dragging = dx || dy ? group : null
  }
  drop() {
    const { dragging, preview, invalid } = this
    if (!dragging) return
    this.#clear()
    if (invalid) return notify('Another part is in the way.')
    this.autoFit = false
    this.checkpoint()
    ;[...dragging].forEach((e, i) => (e.position = preview[i].position))
    this.changed()
  }

  // ---- Parts
  hit = (p: Point) => this.grid.hit(p)
  blocked(group: Placed[], ignore?: Set<Entity>) {
    return group.some((e) => this.grid.blocker(e, ignore))
  }
  #add(e: Placed & Partial<Entity>) {
    const entity: Entity = { ...e, entity_number: this.grid.next() }
    this.grid.insert(entity)
    ;(this.bp.entities ??= []).push(entity)
    wirePole(this.bp, entity)
    this.#renderer?.invalidate()
    return entity
  }
  #remove(group: Set<Entity>) {
    for (const e of group) this.grid.remove(e)
    const ids = new Set([...group].map((e) => e.entity_number))
    this.bp.entities = this.bp.entities!.filter((e) => !group.has(e))
    if (this.bp.wires)
      this.bp.wires = this.bp.wires.filter(([a, , b]) => !ids.has(a) && !ids.has(b))
    this.#renderer?.invalidate()
  }
  removeSelected = () => {
    const under = !this.selection.size && this.cursor && this.hit(this.#middle())
    if (under) this.selection.add(under)
    const { size } = this.selection
    if (!size) return
    this.checkpoint()
    this.#remove(this.selection)
    this.use('select')
    this.changed()
    announce(`Deleted ${size} ${size === 1 ? 'part' : 'parts'}`)
  }
  duplicate = () => {
    if (!this.selection.size) return
    const originals = [...this.selection]
    const b = bounds({ entities: originals })
    const step = gridStep(originals)
    const delta = Math.ceil((b.w + 1) / step) * step
    const group = structuredClone(originals)
    let offset = 0
    do {
      offset += delta
      group.forEach((e, i) => (e.position.x = originals[i].position.x + offset))
    } while (this.blocked(group))
    this.checkpoint()
    const ids = new Map<number, number>()
    let id = this.bp.entities!.reduce((max, e) => Math.max(max, e.entity_number), 0)
    for (const e of group) {
      ids.set(e.entity_number, ++id)
      e.entity_number = id
      this.bp.entities!.push(e)
    }
    this.bp.wires?.push(
      ...this.bp.wires
        .filter(([a, , b]) => ids.has(a) && ids.has(b))
        .map(([a, p, b, q]) => [ids.get(a)!, p, ids.get(b)!, q]),
    )
    this.selection = new Set(group)
    this.changed()
    const a = bounds({ entities: group })
    this.center({ x: a.x + a.w / 2, y: a.y + a.h / 2 })
    announce(`Duplicated ${group.length} ${group.length === 1 ? 'part' : 'parts'}`)
  }
  rotate = () => {
    const { brush } = this
    if (brush) {
      const step = 16 / (parts.get(brush.name)?.directions || 4)
      Object.assign(brush, facing(brush.name, (directionOf(brush) + step) % 16))
      this.#aim()
      this.refresh()
      return announce(heading(brush) || 'Rotated')
    }
    const { here } = this
    const group = this.selection.size ? [...this.selection] : here ? [here] : []
    if (!group.length) return notify('Select a part to rotate.')
    const b = bounds({ entities: group })
    const next = group.map((e) => ({
      ...e,
      position: { x: b.x + b.h - (e.position.y - b.y), y: b.y + (e.position.x - b.x) },
      ...facing(e.name, (directionOf(e) + 4) % 16),
    }))
    if (this.blocked(next, new Set(group))) return notify('There is no room to rotate.')
    this.checkpoint()
    group.forEach((e, i) => Object.assign(e, next[i]))
    this.changed()
    announce(group.length === 1 ? heading(group[0]) || 'Rotated' : 'Rotated')
  }
  switchEnd = () => {
    const e = this.brush ?? [...this.selection][0]
    if (!isTunnel(e?.name)) return
    if (!this.brush) this.checkpoint()
    e.type = e.type === 'input' ? 'output' : 'input'
    announce(e.type === 'input' ? 'Entrance' : 'Exit')
    if (!this.brush) return this.changed()
    this.#aim()
    this.refresh()
  }
  // Applies one change to every selected part.
  edit(change: (e: Entity) => void) {
    this.checkpoint()
    for (const e of this.selection) change(e)
    this.changed()
  }
  move(dx: number, dy: number) {
    if (!this.selection.size) return
    const step = gridStep(this.selection)
    const at = [...this.selection].map((e) => ({
      ...e,
      position: { x: e.position.x + dx * step, y: e.position.y + dy * step },
    }))
    if (this.blocked(at, this.selection)) return notify('Another part is in the way.')
    this.autoFit = false
    this.checkpoint()
    ;[...this.selection].forEach((e, i) => (e.position = at[i].position))
    this.changed()
    const b = bounds({ entities: at })
    announce(`Moved to ${b.x}, ${b.y}`)
  }

  // ---- Drawing. A brush snaps to the grid, and trains snap to rails.
  #snap(p: Point): Placed & Partial<Entity> {
    const brush = this.brush!
    const spacing = parts.get(brush.name)?.trainSpacing
    if (!spacing) {
      const [w, h] = size(brush)
      const step = parts.get(brush.name)?.grid || 1
      const snap = (n: number) => Math.floor(n / step) * step
      return { ...brush, position: { x: snap(p.x) + w / 2, y: snap(p.y) + h / 2 } }
    }
    const track = this.hit(p)
    const straight = track?.name === 'straight-rail'
    const direction = directionOf(brush)
    const angle = straight ? directionOf(track) % 8 : direction % 8
    const [along, across] = angle === 4 ? (['x', 'y'] as const) : (['y', 'x'] as const)
    const position = {
      [along]: Math.round(p[along]),
      [across]: straight ? track.position[across] : Math.floor(p[across] / 2) * 2 + 1,
    } as Point
    for (const e of this.bp.entities || []) {
      if (!parts.get(e.name)?.trainSpacing || e.position[across] !== position[across]) continue
      const gap = position[along] - e.position[along]
      if (Math.abs(Math.abs(gap) - spacing) <= 1)
        position[along] = e.position[along] + Math.sign(gap) * spacing
    }
    return { ...brush, position, ...facing(brush.name, angle + (direction >= 8 ? 8 : 0)) }
  }
  // Show where the brush would land.
  aim(p: Point) {
    if (!this.brush) return
    const next = this.#snap(p)
    this.preview = [next]
    this.invalid = !terrain.has(this.brush.name) && this.blocked([next])
  }
  #aim() {
    const p = this.mouse ?? (this.cursor && this.#middle())
    if (p) this.aim(p)
  }
  stroke(p: Point, g: Stroke) {
    const { bp, brush } = this
    const erasing = g.type === 'erase'
    const item = this.hit(p)
    const start = () => {
      if (!g.done) this.checkpoint()
      this.autoFit = false
      g.done = true
    }
    if ((brush && terrain.has(brush.name)) || (erasing && !item)) {
      const x = Math.floor(p.x),
        y = Math.floor(p.y)
      const tile = bp.tiles?.find((t) => t.position.x === x && t.position.y === y)
      const name = erasing ? undefined : brush!.name
      if (name === tile?.name) return
      start()
      if (!name) bp.tiles!.splice(bp.tiles!.indexOf(tile!), 1)
      else if (tile) tile.name = name
      else (bp.tiles ??= []).push({ name, position: { x, y } })
      this.#renderer?.invalidate()
      return
    }
    if (erasing) {
      start()
      this.#remove(new Set([item!]))
      return
    }
    const e = this.#snap(p)
    if (this.blocked([e])) return
    start()
    if (g.last && belt(brush!.name)) {
      // Belts follow the direction the stroke travels.
      const dx = e.position.x - g.last.position.x,
        dy = e.position.y - g.last.position.y
      if (Math.abs(dx) + Math.abs(dy) === 1)
        brush!.direction =
          e.direction =
          g.last.direction =
            dx > 0 ? 4 : dx < 0 ? 12 : dy > 0 ? 8 : 0
    }
    g.last = this.#add(e)
    if (isTunnel(brush!.name)) this.switchEnd()
  }

  // Part under the pointer or the keyboard cursor
  get here() {
    return this.hover ?? (this.cursor && this.hit(this.#middle())) ?? null
  }

  // ---- Keyboard. The cursor is the tile under the frame.
  #middle(): Point {
    return { x: this.cursor!.x + 0.5, y: this.cursor!.y + 0.5 }
  }
  showCursor() {
    if (this.cursor) return
    const { x, y } = this.view
    this.cursor = { x: Math.floor(x), y: Math.floor(y) }
    this.#aim()
    this.paint()
  }
  hideCursor() {
    if (!this.cursor) return
    this.cursor = this.#trail = null
    this.preview = []
    this.paint()
  }
  describe() {
    const e = this.hit(this.#middle())
    const { x, y } = this.cursor!
    const what = e
      ? [
          label(e.name),
          e.recipe && label(e.recipe),
          heading(e),
          this.selection.has(e) && 'selected',
        ]
          .filter(Boolean)
          .join(', ')
      : 'Empty'
    const blocked =
      this.brush && this.invalid && !e ? ', no room for ' + label(this.brush.name) : ''
    return `${what}${blocked}. ${x}, ${y}`
  }
  step(dx: number, dy: number, held: boolean) {
    this.showCursor()
    this.mouse = null
    const drawing = held && (this.tool === 'place' || this.tool === 'erase')
    if (drawing && !this.#trail) {
      this.#trail = { type: this.tool }
      this.stroke(this.#middle(), this.#trail)
    }
    if (!held) this.#trail = this.#anchor = null
    else if (!drawing) this.#anchor ??= { ...this.cursor! }
    const { width, height } = this.brush
      ? { width: size(this.brush)[0], height: size(this.brush)[1] }
      : { width: 1, height: 1 }
    // A stroke of large parts moves one part at a time.
    const wide = drawing && !belt(this.brush?.name ?? '') && this.tool === 'place'
    this.cursor = {
      x: this.cursor!.x + dx * (wide ? width : 1),
      y: this.cursor!.y + dy * (wide ? height : 1),
    }
    if (drawing) {
      const { done } = this.#trail!
      this.stroke(this.#middle(), this.#trail!)
      if (done || this.#trail!.done) this.changed()
    } else if (this.#anchor) {
      const a = this.#anchor,
        b = this.cursor
      const area = {
        x: Math.min(a.x, b.x),
        y: Math.min(a.y, b.y),
        w: Math.abs(a.x - b.x) + 1,
        h: Math.abs(a.y - b.y) + 1,
      }
      this.selection.clear()
      this.selectIn(area)
      this.refresh()
    }
    this.#aim()
    this.#follow()
    announce(
      this.#anchor
        ? `${this.selection.size} selected. ${this.cursor.x}, ${this.cursor.y}`
        : this.describe(),
    )
  }
  // Keep the cursor in sight.
  #follow() {
    const { view, cursor } = this
    const pad = this.clearance()
    const x = (cursor!.x - view.x) * view.scale + view.w / 2,
      y = (cursor!.y - view.y) * view.scale + view.h / 2
    const s = view.scale
    if (x < pad.left) view.x -= (pad.left - x) / s
    else if (x + s > view.w - pad.right) view.x += (x + s - view.w + pad.right) / s
    if (y < pad.top) view.y -= (pad.top - y) / s
    else if (y + s > view.h - pad.bottom) view.y += (y + s - view.h + pad.bottom) / s
    this.paint()
  }
  // Enter does what a click on the tile would do. On a selected part it opens the recipe.
  press(add: boolean) {
    this.showCursor()
    const p = this.#middle()
    const e = this.hit(p)
    if (this.tool === 'select' && e && !add && this.selection.has(e)) return this.openPart(e)
    if (this.tool === 'pick') return this.sample(e)
    if (this.tool === 'hand') return this.center(p)
    if (this.tool === 'place' || this.tool === 'erase') {
      const stroke: Stroke = { type: this.tool }
      const name = this.tool === 'erase' ? e?.name : this.brush!.name
      this.stroke(p, stroke)
      if (stroke.done) this.changed()
      this.#aim()
      this.paint()
      return announce(
        stroke.done
          ? `${this.tool === 'erase' ? 'Erased' : 'Placed'} ${label(name ?? 'floor')}`
          : this.tool === 'erase'
            ? 'Nothing to erase'
            : 'No room here',
      )
    }
    this.select(e, add)
    announce(this.describe())
  }
  // Walk through the parts in reading order.
  nextPart(by: number) {
    const list = [...(this.bp.entities ?? [])].sort(
      (a, b) => a.position.y - b.position.y || a.position.x - b.position.x,
    )
    if (!list.length) return announce('No parts on this page')
    const [current] = this.selection
    const at = list.indexOf(current)
    const e = list[(at < 0 ? (by > 0 ? 0 : list.length - 1) : at + by + list.length) % list.length]
    const { x, y } = rect(e)
    this.cursor = { x: Math.floor(x), y: Math.floor(y) }
    this.mouse = null
    this.select(e)
    this.#follow()
    announce(this.describe())
  }
}

import { belt, directionOf, isArm, placementItem, rect } from '../../shared/blueprint'
import { parts } from '../../shared/data'
import { fluidPorts } from '../../shared/fluids'
import type { fluidNetwork } from '../../shared/fluids'
import type { Badge, Blueprint, Entity, Placed, Point, Rect } from '../../shared/types'
import { armColor, artwork, initials, onArtwork, tierColor } from '../art'

export type View = {
  // Tile at the center, and pixels per tile
  x: number
  y: number
  scale: number
  w: number
  h: number
  grid: boolean
  alt: boolean
}
export type Scene = {
  bp: Blueprint
  selected?: Set<Entity>
  preview?: Placed[]
  invalid?: boolean
  hover?: Entity | null
  // Tile the keyboard is on
  cursor?: Point | null
  filter?: string | null
  // Parts being moved
  drag?: Set<Entity> | null
  erase?: boolean
  marquee?: Rect | null
  annotations?: Badge[]
  plumbing?: ReturnType<typeof fluidNetwork>
  patch?: boolean
  spotlight?: string | string[] | null
}
type Context = CanvasRenderingContext2D

const points = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
]

function beltTurn(x: number, y: number, q: number, belts: Map<string, number>) {
  const feeds = (d: number) => belts.get(x - points[d][0] + ',' + (y - points[d][1])) === d
  const left = (q + 3) % 4,
    right = (q + 1) % 4
  if (feeds(q) || feeds(left) === feeds(right)) return 0
  return feeds(left) ? 1 : -1
}

// Approximate west/east tile limits for each row of the coal example.
const seam = [
  [2, 11],
  [0, 11],
  [-2, 11],
  [-4, 11],
  [-4, 11],
  [-4, 12],
  [-4, 16],
  [-4, 17],
  [-5, 18],
  [-5, 19],
  [-6, 19],
  [-6, 19],
  [-6, 19],
  [-6, 19],
  [-6, 19],
  [-6, 19],
  [-5, 19],
  [-5, 21],
  [-5, 21],
  [-5, 21],
  [-5, 20],
  [-5, 20],
  [-5, 18],
  [-5, 15],
  [-5, 14],
  [-3, 14],
  [6, 14],
  [7, 13],
  [10, 12],
]
function coalOutline() {
  const path = new Path2D()
  for (let i = 0; i < seam.length; i++) {
    path.lineTo(seam[i][0], i - 1)
    path.lineTo(seam[i][0], i)
  }
  for (let i = seam.length - 1; i >= 0; i--) {
    path.lineTo(seam[i][1] + 1, i)
    path.lineTo(seam[i][1] + 1, i - 1)
  }
  path.closePath()
  return path
}

// Two by two floor tiles, drawn once and repeated under the factory.
function floorTiles() {
  const floor = document.createElement('canvas')
  floor.width = floor.height = 64
  const c = floor.getContext('2d')!
  for (let i = 0; i < 4; i++) {
    const x = (i % 2) * 32,
      y = (i >> 1) * 32
    c.fillStyle = (i % 2) ^ (i >> 1) ? '#201f20' : '#2a292a'
    c.fillRect(x, y, 32, 32)
    c.fillStyle = '#ffffff0a'
    c.fillRect(x, y, 32, 1)
    c.fillRect(x, y, 1, 32)
    c.fillStyle = '#00000038'
    c.fillRect(x, y + 31, 32, 1)
    c.fillRect(x + 31, y, 1, 32)
  }
  return floor
}

// Belts reuse the tread from the item icon, as a straight or corner piece in each direction.
const tracks = new Map<string, HTMLCanvasElement>()
function track(name: string, q: number, turn: number) {
  const key = name + q + ',' + turn
  let tile = tracks.get(key)
  if (tile) return tile
  const img = artwork(name)
  if (!img) return null
  tile = document.createElement('canvas')
  tile.width = tile.height = 96
  const c = tile.getContext('2d')!
  c.translate(48, 48)
  c.scale(96, 96)
  c.rotate((q * Math.PI) / 2)
  if (!turn) {
    c.rotate(-Math.PI / 2)
    c.drawImage(img, 1, 0, 62, 46, -0.5, -0.44, 1, 0.88)
  } else {
    // The inside corner is half a tile from the belt's center line.
    c.translate(turn * 0.5, -0.5)
    c.scale(-turn, 1)
    const step = Math.PI / 2 / 32
    c.rotate(-step / 2)
    for (let i = 0; i < 32; i++) {
      c.drawImage(img, i * 2, 0, 2, 46, -step / 2, 0.06, step + 0.003, 0.88)
      c.rotate(-step)
    }
  }
  tracks.set(key, tile)
  return tile
}

// The factory is drawn on one canvas and the pointer feedback on another above it.
export function createRenderer(
  base: HTMLCanvasElement,
  top: HTMLCanvasElement,
  view: View,
  getScene: () => Scene,
) {
  const scene = base.getContext('2d', { alpha: false })!,
    overlay = top.getContext('2d')!
  let ctx: Context,
    previous = '',
    prevDrag: Scene['drag'],
    prevFilter: Scene['filter'],
    revision = 0,
    occupied = new Set<string>(),
    belts = new Map<string, number>(),
    tiles: CanvasPattern | null = null,
    pending = 0
  const outline = coalOutline()

  function invalidate() {
    revision++
  }
  function paint() {
    pending ||= requestAnimationFrame(() => {
      pending = 0
      draw(getScene())
    })
  }
  const unsubscribe = onArtwork(() => {
    invalidate()
    paint()
  })
  function stop() {
    unsubscribe()
    cancelAnimationFrame(pending)
  }
  function box(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    fill?: string,
    border?: string,
    lw = 0.03,
  ) {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
    if (fill) {
      ctx.fillStyle = fill
      ctx.fill()
    }
    if (border) {
      ctx.lineWidth = lw
      ctx.strokeStyle = border
      ctx.stroke()
    }
  }
  function icon(id: string, x: number, y: number, s: number) {
    const img = artwork(id)
    if (img) {
      ctx.drawImage(img, x - s / 2, y - s / 2, s, s)
      return
    }
    box(x - s * 0.43, y - s * 0.43, s * 0.86, s * 0.86, s * 0.1, '#3d3c3d', '#6a686a')
    if (view.scale * s >= 14) {
      ctx.save()
      ctx.fillStyle = '#e6e1d8'
      ctx.font = 'bold ' + s * 0.36 + 'px monospace'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(initials(id), x, y, s * 0.72)
      ctx.restore()
    }
  }
  function arrow(x: number, y: number, dir: number, color: string, r: number) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate((dir * Math.PI) / 8)
    ctx.beginPath()
    ctx.moveTo(0, -r)
    ctx.lineTo(r * 0.82, r * 0.48)
    ctx.lineTo(-r * 0.82, r * 0.48)
    ctx.closePath()
    ctx.fillStyle = color
    ctx.fill()
    ctx.strokeStyle = '#0d0c0d'
    ctx.lineWidth = 0.04
    ctx.stroke()
    ctx.restore()
  }
  function line(x: number, y: number, a: number, b: number, w: number, color: string) {
    ctx.strokeStyle = color
    ctx.lineWidth = w
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(a, b)
    ctx.stroke()
  }
  function pipe(x: number, y: number) {
    const img = artwork('pipe')
    const connected = points.map((_, i) => occupied.has(x + ',' + y + ',' + i))
    if (!img || !connected.some(Boolean)) return icon('pipe', x, y, 1)
    ctx.save()
    ctx.translate(x, y)
    for (let i = 0; i < 4; i++) {
      if (connected[i]) ctx.drawImage(img, 0, 2, 64, 32, -0.5, -0.51, 1, 0.54)
      ctx.rotate(Math.PI / 2)
    }
    if (
      connected[0] !== connected[2] ||
      connected[1] !== connected[3] ||
      connected.every(Boolean)
    ) {
      ctx.beginPath()
      ctx.arc(0, 0, 0.265, 0, Math.PI * 2)
      ctx.clip()
      ctx.drawImage(img, 10, 25, 43, 39, -0.29, -0.29, 0.58, 0.58)
    }
    ctx.restore()
  }
  function entity(e: Placed & Partial<Entity>) {
    const {
      name: n,
      position: { x, y },
    } = e
    const d = directionOf(e)
    const { w, h } = rect(e),
      q = Math.floor(d / 4) % 4
    const r = Math.min(w, h)
    const turned = (angle: number, fn: () => void) => {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate((angle * Math.PI) / 8)
      fn()
      ctx.restore()
    }
    if (belt(n)) {
      const tile = track(n, q, beltTurn(x, y, q, belts))
      if (tile) ctx.drawImage(tile, x - 0.506, y - 0.506, 1.012, 1.012)
      else arrow(x, y, q * 4, tierColor(n), 0.32)
      return
    }
    if (isArm(n)) {
      icon(n, x, y, 0.93)
      turned(d, () => arrow(0, 0.41, 8, armColor(n), 0.245))
      if (view.alt && e.use_filters && e.filters?.[0]?.name && view.scale > 11) {
        box(x - 0.32, y - 0.32, 0.64, 0.64, 0.06, '#191819ea', '#a78bba')
        icon(e.filters[0].name, x, y, 0.6)
      }
      return
    }
    if (n === 'pipe') return pipe(x, y)
    if (n === 'straight-rail') {
      turned(d, () => {
        for (const y of [-0.75, -0.25, 0.25, 0.75]) line(-0.86, y, 0.86, y, 0.28, '#765541')
        for (const x of [-0.53, 0.53]) {
          line(x, -1, x, 1, 0.24, '#353334')
          line(x, -1, x, 1, 0.13, '#c5c3bd')
        }
      })
      return
    }
    if (n === 'small-electric-pole' || n === 'medium-electric-pole') {
      icon(n, x, y - 0.49, 1.78)
      return
    }
    if (/^factory-[123]$/.test(n)) {
      const img = artwork(n, true)
      if (!img) return icon(n, x, y, r)
      const sw = img.naturalWidth / 64,
        sh = img.naturalHeight / 64
      const big = n === 'factory-3'
      ctx.drawImage(img, x - sw / 2 + (big ? 2 : 1.5), y - sh / 2 - (big ? 0.09375 : 0), sw, sh)
      return
    }
    const tunnel = n.includes('underground-belt') || n === 'pipe-to-ground'
    const splitter = n.endsWith('splitter')
    if (splitter || tunnel) {
      const tall = splitter ? 2 : 1
      const img = artwork(n)
      turned(d - 4, () => {
        if (img) ctx.drawImage(img, -0.5, -tall / 2, 1, tall)
        else icon(n, 0, 0, 1)
      })
    } else {
      if (w !== h)
        box(x - w / 2 + 0.04, y - h / 2 + 0.04, w - 0.08, h - 0.08, 0.06, '#454345', '#7d7a77')
      icon(n, x, y, r)
    }
    if (parts.get(n)?.vehicle || parts.get(n)?.directions) arrow(x, y, d, '#ffe09b', 0.34)
    if (n === 'electric-mining-drill') {
      const [dx, dy] = points[q]
      arrow(x + dx * 1.21, y + dy * 1.21, d, '#ffcc65', 0.37)
    }
    if (view.alt && e.recipe && view.scale * r > 9) {
      const size = Math.min(1.74, r * 0.48)
      box(x - size / 2, y - size / 2, size, size, 0.08, '#1b1a1bd9', '#0b0a0bcc', 0.055)
      icon(e.recipe, x, y, size)
    }
    if (tunnel || splitter || n === 'pump') {
      arrow(x, y, d, e.type === 'output' ? '#96edb7' : '#ffe09b', 0.36)
      if (e.type)
        turned(d, () => {
          const edge = e.type === 'output' ? 0.39 : -0.39
          line(-0.36, edge, 0.36, edge, 0.09, '#ffdf72')
        })
    }
    for (const p of fluidPorts(e)) {
      if (p.underground || p.flow === 'input-output' || n === 'pump') continue
      arrow(
        p.x + p.dx * 0.45,
        p.y + p.dy * 0.45,
        p.output ? p.direction : p.direction + 8,
        p.output ? '#ffca67' : '#7bd4ff',
        0.2,
      )
    }
  }
  // Mark parts the way the game does, with a bracket at each corner.
  function brackets(rects: Rect[], color: string, fill?: string) {
    if (!rects.length) return
    const s = view.scale
    const path = new Path2D()
    for (const a of rects) {
      const n = Math.min(0.46, Math.min(a.w, a.h) * 0.3)
      for (const [x, y, dx, dy] of [
        [a.x, a.y, 1, 1],
        [a.x + a.w, a.y, -1, 1],
        [a.x + a.w, a.y + a.h, -1, -1],
        [a.x, a.y + a.h, 1, -1],
      ]) {
        path.moveTo(x + dx * n, y)
        path.lineTo(x, y)
        path.lineTo(x, y + dy * n)
      }
      if (fill) {
        ctx.fillStyle = fill
        ctx.fillRect(a.x, a.y, a.w, a.h)
      }
    }
    const lw = Math.max(2.4 / s, Math.min(0.075, 5 / s))
    ctx.lineJoin = 'miter'
    ctx.lineCap = 'square'
    ctx.strokeStyle = '#000000b3'
    ctx.lineWidth = lw + 2.4 / s
    ctx.stroke(path)
    ctx.strokeStyle = color
    ctx.lineWidth = lw
    ctx.stroke(path)
    ctx.lineCap = 'butt'
  }

  function drawFactory(now: Scene, pr: number, X: number, Y: number) {
    const { bp, filter, drag, annotations, plumbing, patch, spotlight } = now
    const { scale: s, w, h } = view
    ctx = scene
    ctx.setTransform(pr, 0, 0, pr, 0, 0)
    ctx.fillStyle = '#232223'
    ctx.fillRect(0, 0, w, h)
    if (view.grid && s >= 7) {
      tiles ||= ctx.createPattern(floorTiles(), 'repeat')
      tiles!.setTransform(new DOMMatrix([s / 32, 0, 0, s / 32, X, Y]))
      ctx.fillStyle = tiles!
      ctx.fillRect(0, 0, w, h)
    } else if (view.grid) {
      let step = 1
      while (step * s < 12) step *= 2
      for (let j = 0; j < 2; j++) {
        const ofs = j ? Y : X,
          max = j ? h : w
        for (let a = Math.floor(-ofs / s / step) * step; a * s + ofs <= max; a += step) {
          const i = Math.floor(a * s + ofs) + 0.5
          const color = (a / step) % 5 === 0 ? '#363436' : '#2b2a2b'
          if (j) line(0, i, w, i, 1, color)
          else line(i, 0, i, h, 1, color)
        }
      }
    }
    ctx.translate(X, Y)
    ctx.scale(s, s)
    ctx.imageSmoothingQuality = 'high'
    if (patch) {
      ctx.fillStyle = '#8ed6ff20'
      ctx.fill(outline)
    }
    const entities = bp.entities || [],
      byID = new Map<number, Entity>()
    occupied = new Set()
    belts = new Map()
    const visible = (x: number, y: number, a: number, b: number) =>
      !(x * s + X > w + 4 || y * s + Y > h + 4 || (x + a) * s + X < 0 || (y + b) * s + Y < 0)
    for (const t of bp.tiles || []) {
      const { x, y } = t.position
      if (!visible(x, y, 1, 1)) continue
      const color = t.name.includes('hazard')
        ? '#b29748'
        : t.name === 'landfill'
          ? '#6a7756'
          : t.name === 'stone-path'
            ? '#8e7d6c'
            : t.name.startsWith('refined')
              ? '#767c81'
              : '#666768'
      box(x, y, 1, 1, 0, color + 'aa', filter === placementItem(t.name) ? '#ffc233' : '#8a868044')
    }
    for (const e of entities) {
      byID.set(e.entity_number, e)
      if (belt(e.name) || (e.name.endsWith('underground-belt') && e.type === 'output'))
        belts.set(e.position.x + ',' + e.position.y, Math.floor((e.direction || 0) / 4))
      // Match the facing side, including tank corners and the exposed end of underground pipes.
      for (const p of fluidPorts(e))
        if (!p.underground)
          occupied.add(p.x + p.dx + ',' + (p.y + p.dy) + ',' + ((p.direction / 4 + 2) % 4))
    }
    for (const e of entities) {
      const a = rect(e)
      if (!visible(a.x, a.y - 1.5, a.w, a.h + 1.5)) continue
      if (drag?.has(e) || (filter && placementItem(e.name) !== filter)) ctx.globalAlpha = 0.24
      entity(e)
      ctx.globalAlpha = 1
    }
    // Pole icons stand up from their tile, so wires hang from the top.
    const anchor = (e: Entity) => e.position.y - (e.name.endsWith('electric-pole') ? 1.14 : 0)
    for (const [u, p, v, q] of bp.wires || []) {
      const a = byID.get(u),
        b = byID.get(v)
      if (!a || !b) continue
      const y = anchor(a),
        yy = anchor(b)
      ctx.beginPath()
      ctx.moveTo(a.position.x, y)
      ctx.quadraticCurveTo((a.position.x + b.position.x) / 2, (y + yy) / 2 + 0.82, b.position.x, yy)
      ctx.lineWidth = Math.max(0.032, 0.7 / s)
      ctx.strokeStyle = p === 5 || q === 5 ? '#dc9150a6' : p === 1 ? '#ff625c' : '#55cf82'
      ctx.stroke()
    }
    if (patch) {
      ctx.save()
      ctx.strokeStyle = '#94dbff'
      ctx.lineWidth = 1.5 / s
      ctx.setLineDash([0.32, 0.16])
      ctx.stroke(outline)
      ctx.restore()
      box(0.02, 0.02, 0.96, 0.96, 0.12, '#ffdd3622', '#ffdf48', 2 / s)
    }
    const highlighted = [spotlight ?? []].flat()
    if (plumbing && view.alt) {
      ctx.save()
      ctx.setLineDash([0.25, 0.18])
      for (const [a, b] of plumbing.tunnels)
        line(a.x, a.y, b.x, b.y, Math.max(1 / s, 0.06), '#92d7ff88')
      ctx.restore()
      if (highlighted.length) {
        const connected: Rect[] = []
        for (const [e, id] of plumbing.fluidOf)
          if (highlighted.includes(id)) connected.push(rect(e))
        brackets(connected, '#ffb64c', '#ffb64c22')
      }
    }
    if (plumbing?.conflicts.size)
      brackets([...plumbing.conflicts].map(rect), '#ff725c', '#ff53492f')
    if (view.alt && annotations) {
      for (const { x, y, id, dx, dy, output, scale, port } of annotations) {
        if (port && s < 9) continue
        const ids = [id ?? []].flat()
        const w = 1.22 * scale,
          h = w * ids.length
        const lit = ids.some((item) => highlighted.includes(item))
        if (lit)
          box(
            x - w / 2 - 0.2 * scale,
            y - h / 2 - 0.2 * scale,
            w + 0.4 * scale,
            h + 0.4 * scale,
            0.2 * scale,
            '#ffb64c4d',
          )
        box(
          x - w / 2,
          y - h / 2,
          w,
          h,
          0.1 * scale,
          ids.includes('coal') ? '#8a8783' : '#1b1a1b',
          lit ? '#ffb64c' : port ? (output ? '#ffca67' : '#7bd4ff') : '#6a686a',
          lit ? Math.max(0.09, 2 / s) : 0.03,
        )
        ids.forEach((n, i) => icon(n, x, y - h / 2 + (i + 0.5) * w, scale))
        if (port) continue
        const d = dx < 0 ? 4 : dx > 0 ? 12 : dy < 0 ? 8 : 0
        arrow(x - dx * 0.86, y - dy * 0.86, output ? d + 8 : d, lit ? '#ffb64c' : '#e6e1d8', 0.19)
      }
    }
  }

  function draw(now: Scene) {
    const { bp, selected, preview, invalid, hover, cursor, filter, erase, marquee } = now
    const { scale: s, x: cx, y: cy, w, h } = view
    if (!w || !h) return
    const pr = Math.min(2, devicePixelRatio || 1)
    const width = Math.round(w * pr),
      height = Math.round(h * pr)
    if (top.width !== width || top.height !== height) {
      top.width = width
      top.height = height
    }
    const X = w / 2 - cx * s,
      Y = h / 2 - cy * s
    const key = [revision, pr, s, cx, cy, w, h, view.grid, view.alt, now.patch, now.spotlight].join(
      '/',
    )
    // Hover, marquee and placement previews never rebuild the full scene.
    if (key !== previous || prevDrag !== now.drag || prevFilter !== filter) {
      previous = key
      prevDrag = now.drag
      prevFilter = filter
      if (base.width !== width || base.height !== height) {
        base.width = width
        base.height = height
      }
      drawFactory(now, pr, X, Y)
    }
    ctx = overlay
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, top.width, top.height)
    ctx.setTransform(s * pr, 0, 0, s * pr, X * pr, Y * pr)
    brackets(
      (filter
        ? (bp.entities || []).filter((e) => placementItem(e.name) === filter)
        : [...(selected ?? [])]
      ).map(rect),
      '#ffc233',
      '#ffc23324',
    )
    if (hover && !selected?.has(hover))
      brackets([rect(hover)], erase ? '#ff5a4d' : '#ffe9b0', erase ? '#ff5a4d30' : '')
    for (const e of preview || []) {
      const a = rect(e)
      ctx.globalAlpha = 0.76
      entity(e)
      ctx.globalAlpha = 1
      box(
        a.x,
        a.y,
        a.w,
        a.h,
        0.03,
        invalid ? '#ff534944' : '#91ffaf22',
        invalid ? '#ff574e' : '#6cec94',
        2 / s,
      )
    }
    if (marquee) box(marquee.x, marquee.y, marquee.w, marquee.h, 0, '#ffc2331a', '#ffc233', 1.5 / s)
    if (cursor) {
      ctx.globalAlpha = document.activeElement === top ? 1 : 0.4
      box(cursor.x, cursor.y, 1, 1, 0.06, undefined, '#000000cc', Math.max(0.16, 5 / s))
      box(cursor.x, cursor.y, 1, 1, 0.06, undefined, '#fff3d6', Math.max(0.07, 2.4 / s))
      ctx.globalAlpha = 1
    }
  }
  return { paint, invalidate, stop }
}

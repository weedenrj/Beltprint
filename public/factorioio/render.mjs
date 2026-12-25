import { parts } from './base.mjs'
import { rect, belt, isArm, placementItem, directionOf } from './core.mjs'
import { fluidPorts } from './fluids.mjs'
import { artwork, armColor, tier, shortName } from './art.mjs'
const points = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
]

function beltTurn(x, y, q, belts) {
  const feeds = (d) => belts.get(x - points[d][0] + ',' + (y - points[d][1])) === d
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

export function renderer(canvas, getScene) {
  const base = document.querySelector('#surface')
  const scene = base.getContext('2d', { alpha: false }),
    overlay = canvas.getContext('2d')
  let ctx,
    previous,
    prevDrag,
    prevFilter,
    revision = 0,
    occupied,
    belts
  function invalidate() {
    revision++
  }
  const outline = coalOutline()
  // Two by two floor tiles, drawn once and repeated under the factory.
  const floor = document.createElement('canvas')
  floor.width = floor.height = 64
  {
    const c = floor.getContext('2d')
    for (let i = 0; i < 4; i++) {
      const x = (i % 2) * 32,
        y = (i >> 1) * 32
      c.fillStyle = i % 2 ^ (i >> 1) ? '#201f20' : '#2a292a'
      c.fillRect(x, y, 32, 32)
      c.fillStyle = '#ffffff0a'
      c.fillRect(x, y, 32, 1)
      c.fillRect(x, y, 1, 32)
      c.fillStyle = '#00000038'
      c.fillRect(x, y + 31, 32, 1)
      c.fillRect(x + 31, y, 1, 32)
    }
  }
  let tiles
  const view = { x: 0, y: 0, scale: 36, w: 0, h: 0, grid: true, alt: true }

  let pending = false
  function paint() {
    if (pending) return
    pending = true
    requestAnimationFrame(() => {
      pending = false
      draw(getScene())
    })
  }
  function box(x, y, w, h, r, fill, border, lw = 0.03) {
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
  function imageReady() {
    invalidate()
    paint()
  }
  function icon(id, x, y, s) {
    const img = artwork(id, imageReady)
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
      ctx.fillText(shortName(id), x, y, s * 0.72)
      ctx.restore()
    }
  }
  // Use the belt tread from the item icon. Cache the straight and corner pieces at every rotation.
  const tracks = new Map()
  function conveyor(x, y, q, turn, name) {
    const img = artwork(name, imageReady)
    if (!img) {
      arrow(x, y, q * 4, tier(name), 0.32)
      return
    }
    const key = name + q + ',' + turn
    if (!tracks.has(key)) {
      const tile = document.createElement('canvas')
      tile.width = tile.height = 96
      const c = tile.getContext('2d')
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
    }
    ctx.drawImage(tracks.get(key), x - 0.506, y - 0.506, 1.012, 1.012)
  }
  function pipe(x, y, occupied) {
    const img = artwork('pipe', imageReady)
    const connected = points.map((_, i) => occupied.has(x + ',' + y + ',' + i))
    if (!img || !connected.some(Boolean)) {
      icon('pipe', x, y, 1)
      return
    }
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
  function arrow(x, y, dir, c, r) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate((dir * Math.PI) / 8)
    ctx.beginPath()
    ctx.moveTo(0, -r)
    ctx.lineTo(r * 0.82, r * 0.48)
    ctx.lineTo(-r * 0.82, r * 0.48)
    ctx.closePath()
    ctx.fillStyle = c
    ctx.fill()
    ctx.strokeStyle = '#0d0c0d'
    ctx.lineWidth = 0.04
    ctx.stroke()
    ctx.restore()
  }
  function line(x, y, a, b, w, color) {
    ctx.strokeStyle = color
    ctx.lineWidth = w
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(a, b)
    ctx.stroke()
  }
  function entity(e, occupied, belts) {
    let {
      name: n,
      position: { x, y },
    } = e
    const d = directionOf(e)
    const { w, h } = rect(e),
      q = Math.floor(d / 4) % 4
    const r = Math.min(w, h)
    if (belt(n)) {
      conveyor(x, y, q, beltTurn(x, y, q, belts), n)
      return
    }
    if (isArm(n)) {
      const color = armColor(n)
      ctx.save()
      ctx.translate(x, y)
      icon(n, 0, 0, 0.93)
      ctx.rotate((d * Math.PI) / 8)
      arrow(0, 0.41, 8, color, 0.245)
      ctx.restore()
      if (view.alt && e.use_filters && e.filters?.[0]?.name && view.scale > 11) {
        box(x - 0.32, y - 0.32, 0.64, 0.64, 0.06, '#191819ea', '#a78bba')
        icon(e.filters[0].name, x, y, 0.6)
      }
      return
    }
    if (n === 'pipe') return pipe(x, y, occupied)
    if (n === 'straight-rail') {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate((d * Math.PI) / 8)
      for (const y of [-0.75, -0.25, 0.25, 0.75]) line(-0.86, y, 0.86, y, 0.28, '#765541')
      for (const x of [-0.53, 0.53]) {
        line(x, -1, x, 1, 0.24, '#353334')
        line(x, -1, x, 1, 0.13, '#c5c3bd')
      }
      ctx.restore()
      return
    }
    if (n === 'small-electric-pole' || n === 'medium-electric-pole') {
      icon(n, x, y - 0.49, 1.78)
      return
    }
    if (/^factory-[123]$/.test(n)) {
      const sprite = artwork(n, imageReady, true)
      if (sprite) {
        const sw = sprite.naturalWidth / 64,
          sh = sprite.naturalHeight / 64
        ctx.drawImage(
          sprite,
          x - sw / 2 + (n === 'factory-3' ? 2 : 1.5),
          y - sh / 2 - (n === 'factory-3' ? 0.09375 : 0),
          sw,
          sh,
        )
      } else icon(n, x, y, r)
      return
    }
    if (n.endsWith('splitter') || n.includes('underground-belt') || n === 'pipe-to-ground') {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(((d - 4) * Math.PI) / 8)
      const splitter = n.endsWith('splitter')
      const img = artwork(n, imageReady)
      if (img) ctx.drawImage(img, -0.5, splitter ? -1 : -0.5, 1, splitter ? 2 : 1)
      else icon(n, 0, 0, 1)
      ctx.restore()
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
    if (
      n.includes('underground-belt') ||
      n.endsWith('splitter') ||
      n === 'pipe-to-ground' ||
      n === 'pump'
    ) {
      arrow(x, y, d, e.type === 'output' ? '#96edb7' : '#ffe09b', 0.36)
      if (e.type) {
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate((d * Math.PI) / 8)
        let a = e.type === 'output' ? 0.39 : -0.39
        line(-0.36, a, 0.36, a, 0.09, '#ffdf72')
        ctx.restore()
      }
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
  function brackets(rects, color, fill) {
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
  }
  function draw({
    bp,
    selected,
    preview,
    invalid,
    hover,
    filter,
    drag,
    erase,
    marquee,
    annotations,
    plumbing,
    patch,
    spotlight,
  }) {
    if (!bp) return
    const { scale: s, x: cx, y: cy, w, h } = view
    const pr = Math.min(2, devicePixelRatio || 1)
    if (canvas.width !== Math.round(w * pr) || canvas.height !== Math.round(h * pr)) {
      canvas.width = Math.round(w * pr)
      canvas.height = Math.round(h * pr)
    }
    const X = w / 2 - cx * s,
      Y = h / 2 - cy * s
    const key = [revision, pr, s, cx, cy, w, h, view.grid, view.alt, patch, spotlight].join('/')
    // Hover, marquee and placement previews never rebuild the full scene.
    if (key !== previous || prevDrag !== drag || prevFilter !== filter) {
      previous = key
      prevDrag = drag
      prevFilter = filter
      if (base.width !== canvas.width || base.height !== canvas.height) {
        base.width = canvas.width
        base.height = canvas.height
      }
      ctx = scene
      ctx.setTransform(pr, 0, 0, pr, 0, 0)
      ctx.fillStyle = '#232223'
      ctx.fillRect(0, 0, w, h)
      if (view.grid && s >= 7) {
        tiles ||= ctx.createPattern(floor, 'repeat')
        tiles.setTransform(new DOMMatrix([s / 32, 0, 0, s / 32, X, Y]))
        ctx.fillStyle = tiles
        ctx.fillRect(0, 0, w, h)
      } else if (view.grid) {
        let step = 1
        while (step * s < 12) step *= 2
        for (let j = 0; j < 2; j++) {
          const ofs = j ? Y : X,
            max = j ? h : w
          for (let a = Math.floor(-ofs / s / step) * step; a * s + ofs <= max; a += step) {
            const i = Math.floor(a * s + ofs) + 0.5
            const c = (a / step) % 5 === 0 ? '#363436' : '#2b2a2b'
            if (j) line(0, i, w, i, 1, c)
            else line(i, 0, i, h, 1, c)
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
      const ents = bp.entities || [],
        byID = new Map()
      occupied = new Set()
      belts = new Map()
      const visible = (x, y, w, h) =>
        !(
          x * s + X > wView + 4 ||
          y * s + Y > hView + 4 ||
          (x + w) * s + X < 0 ||
          (y + h) * s + Y < 0
        )
      const wView = w,
        hView = h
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
      for (const e of ents) {
        byID.set(e.entity_number, e)
        if (belt(e.name) || (e.name.endsWith('underground-belt') && e.type === 'output'))
          belts.set(e.position.x + ',' + e.position.y, Math.floor((e.direction || 0) / 4))
        // Match the facing side, including tank corners and the exposed end of underground pipes.
        for (const p of fluidPorts(e))
          if (!p.underground)
            occupied.add(p.x + p.dx + ',' + (p.y + p.dy) + ',' + ((p.direction / 4 + 2) % 4))
      }

      for (const e of ents) {
        const a = rect(e)
        if (!visible(a.x, a.y - 1.5, a.w, a.h + 1.5)) continue
        if (drag?.has(e) || (filter && placementItem(e.name) !== filter)) ctx.globalAlpha = 0.24
        entity(e, occupied, belts)
        ctx.globalAlpha = 1
      }
      for (const [u, p, v, q] of bp.wires || []) {
        const a = byID.get(u),
          b = byID.get(v)
        if (!a || !b) continue
        const anchor = (e) => e.position.y - (e.name.endsWith('electric-pole') ? 1.14 : 0)
        const x = a.position.x,
          y = anchor(a),
          xx = b.position.x,
          yy = anchor(b)
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.quadraticCurveTo((x + xx) / 2, (y + yy) / 2 + 0.82, xx, yy)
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
      if (plumbing && view.alt) {
        ctx.save()
        ctx.setLineDash([0.25, 0.18])
        for (const [a, b] of plumbing.tunnels)
          line(a.x, a.y, b.x, b.y, Math.max(1 / s, 0.06), '#92d7ff88')
        ctx.restore()
        if (spotlight) {
          const ids = [spotlight].flat()
          const connected = []
          for (const [e, id] of plumbing.fluidOf) if (ids.includes(id)) connected.push(rect(e))
          brackets(connected, '#ffb64c', '#ffb64c22')
        }
      }
      if (plumbing?.conflicts.size)
        brackets([...plumbing.conflicts].map(rect), '#ff725c', '#ff53492f')
      if (view.alt && annotations) {
        const highlighted = [spotlight].flat()
        for (const { x, y, id, dx, dy, output, scale, port } of annotations) {
          if (port && s < 9) continue
          const ids = [id].flat()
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
    ctx = overlay
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.setTransform(s * pr, 0, 0, s * pr, X * pr, Y * pr)
    brackets(
      (filter
        ? (bp.entities || []).filter((e) => placementItem(e.name) === filter)
        : [...selected]
      ).map(rect),
      '#ffc233',
      '#ffc23324',
    )
    if (hover && !selected.has(hover))
      brackets([rect(hover)], erase ? '#ff5a4d' : '#ffe9b0', erase ? '#ff5a4d30' : '')
    for (const e of preview || []) {
      const a = rect(e)
      ctx.globalAlpha = 0.76
      entity(e, occupied, belts)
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
  }
  return { view, paint, invalidate }
}

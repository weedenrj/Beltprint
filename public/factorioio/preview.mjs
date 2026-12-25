import { bounds, rect } from './core.mjs'

function color(name) {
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
  return '#8a8783'
}

// Draw the tile footprints directly. The map works offline and uses no external images.
export function mapPreview(canvas, bp) {
  const pixel = window.devicePixelRatio || 1
  const w = Math.round(canvas.clientWidth * pixel)
  const h = Math.round(canvas.clientHeight * pixel)
  canvas.width = w
  canvas.height = h
  if (!w || !h) return
  const box = bounds(bp)
  const ctx = canvas.getContext('2d')
  if (!box.w) {
    ctx.fillStyle = getComputedStyle(canvas).color
    ctx.font = Math.min(15 * pixel, w / 3.5) + 'px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('Empty', w / 2, h / 2)
    return
  }
  const scale = Math.min(w / box.w, h / box.h) * 0.9
  const gap = Math.min(pixel, scale * 0.15)
  ctx.translate((w - box.w * scale) / 2 - box.x * scale, (h - box.h * scale) / 2 - box.y * scale)
  ctx.fillStyle = '#8a8783'
  for (const { position: p } of bp.tiles || [])
    ctx.fillRect(p.x * scale, p.y * scale, scale, scale)
  for (const entity of bp.entities || []) {
    const r = rect(entity)
    ctx.fillStyle = color(entity.name)
    ctx.fillRect(r.x * scale, r.y * scale, r.w * scale - gap, r.h * scale - gap)
  }
}

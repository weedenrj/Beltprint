// Mouse, pen and touch on the grid. One finger pans and selects, two fingers pinch.
import { label } from '../../shared/blueprint'
import type { Entity, Point } from '../../shared/types'
import type { Editor, Stroke, Tool } from './editor'

type Gesture = {
  type: Tool
  id: number
  // Tile under the pointer, now and at the start
  start: Point
  last: Point
  // Where the press began on screen, and what was at the center of the view
  px: number
  py: number
  x: number
  y: number
  // Nothing has moved yet, so this may still be a click, a tap or half of a pinch.
  waiting: boolean
  stroke?: Stroke
  move?: Set<Entity>
  box?: boolean
  // Part under a finger that pans
  pressed?: Entity | null
}

export function attachPointer(canvas: HTMLCanvasElement, editor: Editor) {
  const { view } = editor
  const listening = new AbortController()
  const touches = new Map<number, PointerEvent>()
  let gesture: Gesture | null = null
  let pinch: ReturnType<typeof pair> | null = null

  const inside = (e: MouseEvent) => {
    const box = canvas.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }
  const tile = (e: MouseEvent) => {
    const { x, y } = inside(e)
    return editor.locate(x, y)
  }
  function pair() {
    const [a, b] = [...touches.values()].map(inside)
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      span: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
    }
  }
  function read(text: string) {
    if (editor.readout === text) return
    editor.readout = text
    editor.refresh()
  }

  function start(e: PointerEvent) {
    if (e.pointerType === 'touch') {
      touches.set(e.pointerId, e)
      canvas.setPointerCapture(e.pointerId)
      if (touches.size > 1) {
        finish(false)
        pinch = pair()
        return
      }
    }
    if (gesture || pinch) return
    editor.hideCursor()
    canvas.focus({ preventScroll: true })
    const at = (editor.mouse = tile(e))
    const { tool, selection } = editor
    const part = tool === 'area' ? null : editor.hit(at)
    const finger = e.pointerType === 'touch'
    // Panning never needs another tool. A finger pans too, unless it starts on a selected part.
    const drift = finger && tool === 'select' && !(part && selection.has(part))
    const pans = e.button > 0 || editor.panning || drift
    const type = pans ? 'hand' : tool === 'area' ? 'select' : tool
    if (e.button > 0) e.preventDefault()
    if (type === 'pick') return editor.sample(part)
    canvas.setPointerCapture(e.pointerId)
    editor.palette = false
    editor.preview = []
    editor.hover = null
    editor.readout = ''
    editor.busy = true
    gesture = {
      type,
      id: e.pointerId,
      start: at,
      last: at,
      px: e.clientX,
      py: e.clientY,
      x: view.x,
      y: view.y,
      waiting: finger || type === 'hand',
      ...(drift && { pressed: part ?? null }),
    }
    canvas.dataset.pressed = type
    if (type === 'select') {
      editor.list = false
      editor.filter = null
      if (part) {
        if (e.shiftKey) editor.select(part, true)
        else if (!selection.has(part)) editor.select(part)
        gesture.move = new Set(selection)
      } else {
        if (!e.shiftKey) selection.clear()
        gesture.box = true
      }
    } else if (type === 'place' || type === 'erase') {
      gesture.stroke = { type }
      if (!finger) editor.stroke(at, gesture.stroke)
    }
    editor.refresh()
  }

  function move(e: PointerEvent) {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, e)
    if (pinch) {
      if (touches.size < 2) return
      const now = pair()
      editor.zoom((view.scale * now.span) / pinch.span, pinch.x, pinch.y)
      view.x -= (now.x - pinch.x) / view.scale
      view.y -= (now.y - pinch.y) / view.scale
      pinch = now
      return editor.paint()
    }
    const g = gesture
    if (!g) return hover(e)
    if (e.pointerId !== g.id) return
    if (g.waiting) {
      if (Math.hypot(e.clientX - g.px, e.clientY - g.py) < (e.pointerType === 'touch' ? 6 : 3))
        return
      g.waiting = false
      delete g.pressed
      if (g.stroke) editor.stroke(g.start, g.stroke)
    }
    const at = (editor.mouse = tile(e))
    if (g.type === 'hand') {
      editor.autoFit = false
      view.x = g.x - (e.clientX - g.px) / view.scale
      view.y = g.y - (e.clientY - g.py) / view.scale
    } else if (g.box) {
      editor.marquee = {
        x: Math.min(at.x, g.start.x),
        y: Math.min(at.y, g.start.y),
        w: Math.abs(at.x - g.start.x),
        h: Math.abs(at.y - g.start.y),
      }
    } else if (g.move) {
      editor.drag(g.move, { x: at.x - g.start.x, y: at.y - g.start.y })
    } else if (
      g.stroke &&
      (g.type === 'erase' || !editor.brush?.name.endsWith('underground-belt'))
    ) {
      // Fill the tiles a fast pointer skipped.
      let x = Math.floor(g.last.x),
        y = Math.floor(g.last.y)
      const a = Math.floor(at.x),
        b = Math.floor(at.y)
      if (Math.abs(a - x) + Math.abs(b - y) < 300)
        while (x !== a || y !== b) {
          if (Math.abs(a - x) >= Math.abs(b - y)) x += Math.sign(a - x)
          else y += Math.sign(b - y)
          editor.stroke({ x: x + 0.5, y: y + 0.5 }, g.stroke)
        }
      g.last = at
    }
    editor.paint()
  }

  // Name what the pointer is over, including the material labels beside the layout.
  function hover(e: PointerEvent) {
    if (e.pointerType === 'touch') return
    if (e.movementX || e.movementY) editor.hideCursor()
    const at = (editor.mouse = tile(e))
    const { tool, annotations, plumbing } = editor
    const part = (editor.hover =
      tool === 'place' || tool === 'hand' ? null : (editor.hit(at) ?? null))
    const port =
      view.alt &&
      annotations.find(
        (p) =>
          Math.abs(at.x - p.x) < 0.62 && Math.abs(at.y - p.y) < (Array.isArray(p.id) ? 1.22 : 0.62),
      )
    editor.aim(at)
    read(
      port
        ? (port.output ? 'Out · ' : 'In · ') + [port.id ?? []].flat().map(label).join(' + ')
        : part
          ? [part.name, part.recipe, plumbing.fluidOf.get(part)]
              .filter(Boolean)
              .map(label)
              .join(' · ')
          : '',
    )
    editor.paint()
  }

  // Escape or a second finger ends a press without completing it.
  function finish(complete: boolean) {
    const g = gesture
    if (!g) return
    gesture = null
    editor.busy = false
    delete canvas.dataset.pressed
    if (complete) {
      if (editor.marquee) editor.selectIn(editor.marquee)
      // A tap selects. Dragging a finger only pans.
      if (g.pressed !== undefined) editor.select(g.pressed)
      if (g.stroke && g.waiting) editor.stroke(g.start, g.stroke)
      if (g.move) editor.drop()
      // Without dragging, a click with the pan tool brings that tile to the middle.
      if (g.waiting && editor.tool === 'hand') editor.center(g.start)
    }
    editor.preview = []
    editor.marquee = editor.dragging = null
    editor.invalid = false
    if (g.box && editor.tool === 'area') editor.tool = 'select'
    if (g.stroke?.done) editor.changed()
    else editor.refresh()
  }
  editor.cancel = () => finish(false)

  function release(e: PointerEvent) {
    touches.delete(e.pointerId)
    if (!touches.size) pinch = null
    if (gesture?.id === e.pointerId) finish(e.type === 'pointerup')
  }

  function wheel(e: WheelEvent) {
    e.preventDefault()
    const { x, y } = inside(e)
    const amount = Math.max(-200, Math.min(200, e.deltaY)) * (e.ctrlKey ? 0.008 : 0.0018)
    editor.zoom(view.scale * Math.exp(-amount), x, y)
    editor.mouse = tile(e)
    if (!gesture) editor.aim(editor.mouse)
  }

  const listen = <K extends keyof HTMLElementEventMap>(
    type: K,
    listener: (e: HTMLElementEventMap[K]) => void,
  ) => canvas.addEventListener(type, listener, { signal: listening.signal, passive: false })
  listen('pointerdown', start)
  listen('pointermove', move)
  listen('pointerup', release)
  listen('pointercancel', release)
  listen('lostpointercapture', release)
  listen('pointerleave', () => {
    if (gesture) return
    editor.mouse = editor.hover = null
    editor.preview = []
    read('')
    editor.paint()
  })
  listen('wheel', wheel)
  listen('contextmenu', (e) => e.preventDefault())
  listen('dblclick', (e) => {
    if (editor.tool === 'select') editor.openPart(editor.hit(tile(e)))
  })
  window.addEventListener(
    'blur',
    () => {
      touches.clear()
      pinch = null
      editor.panning = false
      finish(false)
    },
    { signal: listening.signal },
  )
  return () => {
    finish(false)
    listening.abort()
    editor.cancel = () => {}
  }
}

// Single keys work while the grid has focus. Ctrl and Cmd shortcuts work anywhere on the page.
import { notify } from '../ui'
import type { Editor } from './editor'

export const quickbar = [
  'assembling-machine-2',
  'fast-transport-belt',
  'fast-inserter',
  'medium-electric-pole',
]
// These repeat while the key is held.
const repeating = new Set(['n', ' ', '+', '=', '-', 'pageup', 'pagedown'])
const arrows: Record<string, [number, number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
}

// Someone who works with the keyboard needs to see where the grid's cursor is as soon as they arrive.
let typing = false
window.addEventListener('keydown', ({ key }) => (typing = key !== 'Escape'), true)
window.addEventListener('pointerdown', () => (typing = false), true)

export function attachKeys(canvas: HTMLCanvasElement, editor: Editor) {
  const listening = new AbortController()
  const { signal } = listening
  // Alt toggles recipe icons, unless it was held for another shortcut.
  let alone = false

  const actions: Record<string, (shift: boolean) => void> = {
    enter: (shift) => editor.press(shift),
    ' ': () => (editor.panning = true),
    n: (shift) => editor.nextPart(shift ? -1 : 1),
    v: () => editor.choose('select'),
    h: () => editor.choose('hand'),
    e: () => editor.choose('erase'),
    q: () => {
      if (editor.here) editor.sample(editor.here)
      else editor.choose(editor.brush ? 'select' : 'pick')
    },
    r: editor.rotate,
    t: editor.switchEnd,
    delete: editor.removeSelected,
    backspace: editor.removeSelected,
    '/': () => {
      editor.palette = true
      editor.refresh()
    },
    '?': () => editor.show({ kind: 'help' }),
    b: () => editor.toggleList(),
    i: () => editor.showPanel(),
    g: () => editor.toggle('grid'),
    f: () => editor.fit(),
    '+': () => editor.zoom(editor.view.scale * 1.25),
    '=': () => editor.zoom(editor.view.scale * 1.25),
    '-': () => editor.zoom(editor.view.scale * 0.8),
    pageup: () => editor.stepPage(-1),
    pagedown: () => editor.stepPage(1),
    escape: () => {
      editor.cancel()
      editor.palette = false
      editor.use('select')
    },
  }
  quickbar.forEach((name, i) => (actions[i + 1] = () => editor.place(name)))

  canvas.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Alt') {
        e.preventDefault()
        alone = true
        return
      }
      alone = false
      if (e.ctrlKey || e.metaKey || (editor.busy && e.key !== 'Escape')) return
      const arrow = arrows[e.key]
      if (arrow && e.altKey) editor.move(...arrow)
      else if (arrow) editor.step(...arrow, e.shiftKey)
      else {
        const key = e.key.toLowerCase()
        const action = !e.altKey && actions[key]
        if (!action) return
        if (!e.repeat || repeating.has(key)) action(e.shiftKey)
      }
      e.preventDefault()
    },
    { signal },
  )
  canvas.addEventListener(
    'keyup',
    (e) => {
      if (e.key === ' ') editor.panning = false
      if (e.key === 'Alt' && alone) editor.toggle('alt')
      alone = false
    },
    { signal },
  )

  window.addEventListener(
    'keydown',
    (e) => {
      const target = e.target as Element
      if (!(e.ctrlKey || e.metaKey) || e.altKey || editor.busy) return
      // Leave typing and open windows alone.
      if (target.matches('input, textarea, select') || document.querySelector(':modal')) return
      const command = {
        z: e.shiftKey ? editor.redo : editor.undo,
        y: editor.redo,
        d: editor.duplicate,
        a: () => editor.selectAll(),
        s: async () => {
          if (editor.saving.state === 'new') notify('Nothing to save yet.')
          else if (await editor.saving.flush()) notify('Saved.')
        },
      }[e.key.toLowerCase()]
      if (!command) return
      e.preventDefault()
      void command()
    },
    { signal },
  )
  canvas.addEventListener(
    'focus',
    () => {
      if (typing) editor.showCursor()
      editor.paint()
    },
    { signal },
  )
  canvas.addEventListener(
    'blur',
    () => {
      editor.panning = false
      editor.paint()
    },
    { signal },
  )
  return () => listening.abort()
}

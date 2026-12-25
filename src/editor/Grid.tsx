import { useLayoutEffect, useRef } from 'react'
import { goalText } from '../../shared/goals'
import { itemTitle } from '../../shared/rates'
import { IconButton } from '../ui'
import { useEditor } from './context'
import { attachKeys } from './keys'
import { attachPointer } from './pointer'
import { Inspector } from './Inspector'
import { Tools } from './Tools'

// The factory, with the controls that float over it.
export function Grid() {
  const editor = useEditor()
  const base = useRef<HTMLCanvasElement>(null)
  const top = useRef<HTMLCanvasElement>(null)

  useLayoutEffect(() => {
    const canvas = top.current!
    editor.focus = () => canvas.focus({ preventScroll: true })
    // Controls float over the grid. Fit the factory between them.
    editor.clearance = () => {
      const desk = canvas.getBoundingClientRect()
      const over = (selector: string) => {
        const r = document.querySelector(selector)?.getBoundingClientRect()
        return r?.height && r.top < desk.bottom && r.bottom > desk.top ? r : null
      }
      const head = over('.editor > header'),
        side = over('#production'),
        tools = [over('.dock'), over('.view')].map((r) => r?.top ?? desk.bottom)
      return {
        left: side ? side.right - desk.left + 12 : 16,
        right: 16,
        top: head ? head.bottom - desk.top + 12 : 14,
        bottom: desk.bottom - Math.min(...tools) + 12,
      }
    }
    const stop = [
      editor.attach(base.current!, canvas),
      attachPointer(canvas, editor),
      attachKeys(canvas, editor),
    ]
    editor.focus()
    return () => stop.forEach((end) => end())
  }, [editor])

  // Opening or closing a panel changes the free space.
  const { panel, isBook } = editor
  useLayoutEffect(() => {
    if (editor.autoFit) editor.fit()
  }, [editor, panel, isBook])

  return (
    <section className="desk" aria-label="Editor" data-panel={panel || undefined}>
      <canvas ref={base} aria-hidden="true" />
      <canvas
        ref={top}
        id="grid"
        tabIndex={0}
        role="application"
        aria-roledescription="blueprint grid"
        aria-label="Grid"
        aria-describedby="grid-help"
        data-tool={editor.tool}
      />
      <p id="grid-help" className="sr-only">
        Arrow keys move one tile. Enter selects a part or places the current one. N jumps to the
        next part. Press question mark for every shortcut.
      </p>
      {editor.isEmpty && editor.tool === 'select' && !editor.busy && <FirstStep />}
      <div className="deck">
        {editor.readout && (
          <div className="readout" aria-hidden="true">
            {editor.readout}
          </div>
        )}
        <Tools />
        <View />
      </div>
      <Inspector />
    </section>
  )
}

function View() {
  const editor = useEditor()
  const { view } = editor
  return (
    <div className="view frame" role="group" aria-label="View">
      <IconButton
        glyph="plus"
        label="Zoom in"
        hint="+"
        onClick={() => editor.zoom(view.scale * 1.25)}
      />
      <IconButton
        glyph="minus"
        label="Zoom out"
        hint="-"
        onClick={() => editor.zoom(view.scale * 0.8)}
      />
      <IconButton glyph="fit" label="Fit to screen" hint="F" onClick={() => editor.fit()} />
      <IconButton
        glyph="hand"
        label="Pan"
        hint="H"
        aria-pressed={editor.tool === 'hand'}
        onClick={() => {
          editor.choose('hand')
          editor.focus()
        }}
      />
    </div>
  )
}

// An empty page offers a first step without covering the grid.
function FirstStep() {
  const editor = useEditor()
  const { target } = editor.production
  if (!target)
    return (
      <div className="blank">
        <h2>Empty grid</h2>
        <p>Pick a part from the quickbar, or start from a target.</p>
        <div>
          <button type="button" className="outline" onClick={editor.openTarget}>
            Set a target
          </button>
          <button type="button" className="outline" onClick={() => editor.show({ kind: 'import' })}>
            Import
          </button>
        </div>
      </div>
    )
  const machine = itemTitle(target.machine)
  return (
    <div className="blank">
      <h2>{goalText({ ...target, via: undefined })}</h2>
      <p>
        Needs {target.extra} × {machine}
      </p>
      <div>
        {target.inline && (
          <button type="button" className="primary" onClick={editor.buildTarget}>
            Build line
          </button>
        )}
        <button type="button" className="outline" onClick={() => editor.placeMachine()}>
          Place {machine}
        </button>
      </div>
    </div>
  )
}

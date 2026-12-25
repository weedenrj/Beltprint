import { useEffect, useRef, useState } from 'react'
import { catalog, label } from '../../shared/blueprint'
import { terrain } from '../../shared/data'
import { Glyph } from '../glyphs'
import { Icon, IconButton, Key, keys } from '../ui'
import { useEditor } from './context'
import { heading } from './editor'
import type { Tool } from './editor'
import { quickbar } from './keys'

export function Tools() {
  const editor = useEditor()
  return (
    <div className="tools">
      {editor.palette && <Palette />}
      <Hint />
      <div className="dock frame" role="group" aria-label="Tools">
        <button
          type="button"
          className="parts"
          title="All parts (/)"
          aria-expanded={editor.palette}
          onClick={() => {
            editor.palette = !editor.palette
            editor.refresh()
          }}
        >
          <Glyph id="blocks" />
          Parts
        </button>
        {quickbar.map((name, i) => (
          <button
            type="button"
            key={name}
            aria-label={`${label(name)}, key ${i + 1}`}
            title={`${label(name)} (${i + 1})`}
            aria-pressed={editor.brush?.name === name}
            onClick={() => {
              editor.place(name)
              editor.focus()
            }}
          >
            <Icon name={name} size={32} />
            <kbd aria-hidden="true">{i + 1}</kbd>
          </button>
        ))}
        <em />
        <ToolButton tool="area" glyph="area" label="Select an area" />
        <ToolButton tool="erase" glyph="eraser" label="Erase" hint="E" />
      </div>
    </div>
  )
}

function ToolButton({
  tool,
  ...props
}: { tool: Exclude<Tool, 'place'> } & Omit<Parameters<typeof IconButton>[0], 'onClick'>) {
  const editor = useEditor()
  return (
    <IconButton
      {...props}
      className={tool}
      aria-pressed={editor.tool === tool}
      onClick={() => {
        editor.choose(tool)
        editor.focus()
      }}
    />
  )
}

const hints: Partial<Record<Tool, string>> = {
  erase: 'Click or drag over parts to erase them',
  pick: 'Click a part to place more of it',
  hand: 'Drag to pan, or click a tile to center it',
  area: 'Drag across parts to select them',
}
function Hint() {
  const editor = useEditor()
  const { tool, brush } = editor
  if (tool === 'select') return null
  return (
    <div className="panel hint">
      {brush ? (
        <span className="about">
          <Icon name={brush.name} size={24} />
          <span>
            <b>{label(brush.name)}</b>
            <small>
              {[
                brush.recipe && label(brush.recipe),
                heading(brush),
                brush.type && (brush.type === 'input' ? 'entrance' : 'exit'),
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          </span>
        </span>
      ) : (
        <span className="about">{hints[tool]}</span>
      )}
      {brush && !terrain.has(brush.name) && (
        <button type="button" title="Rotate (R)" onClick={editor.rotate}>
          <Glyph id="rotate" />
          Rotate<Key>R</Key>
        </button>
      )}
      {brush?.name.endsWith('underground-belt') && (
        <button type="button" title="Switch tunnel end (T)" onClick={editor.switchEnd}>
          Switch end<Key>T</Key>
        </button>
      )}
      <button
        type="button"
        title={keys('Finish (Esc)')}
        onClick={() => {
          editor.use('select')
          editor.focus()
        }}
      >
        Done<Key>Esc</Key>
      </button>
    </div>
  )
}

// People also search for a part by the color or nickname it has in the game.
const nickname = (id: string) =>
  id.includes('assembling')
    ? 'assembler ' + id.at(-1)
    : /belt|splitter/.test(id)
      ? (id.startsWith('fast') ? 'red ' : id.startsWith('express') ? 'blue ' : 'yellow ') +
        (id.includes('belt') ? 'belt' : 'splitter')
      : ''
const words = Object.fromEntries(
  Object.entries(catalog).map(([section, ids]) => [
    section,
    ids.map((id): [string, string] => [
      id,
      [
        label(id),
        section === 'Fluids' ? 'fluids liquids oil water petroleum' : section,
        nickname(id),
      ]
        .join(' ')
        .toLowerCase(),
    ]),
  ]),
)

function Palette() {
  const editor = useEditor()
  const [query, setQuery] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const search = query
    .toLowerCase()
    .trim()
    .replaceAll('-', ' ')
    .replace(/(belts|inserters|assemblers|poles|splitters|chests)$/, (s) => s.slice(0, -1))
  const sections = Object.entries(words)
    .map(([section, ids]) => [section, ids.filter(([, text]) => text.includes(search))] as const)
    .filter(([, ids]) => ids.length)
  const count = sections.reduce((n, [, ids]) => n + ids.length, 0)
  const choose = (name: string) => {
    editor.place(name)
    editor.focus()
  }
  useEffect(() => {
    // Typing on a phone would cover half the screen, so wait for a tap there.
    if (matchMedia('(pointer: fine)').matches) box.current!.querySelector('input')!.focus()
  }, [])
  return (
    <div
      className="panel palette"
      ref={box}
      role="group"
      aria-label="Parts"
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        editor.palette = false
        editor.refresh()
        editor.focus()
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (search && count) choose(sections[0][1][0][0])
        }}
      >
        <label className="search">
          <Glyph id="search" />
          <input
            type="search"
            placeholder="Search parts"
            aria-label="Search parts"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <kbd aria-hidden="true">/</kbd>
        </label>
      </form>
      <p className="sr-only" role="status">
        {search && `${count} ${count === 1 ? 'part' : 'parts'}`}
      </p>
      <div className="scroll">
        {sections.map(([section, ids]) => (
          <details key={section} open>
            <summary>
              {section}
              <Glyph id="down" size={14} />
            </summary>
            <div className="tiles">
              {ids.map(([id]) => (
                <button
                  type="button"
                  key={id}
                  className="tile"
                  aria-pressed={editor.brush?.name === id}
                  onClick={() => choose(id)}
                >
                  <Icon name={id} size={36} />
                  <span>{label(id)}</span>
                </button>
              ))}
            </div>
          </details>
        ))}
        {!count && <p>No matching parts.</p>}
      </div>
    </div>
  )
}

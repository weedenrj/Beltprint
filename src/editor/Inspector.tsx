import { hasRecipe, isArm, label, placementItem, size } from '../../shared/blueprint'
import { parts } from '../../shared/data'
import { craftBatch, formatRate, partRates } from '../../shared/rates'
import type { Detail } from '../../shared/rates'
import type { Entity, PageSettings } from '../../shared/types'
import { Glyph } from '../glyphs'
import { Icon, IconButton, keys } from '../ui'
import { useEditor } from './context'
import { method } from './report'

export const RateRow = ([name, value, unit]: Detail) => (
  <div className="rate-row" key={name}>
    <span>{name}</span>
    <b>
      {value == null ? '' : formatRate(value)}
      {unit.startsWith('/') || unit === '%' ? '' : ' '}
      {unit}
    </b>
  </div>
)

export function Inspector() {
  const editor = useEditor()
  if (editor.list) return <BuildList />
  if (!editor.selection.size) return null
  return <Selected />
}

function Title({ children }: { children: string }) {
  const editor = useEditor()
  return (
    <div className="line">
      <h2>{children}</h2>
      <IconButton
        glyph="close"
        label="Close"
        onClick={() => {
          editor.use('select')
          editor.focus()
        }}
      />
    </div>
  )
}

function Selected() {
  const editor = useEditor()
  const { selection } = editor
  const [e] = selection
  const single = selection.size === 1
  const part = parts.get(e.name)
  const same = [...selection].every(({ name }) => name === e.name)
  const move = (glyph: 'left' | 'right' | 'up' | 'down', dx: number, dy: number) => (
    <IconButton
      glyph={glyph}
      label={`Move ${glyph}`}
      hint={`Alt ${{ left: '←', right: '→', up: '↑', down: '↓' }[glyph]}`}
      onClick={() => editor.move(dx, dy)}
    />
  )
  return (
    <section className="panel inspector" aria-label="Selection">
      <Title>{single ? label(e.name) : `${selection.size} selected`}</Title>
      {single && (
        <div className="spot">
          <Icon name={e.name} size={28} />
          <small>
            {e.position.x}, {e.position.y} · {size(e).join(' × ')} tiles
          </small>
        </div>
      )}
      <div className="nudge" role="group" aria-label="Move">
        {move('left', -1, 0)}
        {move('up', 0, -1)}
        {move('down', 0, 1)}
        {move('right', 1, 0)}
      </div>
      {same && hasRecipe(e.name) && (
        <button
          type="button"
          className="outline choose"
          onClick={() => editor.show({ kind: 'choose', filter: false })}
        >
          {e.recipe ? (
            <>
              <Icon name={e.recipe} size={28} />
              {label(e.recipe)}
            </>
          ) : (
            'Set recipe'
          )}
        </button>
      )}
      {single && part?.mirror && part.ports && (
        <button
          type="button"
          className="outline choose"
          aria-pressed={!!e.mirror}
          onClick={() =>
            editor.edit((e) => {
              if (e.mirror) delete e.mirror
              else e.mirror = true
            })
          }
        >
          Mirror ports
        </button>
      )}
      {single && e.type && e.name.endsWith('underground-belt') && (
        <button type="button" className="outline choose" onClick={editor.switchEnd}>
          {e.type === 'input' ? 'Entrance' : 'Exit'} · Switch end
        </button>
      )}
      {same && isArm(e.name) && (
        <button
          type="button"
          className="outline choose"
          onClick={() => editor.show({ kind: 'choose', filter: true })}
        >
          {e.filters?.[0]?.name ? 'Filter · ' + label(e.filters[0].name) : 'Set filter'}
        </button>
      )}
      {single && <PartRates part={e} />}
      <div className="edits">
        <button type="button" title="Rotate (R)" onClick={editor.rotate}>
          <Glyph id="rotate" />
          Rotate
        </button>
        <button type="button" title={keys('Duplicate (Ctrl D)')} onClick={editor.duplicate}>
          <Glyph id="copy" />
          Duplicate
        </button>
        <button
          type="button"
          className="danger"
          title="Delete (Del)"
          onClick={() => {
            editor.removeSelected()
            editor.focus()
          }}
        >
          <Glyph id="trash" />
          Delete
        </button>
      </div>
    </section>
  )
}

function PartRates({ part }: { part: Entity }) {
  const editor = useEditor()
  const { rows, upgrades, process, unlock } = partRates(
    part,
    editor.goal,
    editor.preferences['page' + editor.page] as PageSettings | undefined,
  )
  if (!rows.length) return null
  const note = process
    ? 'Full speed · ' + (method(process) || 'Base recipe')
    : unlock && 'Unlock · ' + label(unlock)
  return (
    <div className="part-rates">
      {rows.map(RateRow)}
      {note && <p>{note}</p>}
      {upgrades.length > 0 && (
        <details>
          <summary>{isArm(part.name) ? 'Inserter research' : 'With one speed module'}</summary>
          {upgrades.map(RateRow)}
        </details>
      )}
    </div>
  )
}

function BuildList() {
  const editor = useEditor()
  const { bp, filter } = editor
  const counts = new Map<string, number>()
  for (const { name } of [...(bp.entities ?? []), ...(bp.tiles ?? [])]) {
    const id = placementItem(name)
    counts.set(id, (counts.get(id) ?? 0) + (parts.get(name)?.count || 1))
  }
  const items = [...counts].sort((a, b) => b[1] - a[1])
  return (
    <section className="panel inspector" aria-label="Build list">
      <Title>Build list</Title>
      {items.length ? (
        <table className="bill">
          <thead>
            <tr>
              <th scope="col">Part</th>
              <th scope="col">Base craft/s</th>
              <th scope="col">Count</th>
            </tr>
          </thead>
          <tbody>
            {items.map(([name, count]) => {
              const batch = craftBatch(name)
              return (
                <tr key={name} data-selected={filter === name || undefined}>
                  <th scope="row">
                    <button
                      type="button"
                      title="Show on the grid"
                      aria-pressed={filter === name}
                      onClick={() => editor.showOnly(name)}
                    >
                      <Icon name={name} size={28} />
                      {label(name)}
                    </button>
                  </th>
                  <td>{batch ? formatRate(batch[1] / batch[0]) : '—'}</td>
                  <td>
                    <b>{count}</b>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      ) : (
        <p>Place a part to begin.</p>
      )}
      {typeof bp.description === 'string' && bp.description && (
        <p className="description">{bp.description}</p>
      )}
    </section>
  )
}

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Entry } from '../../shared/api'
import { decode, encode, label } from '../../shared/blueprint'
import { relabel } from '../../shared/book'
import type { Sheet } from '../../shared/describe'
import type { Root } from '../../shared/types'
import { api, previewOf, stringOf } from '../api'
import { copyText } from '../clipboard'
import { Glyph } from '../glyphs'
import { Link } from '../router'
import { Icon, IconButton, MenuItem, notify, Popup } from '../ui'
import { ExportWindow } from '../windows/Export'
import { NameWindow } from '../windows/Name'
import type { LibraryState } from './library'

type Sort = { by: 'name' | 'updated'; down: boolean }
// One line of the table: a design, or a page inside an open book
type Row = { entry: Entry; sheet: Sheet; page?: number }

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const keyOf = ({ entry, page }: Row) => entry.id + (page ? '/' + page : '')
const linkOf = ({ entry, page }: Row) => `/d/${entry.id}` + (page ? '?page=' + page : '')

function ago(time: number) {
  const minutes = Math.round((Date.now() - time) / 60_000)
  if (!time) return ''
  if (minutes < 1) return 'just now'
  if (minutes < 60) return minutes + ' min ago'
  if (minutes < 24 * 60) return Math.round(minutes / 60) + ' h ago'
  if (minutes < 48 * 60) return 'yesterday'
  return new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function LibraryList({ library }: { library: LibraryState }) {
  const { listing, problem, query, search, reload } = library
  const [tab, setTab] = useState<'yours' | 'shared' | null>(null)
  const [sort, setSort] = useState<Sort>({ by: 'updated', down: true })
  const [limit, setLimit] = useState(100)
  const [picked, setPicked] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  // Deleted here, and kept in place so each one can be undone
  const [gone, setGone] = useState<Entry[]>([])
  const [editing, setEditing] = useState<{
    entry: Entry
    root: Root
    what: 'name' | 'export'
  } | null>(null)
  const section = useRef<HTMLElement>(null)
  // Where the keyboard goes once it is on screen
  const next = useRef('')
  useLayoutEffect(() => {
    const target = next.current && section.current?.querySelector<HTMLElement>(next.current)
    if (!target) return
    next.current = ''
    target.focus()
  })

  // Newcomers start with the shared designs.
  useEffect(() => {
    if (listing && !tab) setTab(listing.yours.length ? 'yours' : 'shared')
  }, [listing, tab])

  const shown = tab ?? 'shared'
  const deleted = new Set(gone.map(({ id }) => id))
  const entries = [
    ...(listing?.[shown] ?? []).filter(({ id }) => !deleted.has(id)),
    ...(shown === 'yours' ? gone : gone.filter(({ shared }) => shared)),
  ].sort((a, b) => {
    const order = sort.by === 'name' ? byName.compare(a.name, b.name) : a.updated - b.updated
    return sort.down ? -order : order
  })
  const rows = entries
    .slice(0, limit)
    .flatMap((entry): Row[] => [
      { entry, sheet: entry },
      ...(expanded.has(entry.id) && !deleted.has(entry.id)
        ? (entry.sheets ?? []).map((sheet, i) => ({ entry, sheet, page: i + 1 }))
        : []),
    ])
  const live = rows.filter(({ entry }) => !deleted.has(entry.id))
  const selected = live.find((row) => keyOf(row) === picked) ?? live[0]

  const report = (error: Error) => notify(error.message)
  const open = (entry: Entry, what: 'name' | 'export') =>
    api
      .read(entry.id)
      .then(({ string }) => decode(string))
      .then((root) => setEditing({ entry, root, what }), report)
  const copy = ({ entry, page, sheet }: Row) =>
    copyText(stringOf(entry.id, page)).then(
      () => notify(`“${sheet.name}” copied. Paste it into Import string in Factorio.`),
      () => open(entry, 'export'),
    )
  const duplicate = async (entry: Entry) => {
    const { string, preferences } = await api.read(entry.id)
    const root = await decode(string)
    relabel(root.blueprint_book ?? root.blueprint!, entry.name + ' copy')
    const { id } = await api.create({ string: await encode(root), preferences })
    setTab('yours')
    setPicked(id)
    reload()
    notify(`Saved “${entry.name} copy” in your library.`)
  }
  const remove = async (entry: Entry) => {
    await api.remove(entry.id)
    next.current = `[data-undo="${entry.id}"]`
    setGone((gone) => [...gone, entry])
  }
  // The Undo button keeps the focus until the next list has the design again.
  const restored = useRef<string[]>([])
  const restore = async ({ id }: Entry) => {
    await api.restore(id)
    restored.current.push(id)
    reload()
  }
  useEffect(() => {
    const ids = restored.current.splice(0)
    const last = ids.at(-1)
    if (!last) return
    const found = listing![shown].some(({ id }) => id === last)
    next.current = found ? `[data-link="${last}"]` : '[type=search]'
    setGone((gone) => gone.filter(({ id }) => !ids.includes(id)))
    setPicked(last)
  }, [listing])
  const share = async ({ id, shared, revision, name }: Entry) => {
    await api.save(id, { shared: !shared, revision })
    reload()
    notify(
      shared ? `“${name}” is no longer listed.` : `Everyone can find “${name}” under Shared now.`,
    )
  }
  const toggle = (id: string) =>
    setExpanded((expanded) => {
      const next = new Set(expanded)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const sortBy = (by: Sort['by']) =>
    setSort((sort) => ({ by, down: sort.by === by ? !sort.down : by === 'updated' }))
  const heading = (by: Sort['by'], text: string) => (
    <th scope="col" aria-sort={sort.by !== by ? undefined : sort.down ? 'descending' : 'ascending'}>
      <button type="button" onClick={() => sortBy(by)}>
        {text}
        {sort.by === by && <span aria-hidden="true">{sort.down ? '▾' : '▴'}</span>}
      </button>
    </th>
  )

  const actions = (row: Row): ReactNode => {
    const { entry, page } = row
    return (
      <>
        <IconButton
          glyph="copy"
          size={16}
          label={`Copy ${row.sheet.name}`}
          title="Copy import string"
          onClick={() => void copy(row)}
        />
        {!page && (
          <Popup
            label={`More for ${entry.name}`}
            aria-label={`More for ${entry.name}`}
            title="More"
            trigger={<Glyph id="more" size={16} />}
          >
            {entry.mine && (
              <MenuItem glyph="pen" onClick={() => void open(entry, 'name')}>
                Rename and icon
              </MenuItem>
            )}
            <MenuItem glyph="copy" onClick={() => void duplicate(entry).catch(report)}>
              {entry.mine ? 'Duplicate' : 'Save to your library'}
            </MenuItem>
            <MenuItem glyph="export" onClick={() => void open(entry, 'export')}>
              Export
            </MenuItem>
            {entry.mine && (
              <>
                <MenuItem glyph="globe" onClick={() => void share(entry).catch(report)}>
                  {entry.shared ? 'Stop sharing publicly' : 'List publicly'}
                </MenuItem>
                <hr />
                <MenuItem
                  glyph="trash"
                  className="danger"
                  onClick={() => void remove(entry).catch(report)}
                >
                  Delete
                </MenuItem>
              </>
            )}
          </Popup>
        )}
      </>
    )
  }

  return (
    <section className="frame library" aria-labelledby="library" ref={section}>
      <div className="line">
        <h2 id="library">Library</h2>
      </div>
      <div className="library-tools">
        <label className="search">
          <Glyph id="search" />
          <input
            type="search"
            autoComplete="off"
            placeholder="Search by name, product or machine"
            aria-label="Search designs"
            value={query}
            onChange={(event) => search(event.target.value)}
          />
        </label>
        <div className="rate-switch" role="group" aria-label="Which designs">
          {(['yours', 'shared'] as const).map((id) => (
            <button type="button" key={id} aria-pressed={id === shown} onClick={() => setTab(id)}>
              {id === 'yours' ? 'Yours' : 'Shared'}
              {listing && <small>{listing[id].length}</small>}
            </button>
          ))}
        </div>
      </div>
      <p className="sr-only" role="status">
        {listing && query && `${entries.length} found`}
      </p>
      <div className="library-body">
        <div className="rows">
          {rows.length > 0 && (
            <table>
              <caption className="sr-only">
                {shown === 'yours' ? 'Your designs' : 'Shared designs'}
              </caption>
              <thead>
                <tr>
                  {heading('name', 'Name')}
                  <th scope="col">Output</th>
                  <th scope="col">Machines</th>
                  {heading('updated', 'Edited')}
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) =>
                  deleted.has(row.entry.id) ? (
                    <tr key={keyOf(row)}>
                      <td colSpan={5}>
                        <div className="deleted">
                          <Glyph id="trash" size={16} />
                          <span className="truncate">Deleted “{row.entry.name}”</span>
                          <button
                            type="button"
                            className="outline"
                            data-undo={row.entry.id}
                            aria-label={`Undo deleting ${row.entry.name}`}
                            onClick={() => void restore(row.entry).catch(report)}
                          >
                            <Glyph id="undo" size={15} />
                            Undo
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    <DesignRow
                      key={keyOf(row)}
                      row={row}
                      selected={row === selected}
                      expanded={expanded.has(row.entry.id)}
                      onSelect={() => setPicked(keyOf(row))}
                      onToggle={() => toggle(row.entry.id)}
                    >
                      {actions(row)}
                    </DesignRow>
                  ),
                )}
              </tbody>
            </table>
          )}
          {entries.length > limit && (
            <button type="button" className="outline wide" onClick={() => setLimit(limit + 100)}>
              Show more
            </button>
          )}
          {!rows.length && (
            <p className="empty" role="status">
              {problem ||
                (!listing
                  ? 'Loading the library…'
                  : query
                    ? `Nothing matches “${query}”.`
                    : shown === 'yours'
                      ? 'Nothing here yet. Start a factory, import a string, or ask your agent to build one.'
                      : 'No shared designs yet.')}
            </p>
          )}
        </div>
        {selected && <Preview row={selected} onCopy={() => void copy(selected)} />}
      </div>
      {editing?.what === 'export' && (
        <ExportWindow root={editing.root} onClose={() => setEditing(null)} />
      )}
      {editing?.what === 'name' && (
        <NameWindow
          title={editing.entry.book ? 'Rename book' : 'Rename blueprint'}
          name={editing.entry.name}
          icon={editing.entry.icon}
          onSave={(name, icon) => {
            const { entry, root } = editing
            relabel(root.blueprint_book ?? root.blueprint!, name, icon)
            encode(root)
              .then((string) => api.save(entry.id, { string, revision: entry.revision }))
              .then(reload, report)
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  )
}

const Machines = ({ sheet }: { sheet: Sheet }) => (
  <span className="machine-counts">
    {sheet.machines.map(([name, count]) => (
      <span key={name} title={label(name)}>
        <Icon name={name} size={17} />
        <span className="sr-only">{label(name)}</span>
        {count}
      </span>
    ))}
  </span>
)

function DesignRow({
  row,
  selected,
  expanded,
  onSelect,
  onToggle,
  children,
}: {
  row: Row
  selected: boolean
  expanded: boolean
  onSelect: () => void
  onToggle: () => void
  children: ReactNode
}) {
  const { entry, sheet, page } = row
  const { name, out } = sheet
  return (
    <tr
      className={page ? 'book-page' : undefined}
      data-selected={selected || undefined}
      onClick={onSelect}
      onFocus={onSelect}
    >
      <th scope="row">
        <div className="identity">
          <span className="entry-icon">
            <img className="mini" src={previewOf(entry, page)} alt="" loading="lazy" />
            <Icon name={sheet.icon} size={24} />
            {!page && entry.book && <b aria-hidden="true">{entry.pages}</b>}
          </span>
          {!page && entry.sheets && (
            <IconButton
              glyph={expanded ? 'down' : 'right'}
              size={14}
              label={`Pages of ${name}`}
              aria-expanded={expanded}
              onClick={onToggle}
            />
          )}
          <div className="entry-text">
            <Link to={linkOf(row)} className="truncate" title={name} data-link={keyOf(row)}>
              {name}
            </Link>
            <small className="truncate">
              {[out, !page && ago(entry.updated)].filter(Boolean).join(' · ')}
            </small>
          </div>
          {!page && entry.mine && entry.shared && (
            <span className="listed" title="Listed publicly">
              <Glyph id="globe" size={14} />
              <span className="sr-only">Listed publicly</span>
            </span>
          )}
        </div>
      </th>
      <td>{out}</td>
      <td>
        <Machines sheet={sheet} />
      </td>
      <td>{!page && ago(entry.updated)}</td>
      <td>
        <div className="entry-actions">{children}</div>
      </td>
    </tr>
  )
}

function Preview({ row, onCopy }: { row: Row; onCopy: () => void }) {
  const { entry, sheet, page } = row
  const [w, h] = sheet.size
  const units = sheet.item && sheet.out ? ' ' + sheet.item.toLowerCase() : ''
  return (
    <aside className="preview" aria-label={`Preview of ${sheet.name}`}>
      <img src={previewOf(entry, page)} alt={w ? 'Map of the layout' : 'Empty'} />
      <h3>{sheet.name}</h3>
      <dl>
        <div>
          <dt>Output</dt>
          <dd>{sheet.out?.replace('/', units + '/') || '—'}</dd>
        </div>
        <div>
          <dt>Machines</dt>
          <dd>{sheet.machines.length ? <Machines sheet={sheet} /> : '—'}</dd>
        </div>
        <div>
          <dt>Size</dt>
          <dd>{w ? `${Math.ceil(w)} × ${Math.ceil(h)} tiles` : 'Empty'}</dd>
        </div>
      </dl>
      <div className="preview-actions">
        <Link to={linkOf(row)} className="primary">
          Open
        </Link>
        <button type="button" className="outline" onClick={onCopy}>
          Copy
        </button>
      </div>
    </aside>
  )
}

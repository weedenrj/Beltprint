import { useEffect, useRef, useState } from 'react'
import { factoryViews, pages } from '../../shared/blueprint'
import { isNested } from '../../shared/book'
import type { PageEdit } from '../../shared/book'
import type { Blueprint, Root } from '../../shared/types'
import { copyDesign, copyText } from '../clipboard'
import { Glyph } from '../glyphs'
import { Link, navigate } from '../router'
import { Icon, IconButton, MenuItem, notify, Popup } from '../ui'
import { pageRoot } from '../windows/Export'
import { useEditor } from './context'
import { RatesButton } from './Panel'

export const source = 'https://github.com/weedenrj/Beltprint'

export function Header() {
  const editor = useEditor()
  return (
    <header className={editor.isBook ? 'book' : undefined}>
      <h1 className="sr-only">{editor.name}</h1>
      <div className="bar frame">
        <Link
          to="/"
          className="logo"
          aria-label="Beltprint library"
          title="Library"
          onClick={(event) => {
            const { unsaved, state } = editor.saving
            const lost = unsaved && state !== 'saving'
            if (lost && !confirm('Your last changes are not saved. Leave anyway?'))
              event.preventDefault()
          }}
        >
          <img width="28" height="28" src="/mark.svg" alt="" />
        </Link>
        <FileMenu />
        <SaveState />
        <div className="history">
          <IconButton
            glyph="undo"
            label="Undo"
            hint="Ctrl Z"
            disabled={!editor.history.back.length}
            onClick={editor.undo}
          />
          <IconButton
            glyph="redo"
            label="Redo"
            hint="Ctrl Y"
            disabled={!editor.history.forward.length}
            onClick={editor.redo}
          />
        </div>
      </div>
      <div className="actions frame">
        <RatesButton />
        <CopyButtons />
      </div>
      {editor.isBook && <PageStrip />}
      <Trouble />
    </header>
  )
}

function FileMenu() {
  const editor = useEditor()
  const { view } = editor
  return (
    <Popup
      className="file"
      label="Blueprint menu"
      trigger={
        <>
          <span className="truncate">{editor.name}</span>
          <Glyph id="down" />
        </>
      }
    >
      <MenuItem glyph="plus" onClick={() => navigate('/new')}>
        New blueprint
      </MenuItem>
      <MenuItem glyph="book" onClick={() => navigate('/')}>
        Library
      </MenuItem>
      <MenuItem glyph="import" shortcut="Ctrl V" onClick={() => editor.show({ kind: 'import' })}>
        Import
      </MenuItem>
      <hr />
      <MenuItem glyph="pen" onClick={() => editor.show({ kind: 'name', page: false })}>
        {editor.isBook ? 'Rename book' : 'Rename'}
      </MenuItem>
      <MenuItem glyph="target" onClick={editor.openTarget}>
        {editor.goal ? 'Edit target' : 'Set target'}
      </MenuItem>
      <MenuItem glyph="list" shortcut="B" onClick={() => editor.toggleList()}>
        Build list
      </MenuItem>
      <MenuItem
        glyph="grid"
        shortcut="G"
        aria-pressed={view.grid}
        onClick={() => editor.toggle('grid')}
      >
        Grid lines
      </MenuItem>
      <MenuItem
        glyph="blocks"
        shortcut="Alt"
        aria-pressed={view.alt}
        onClick={() => editor.toggle('alt')}
      >
        Recipe icons
      </MenuItem>
      <MenuItem glyph="keyboard" shortcut="?" onClick={() => editor.show({ kind: 'help' })}>
        Shortcuts
      </MenuItem>
      <div className="foot">
        <button type="button" onClick={() => editor.show({ kind: 'credits' })}>
          Icons © Wube
        </button>
        <a href={source} target="_blank" rel="noopener">
          Source ↗
        </a>
      </div>
    </Popup>
  )
}

function SaveState() {
  const { saving } = useEditor()
  const { entry, state } = saving
  if (state === 'new') return null
  if (entry && !entry.mine && state === 'saved')
    return (
      <span className="saved" title="Your first change saves a copy in your library.">
        Shared design
      </span>
    )
  return (
    <span className="saved">
      {state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved' : 'Not saved'}
    </span>
  )
}

// Says why the last change is not stored, and what to do about it.
function Trouble() {
  const { saving } = useEditor()
  const { state, problem } = saving
  return (
    <div className="trouble" role="alert">
      {state === 'failed' && (
        <div className="frame">
          <span>Not saved. {problem}</span>
          <button type="button" className="outline" onClick={() => void saving.flush()}>
            Try again
          </button>
        </div>
      )}
      {state === 'conflict' && (
        <div className="frame">
          <span>This design was changed somewhere else while you were editing.</span>
          <button type="button" className="outline" onClick={() => void saving.takeTheirs()}>
            Load latest
          </button>
          <button type="button" className="outline" onClick={() => void saving.keepMine()}>
            Keep mine
          </button>
        </div>
      )}
      {state === 'deleted' && (
        <div className="frame">
          <span>This design was deleted.</span>
          <button type="button" className="outline" onClick={() => void saving.keepMine()}>
            Save as a new design
          </button>
        </div>
      )}
    </div>
  )
}

function CopyButtons() {
  const editor = useEditor()
  const { root, bp, isBook, isEmpty, saving } = editor
  const { entry } = saving
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])
  const count = pages(root).length
  const countText = `${count} ${count === 1 ? 'page' : 'pages'}`
  const nothing = isEmpty && !isBook
  const copy = async (root: Root) =>
    setCopied(await copyDesign(root, () => editor.show({ kind: 'copy', root })))
  return (
    <div className="split">
      <button
        type="button"
        className="primary copy"
        title="Copy the import string for Factorio"
        disabled={nothing}
        onClick={() => void copy(root)}
      >
        <Glyph id={copied ? 'check' : 'copy'} />
        <span>
          {isBook ? 'Copy book' : 'Copy'}
          {isBook && <small> {countText}</small>}
        </span>
      </button>
      <Popup
        className="primary more"
        label="Copy and share options"
        aria-label="Copy and share options"
        trigger={<Glyph id="down" />}
        box="notes"
      >
        {isBook && (
          <>
            <MenuItem
              glyph="book"
              note={countText + ' in one string'}
              onClick={() => void copy(root)}
            >
              Whole book
            </MenuItem>
            <MenuItem
              glyph="copy"
              note={bp.label || `Page ${editor.page + 1}`}
              disabled={isEmpty}
              onClick={() => void copy(pageRoot(bp))}
            >
              This page only
            </MenuItem>
          </>
        )}
        <MenuItem
          glyph="export"
          note="String or .txt file"
          disabled={nothing}
          onClick={() => editor.show({ kind: 'export' })}
        >
          Export
        </MenuItem>
        <MenuItem
          glyph="link"
          note="Anyone with the link can open it"
          disabled={!entry}
          onClick={() =>
            void copyText(`${location.origin}/d/${entry!.id}`).then(
              () => notify('Link copied.'),
              () => notify('Your browser blocked the copy. Copy the address from the address bar.'),
            )
          }
        >
          Copy link
        </MenuItem>
        {entry?.mine && (
          <MenuItem
            glyph="globe"
            note={
              entry.shared ? 'Everyone sees it in the library' : 'Only people with the link see it'
            }
            aria-pressed={entry.shared}
            onClick={async () => {
              const { shared } = entry
              if (await saving.share(!shared))
                notify(
                  shared
                    ? 'Removed from the shared designs.'
                    : 'Everyone can find it under Shared now.',
                )
            }}
          >
            {entry.shared ? 'Listed publicly' : 'List publicly'}
          </MenuItem>
        )}
      </Popup>
    </div>
  )
}

const pageIcons = ({ icons }: Blueprint) =>
  (Array.isArray(icons) ? icons : []).map((icon) => icon?.signal?.name).filter(Boolean)
const nameOf = ({ label }: Blueprint, i: number) => label || `Page ${i + 1}`

function PageStrip() {
  const editor = useEditor()
  const { root, page } = editor
  const list = pages(root)
  // Saved factories use short names for their floors.
  const views = factoryViews(list)
  const tabs = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const strip = tabs.current!
    const tab = strip.children[page] as HTMLElement | undefined
    if (tab) strip.scrollLeft = tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2
  }, [page, list.length])
  return (
    <nav className={list.length > 3 ? 'pages frame many' : 'pages frame'} aria-label="Book pages">
      <IconButton
        glyph="left"
        label="Previous page"
        hint="Page Up"
        disabled={!page}
        onClick={() => editor.stepPage(-1)}
      />
      <PageList />
      <IconButton
        glyph="right"
        label="Next page"
        hint="Page Down"
        disabled={page === list.length - 1}
        onClick={() => editor.stepPage(1)}
      />
      <div className="tabs" ref={tabs}>
        {list.map((bp, i) => (
          <button
            type="button"
            key={i}
            title={nameOf(bp, i)}
            aria-current={i === page ? 'page' : undefined}
            onClick={() => i !== page && editor.openPage(i)}
          >
            {(views && i === 2 ? ['factory-2'] : pageIcons(bp).slice(0, 2)).map((id, k) => (
              <Icon key={k} name={id} size={20} />
            ))}
            <span className="truncate">{views?.[i] || nameOf(bp, i)}</span>
          </button>
        ))}
      </div>
    </nav>
  )
}

// Every page in order, with the edits that apply to the open one.
function PageList() {
  const editor = useEditor()
  const { root, page, bp } = editor
  const [query, setQuery] = useState('')
  const list = pages(root)
  const locked = isNested(root)
  const words = query.toLowerCase().trim()
  const edit = (edit: PageEdit) => editor.editBook(edit)
  return (
    <Popup
      stay
      box="page-list"
      className="current"
      label="All pages"
      aria-label={`All pages, ${page + 1} / ${list.length} ${nameOf(bp, page)}`}
      trigger={
        <>
          <span>
            {page + 1} / {list.length}
          </span>
          <span className="truncate name">{nameOf(bp, page)}</span>
          <Glyph id="down" />
        </>
      }
    >
      <div className="page-tools" role="group" aria-label={`Edit ${nameOf(bp, page)}`}>
        <IconButton
          glyph="pen"
          label="Rename page"
          onClick={() => editor.show({ kind: 'name', page: true })}
        />
        <IconButton
          glyph="up"
          label="Move page up"
          disabled={locked || !page}
          onClick={() => edit({ type: 'move', page, to: page - 1 })}
        />
        <IconButton
          glyph="down"
          label="Move page down"
          disabled={locked || page === list.length - 1}
          onClick={() => edit({ type: 'move', page, to: page + 1 })}
        />
        <IconButton
          glyph="copy"
          label="Duplicate page"
          disabled={locked}
          onClick={() => edit({ type: 'duplicate', page })}
        />
        <IconButton
          glyph="trash"
          label="Delete page"
          disabled={locked || list.length === 1}
          onClick={() => edit({ type: 'delete', page })}
        />
        <button
          type="button"
          className="outline"
          disabled={locked}
          onClick={() => edit({ type: 'add' })}
        >
          <Glyph id="plus" size={16} />
          Add page
        </button>
      </div>
      {locked && <p>Books inside books can’t be rearranged here yet.</p>}
      {list.length > 12 && (
        <input
          className="field"
          type="search"
          placeholder="Find a page"
          aria-label="Find a page"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      )}
      {list.map(
        (bp, i) =>
          nameOf(bp, i).toLowerCase().includes(words) && (
            <button
              type="button"
              key={i}
              className="row"
              aria-current={i === page ? 'page' : undefined}
              onClick={() => i !== page && editor.openPage(i)}
            >
              <Icon name={pageIcons(bp)[0] || 'blueprint'} size={28} />
              <span className="truncate">{nameOf(bp, i)}</span>
              <small>{i + 1}</small>
            </button>
          ),
      )}
    </Popup>
  )
}

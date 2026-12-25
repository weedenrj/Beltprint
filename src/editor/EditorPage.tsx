import { useEffect, useState } from 'react'
import { decode, empty, label, recipesFor } from '../../shared/blueprint'
import { newBook } from '../../shared/book'
import { filterItems } from '../../shared/catalog'
import { recipes } from '../../shared/data'
import { goalText, parseGoal } from '../../shared/goals'
import { api } from '../api'
import { Chooser } from '../Chooser'
import { Link } from '../router'
import { CopyWindow, ExportWindow, pageRoot } from '../windows/Export'
import { CreditsWindow, HelpWindow } from '../windows/Help'
import { ImportWindow, useImports } from '../windows/Import'
import type { Source } from '../windows/Import'
import { NameWindow } from '../windows/Name'
import { EditorProvider, useEditor } from './context'
import { Editor } from './editor'
import { Grid } from './Grid'
import { Header } from './Header'
import { Panel, RatesButton } from './Panel'
import { setOpenEditor } from './open'

// A new blueprint exists only on this page until its first change.
function fresh(query: URLSearchParams) {
  if (query.has('book')) return new Editor(newBook('Untitled book'))
  const goal = parseGoal(query.get('goal') ?? '')
  if (!goal) return new Editor(empty('Untitled blueprint'))
  const text = goalText(goal)
  const title = text.slice(text.indexOf(' ') + 1, text.lastIndexOf('/'))
  return new Editor(empty(label(title)), { goals: { 0: text } })
}

export function EditorPage({ address }: { address: string }) {
  const { pathname, searchParams } = new URL(address, location.origin)
  const id = pathname.split('/')[2]
  const [editor, setEditor] = useState(() => (id ? null : fresh(searchParams)))
  const [problem, setProblem] = useState('')
  useEffect(() => {
    if (!id) return
    let live = true
    const load = async () => {
      const design = await api.read(id)
      const root = await decode(design.string)
      const page = Number(searchParams.get('page')) - 1
      if (live) setEditor(new Editor(root, design.preferences, page, design))
    }
    load().catch((error: Error) => live && setProblem(error.message))
    return () => void (live = false)
  }, [address])

  if (problem)
    return (
      <main className="message">
        <h1>Nothing to open here</h1>
        <p>{problem}</p>
        <Link to="/" className="outline">
          Go to the library
        </Link>
      </main>
    )
  if (!editor)
    return (
      <main className="message" aria-busy="true">
        <p role="status">Opening the blueprint…</p>
      </main>
    )
  return (
    <EditorProvider value={editor}>
      <Workspace />
    </EditorProvider>
  )
}

function Workspace() {
  const editor = useEditor()
  const [source, setSource] = useState<Source | null>(null)
  const drop = useImports(setSource)

  // Save what is left and stop listening when the editor closes.
  useEffect(() => {
    const following = editor.saving.watch()
    const stop = editor.subscribe(following.refresh)
    setOpenEditor(editor)
    const leave = (event: BeforeUnloadEvent) => {
      if (!editor.saving.unsaved) return
      void editor.saving.flush()
      event.preventDefault()
    }
    const hide = () => document.hidden && void editor.saving.flush()
    window.addEventListener('beforeunload', leave)
    document.addEventListener('visibilitychange', hide)
    return () => {
      stop()
      following.stop()
      setOpenEditor(null)
      window.removeEventListener('beforeunload', leave)
      document.removeEventListener('visibilitychange', hide)
      void editor.saving.flush()
    }
  }, [editor])
  useEffect(() => {
    document.title = editor.name + ' · Beltprint'
  }, [editor.name])

  return (
    <div className="editor">
      <a
        className="skip primary"
        href="#grid"
        onClick={(event) => {
          event.preventDefault()
          editor.focus()
        }}
      >
        Skip to the grid
      </a>
      <Header />
      <main data-book={editor.isBook || undefined}>
        <Panel />
        <Grid />
        <RatesButton bar />
      </main>
      <Windows />
      {source && <ImportWindow source={source} onClose={() => setSource(null)} />}
      {drop}
    </div>
  )
}

function Windows() {
  const editor = useEditor()
  const { window, root, bp, isBook } = editor
  const close = () => editor.show(null)
  switch (window?.kind) {
    case 'name': {
      const page = window.page || !isBook
      const subject = page ? bp : root.blueprint_book!
      const icon = subject.icons?.[0]?.signal?.name
      return (
        <NameWindow
          title={!isBook ? 'Rename blueprint' : page ? 'Rename page' : 'Rename book'}
          name={subject.label ?? ''}
          icon={icon ?? (page ? 'blueprint' : 'blueprint-book')}
          onSave={(name, icon) => editor.setName(name, icon, page)}
          onClose={close}
        />
      )
    }
    case 'choose': {
      const [part] = editor.selection
      if (!part) return null
      return window.filter ? (
        <Chooser
          title="Inserter filter"
          ids={filterItems}
          current={part.filters?.[0]?.name}
          clear="No filter"
          custom
          onChoose={(name) =>
            editor.edit((e) => {
              e.use_filters = !!name
              e.filters = name ? [{ index: 1, name }] : []
              e.filter_mode = 'whitelist'
            })
          }
          onClose={close}
        />
      ) : (
        <Chooser
          title="Recipe"
          ids={recipesFor(part.name)}
          current={part.recipe}
          clear="No recipe"
          custom
          note={(id) => recipes.get(id)!.seconds + ' s'}
          onChoose={(name) =>
            editor.edit((e) => {
              if (name) e.recipe = name
              else delete e.recipe
            })
          }
          onClose={close}
        />
      )
    }
    case 'export':
      return <ExportWindow root={root} page={isBook ? pageRoot(bp) : undefined} onClose={close} />
    case 'copy':
      return <CopyWindow root={window.root} onClose={close} />
    case 'import':
      return <ImportWindow onClose={close} />
    case 'help':
      return <HelpWindow onClose={close} />
    case 'credits':
      return <CreditsWindow onClose={close} />
  }
  return null
}

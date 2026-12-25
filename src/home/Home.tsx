import { useState } from 'react'
import { goalText } from '../../shared/goals'
import { source as repository } from '../editor/Header'
import { Glyph } from '../glyphs'
import { Link, navigate } from '../router'
import { TargetForm } from '../TargetForm'
import { ConnectWindow } from '../windows/Connect'
import { CreditsWindow } from '../windows/Help'
import { ImportWindow, useImports } from '../windows/Import'
import type { Source } from '../windows/Import'
import { LibraryList } from './LibraryList'
import { useLibrary } from './library'

export function Home({ connect }: { connect: boolean }) {
  const [source, setSource] = useState<Source | null>(null)
  const [open, setOpen] = useState<'connect' | 'credits' | null>(connect ? 'connect' : null)
  const drop = useImports(setSource)
  const library = useLibrary()
  return (
    <div className="home">
      <header>
        <h1 tabIndex={-1}>
          <img width="44" height="44" src="/mark.svg" alt="" />
          <span>
            Belt<b>print</b>
          </span>
        </h1>
        <p className="tagline">Plan a Factorio factory, or let your agent build it</p>
      </header>
      <main>
        <section className="frame start" aria-labelledby="new-factory">
          <div className="line">
            <h2 id="new-factory">New factory</h2>
          </div>
          <p>
            Pick what to make and how fast. Beltprint works out the machines and inputs, and can lay
            out the line.
          </p>
          <TargetForm
            verb="Plan line"
            onSubmit={(goal) => navigate('/new?goal=' + encodeURIComponent(goalText(goal)))}
          />
          <div className="or">or start with</div>
          <div className="choices">
            <Link to="/new" className="outline">
              <Glyph id="plus" />
              Blank
            </Link>
            <Link to="/new?book" className="outline">
              <Glyph id="book" />
              Book
            </Link>
            <button type="button" className="outline" onClick={() => setSource({})}>
              <Glyph id="import" />
              Import
            </button>
          </div>
        </section>
        <section className="frame agent" aria-labelledby="connect-agent">
          <div className="line">
            <h2 id="connect-agent">Connect an agent</h2>
          </div>
          <p>
            Claude and other agents can read this library, build in it while you watch, and hand you
            the string to paste into Factorio. Try asking:
          </p>
          <ul>
            <li>Build me a line for 45 red circuits a minute.</li>
            <li>Find a shared green circuit design and double its output.</li>
            <li>What is holding back my science factory?</li>
          </ul>
          <button type="button" className="primary" onClick={() => setOpen('connect')}>
            <Glyph id="agent" />
            Get your address
          </button>
        </section>
        <LibraryList library={library} />
      </main>
      <footer>
        <p>
          An unofficial fan tool. Factorio icons © Wube Software Ltd. Factory buildings from
          Factorissimo 3.
        </p>
        <button type="button" onClick={() => setOpen('credits')}>
          Artwork
        </button>
        <a href="/llms.txt">For agents</a>
        <a href={repository}>Source</a>
      </footer>
      {open === 'connect' && (
        <ConnectWindow
          onClose={() => {
            setOpen(null)
            library.reload()
          }}
        />
      )}
      {open === 'credits' && <CreditsWindow onClose={() => setOpen(null)} />}
      {source && <ImportWindow source={source} onClose={() => setSource(null)} />}
      {drop}
    </div>
  )
}

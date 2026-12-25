import { Component, StrictMode, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { EditorPage } from './editor/EditorPage'
import { Home } from './home/Home'
import { Link, navigate, rename, useAddress } from './router'
import { Notices, notify } from './ui'
import { registerTools } from './webmcp'
import { OpenLibraryWindow } from './windows/Connect'
import './styles/base.css'
import './styles/editor.css'
import './styles/home.css'

const title = document.title

// A library link carries its key after the #, where no server or log sees it. Take it out of the
// address at once.
function takeKey() {
  const key = new URLSearchParams(location.hash.slice(1)).get('key')
  if (key) rename(location.pathname + location.search)
  return key
}
const linked = takeKey()

function App() {
  const address = useAddress()
  const { pathname, searchParams } = new URL(address, location.origin)
  const [key, setKey] = useState(linked)
  // Raised when another library opens, to start the page over
  const [library, setLibrary] = useState(0)
  useEffect(() => {
    const read = () => setKey((key) => takeKey() ?? key)
    addEventListener('hashchange', read)
    return () => removeEventListener('hashchange', read)
  }, [])

  // Tell keyboard and screen reader users that the page changed.
  const first = useRef(true)
  useEffect(() => {
    if (pathname === '/') document.title = title
    if (!first.current) document.querySelector<HTMLElement>('h1[tabindex]')?.focus()
    first.current = false
  }, [address])

  return (
    <>
      {pathname === '/' ? (
        <Home key={address + library} connect={searchParams.has('connect')} />
      ) : pathname === '/new' || /^\/d\/[\w-]+$/.test(pathname) ? (
        <EditorPage key={address} address={address} />
      ) : (
        <main className="message">
          <h1 tabIndex={-1}>Nothing at this address</h1>
          <Link to="/" className="outline">
            Go to the library
          </Link>
        </main>
      )}
      {key && (
        <OpenLibraryWindow
          libraryKey={key}
          onClose={() => setKey(null)}
          onOpen={() => {
            setKey(null)
            setLibrary(library + 1)
            navigate('/', true)
            notify('Library opened.')
          }}
        />
      )}
      <Notices />
    </>
  )
}

// Says so when the page itself fails, instead of leaving a blank screen.
class Failure extends Component<{ children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError = () => ({ failed: true })
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="message">
        <h1 tabIndex={-1} ref={(heading) => heading?.focus()}>
          Something broke on this page
        </h1>
        <p>Your saved designs are still in your library.</p>
        <button type="button" className="outline" onClick={() => location.reload()}>
          Reload the page
        </button>
        <a href="/">Go to the library</a>
      </main>
    )
  }
}

createRoot(document.querySelector('#root')!).render(
  <StrictMode>
    <Failure>
      <App />
    </Failure>
  </StrictMode>,
)
void registerTools()

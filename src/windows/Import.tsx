import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { navigate } from '../router'
import { Dialog, notify } from '../ui'

export type Source = { text?: string; files?: File[] }

export function ImportWindow({ source = {}, onClose }: { source?: Source; onClose: () => void }) {
  const [text, setText] = useState(source.text ?? '')
  const [files, setFiles] = useState(source.files ?? [])
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const picker = useRef<HTMLInputElement>(null)

  async function add() {
    setBusy(true)
    setProblem('')
    const problems: string[] = []
    const added: string[] = []
    const failed: File[] = []
    if (!files.length)
      await api.create({ string: text }).then(
        ({ id }) => added.push(id),
        (error: Error) => problems.push(error.message),
      )
    for (const file of files)
      try {
        const { id } = await api.create({ string: await file.text() })
        added.push(id)
      } catch (error) {
        failed.push(file)
        problems.push(`${file.name}: ${(error as Error).message}`)
      }
    setBusy(false)
    if (problems.length) {
      // Keep only what still needs attention.
      setFiles(failed)
      setProblem([added.length && `${added.length} added.`, ...problems].filter(Boolean).join('\n'))
      return
    }
    onClose()
    if (added.length === 1) return navigate('/d/' + added[0])
    navigate('/')
    notify(`${added.length} designs added to your library.`)
  }

  return (
    <Dialog title="Import" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void add()
        }}
      >
        {files.length ? (
          <ul className="files">
            {files.map((file) => (
              <li key={file.name}>{file.name}</li>
            ))}
          </ul>
        ) : (
          <textarea
            aria-label="Blueprint or book string"
            placeholder="Paste a blueprint string, a book string or JSON"
            spellCheck={false}
            required
            data-focus
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        )}
        <div className="error" role="alert">
          {problem}
        </div>
        <div className="buttons">
          <input
            ref={picker}
            type="file"
            accept=".txt,.json,.bp"
            multiple
            hidden
            onChange={({ target }) => setFiles([...target.files!])}
          />
          <button type="button" className="outline" onClick={() => picker.current!.click()}>
            Choose files
          </button>
          <button className="primary" disabled={busy}>
            {files.length > 1 ? `Import ${files.length} files` : 'Import'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

// Pasting or dropping a blueprint anywhere on the page starts an import.
export function useImports(start: (source: Source) => void) {
  const [over, setOver] = useState(false)
  const latest = useRef(start)
  useEffect(() => {
    latest.current = start
  })
  useEffect(() => {
    const listening = new AbortController()
    const { signal } = listening
    const waiting = () => !document.querySelector(':modal')
    document.addEventListener(
      'paste',
      (event) => {
        if ((event.target as Element).matches('input, textarea, select') || !waiting()) return
        const text = event.clipboardData?.getData('text').trim()
        if (!text) return
        // The window takes the focus at once, and would receive the same paste again.
        event.preventDefault()
        latest.current({ text })
      },
      { signal },
    )
    document.addEventListener(
      'dragover',
      (event) => {
        if (!event.dataTransfer?.types.includes('Files')) return
        event.preventDefault()
        setOver(waiting())
      },
      { signal },
    )
    document.addEventListener('dragleave', (event) => !event.relatedTarget && setOver(false), {
      signal,
    })
    document.addEventListener(
      'drop',
      (event) => {
        const files = [...(event.dataTransfer?.files ?? [])]
        if (!files.length) return
        event.preventDefault()
        setOver(false)
        if (waiting()) latest.current({ files })
      },
      { signal },
    )
    return () => listening.abort()
  }, [])
  return over ? <div className="drop">Drop to import</div> : null
}

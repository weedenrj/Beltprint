import { useEffect, useState } from 'react'
import { encode } from '../../shared/blueprint'
import type { Blueprint, Root } from '../../shared/types'
import { copyDesign, download } from '../clipboard'
import { Dialog } from '../ui'

const nameOf = ({ blueprint_book, blueprint }: Root) =>
  blueprint_book?.label || blueprint?.label || 'Blueprint'

function useString(root: Root) {
  const [state, setState] = useState<{ root?: Root; text?: string; problem?: string }>({})
  useEffect(() => {
    let live = true
    encode(root).then(
      (text) => live && setState({ root, text }),
      (error: Error) => live && setState({ root, problem: error.message }),
    )
    return () => void (live = false)
  }, [root])
  return state.root === root ? state : {}
}
const Output = ({ text, focus }: { text?: string; focus?: boolean }) => (
  <textarea
    aria-label="Import string"
    readOnly
    key={text}
    defaultValue={text ?? 'Preparing…'}
    ref={(field) => {
      if (focus && text) field?.select()
    }}
  />
)

export function ExportWindow({
  root,
  page,
  onClose,
}: {
  root: Root
  // The open page of a book, to export on its own
  page?: Root
  onClose: () => void
}) {
  const [alone, setAlone] = useState(false)
  const data = alone && page ? page : root
  const { text, problem } = useString(data)
  const [blocked, setBlocked] = useState(false)
  return (
    <Dialog title={`Export ${nameOf(data)}`} onClose={onClose}>
      {page && (
        <select
          aria-label="What to export"
          value={alone ? 'page' : 'book'}
          onChange={(event) => setAlone(event.target.value === 'page')}
        >
          <option value="book">Whole book</option>
          <option value="page">This page only</option>
        </select>
      )}
      <Output text={text} focus={blocked} />
      <div className="error" role="alert">
        {problem ?? (blocked && 'Your browser blocked the copy. Press Ctrl C or ⌘C.')}
      </div>
      <div className="buttons">
        <button
          type="button"
          className="outline"
          disabled={!text}
          onClick={() => download(nameOf(data), text!)}
        >
          Download .txt
        </button>
        <button
          type="button"
          className="primary"
          disabled={!text}
          onClick={async () => {
            if (await copyDesign(data, () => setBlocked(true))) onClose()
          }}
        >
          Copy string
        </button>
      </div>
    </Dialog>
  )
}

// For browsers that refuse to write to the clipboard
export function CopyWindow({ root, onClose }: { root: Root; onClose: () => void }) {
  const { text, problem } = useString(root)
  return (
    <Dialog title={`Copy ${nameOf(root)}`} onClose={onClose}>
      <Output text={text} focus />
      <div className="error" role="alert">
        {problem}
      </div>
      <p>Press Ctrl C or ⌘C, or touch and hold to copy.</p>
    </Dialog>
  )
}
export const pageRoot = (blueprint: Blueprint): Root => ({ blueprint })

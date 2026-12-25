import { useEffect, useState } from 'react'
import type { Access } from '../../shared/api'
import { api } from '../api'
import { copyText } from '../clipboard'
import { Dialog, notify } from '../ui'

function Copyable({ label, text }: { label: string; text: string }) {
  return (
    <div className="copyable">
      <input
        className="field"
        readOnly
        aria-label={label}
        value={text}
        onFocus={(event) => event.target.select()}
      />
      <button
        type="button"
        className="outline"
        aria-label={`Copy ${label.toLowerCase()}`}
        onClick={() =>
          void copyText(text).then(
            () => notify(`${label} copied.`),
            () => notify('Your browser blocked the copy. Select the text and press Ctrl C or ⌘C.'),
          )
        }
      >
        Copy
      </button>
    </div>
  )
}

// The address an agent uses, and the link that opens the same library on another device.
export function ConnectWindow({ onClose }: { onClose: () => void }) {
  const [access, setAccess] = useState<Access | null>(null)
  const [problem, setProblem] = useState('')
  const load = (request: Promise<Access>) =>
    request.then(setAccess, (error: Error) => setProblem(error.message))
  useEffect(() => void load(api.access()), [])
  return (
    <Dialog title="Connect an agent" onClose={onClose} className="connect">
      <p>
        Your agent can search designs, build new ones and hand you the string to paste into
        Factorio. What it saves appears in your library.
      </p>
      <div className="error" role="alert">
        {problem}
      </div>
      {!access && !problem && <p role="status">Getting your address…</p>}
      {access && (
        <>
          <h3>Claude Code</h3>
          <Copyable
            label="Command"
            text={`claude mcp add --transport http beltprint ${access.mcp}`}
          />
          <h3>Claude, ChatGPT, Cursor and others</h3>
          <p>Add a custom connector or remote MCP server with this address.</p>
          <Copyable label="Address" text={access.mcp} />
          <h3>Your library on another device</h3>
          <Copyable label="Library link" text={access.link} />
          <p>
            The address and the link both open your library, so share them only with agents and
            people you trust.
          </p>
          <div className="buttons">
            <button
              type="button"
              className="outline"
              onClick={() => {
                if (
                  confirm(
                    'Make a new address? Agents and devices that use the old one lose access.',
                  )
                )
                  void load(api.resetKey()).then(() => notify('The old address no longer works.'))
              }}
            >
              New address
            </button>
            <button type="button" className="primary" onClick={onClose}>
              Done
            </button>
          </div>
        </>
      )}
    </Dialog>
  )
}

// Someone followed a library link. Ask first, because it replaces the library in this browser.
export function OpenLibraryWindow({
  libraryKey,
  onOpen,
  onClose,
}: {
  libraryKey: string
  onOpen: () => void
  onClose: () => void
}) {
  const [found, setFound] = useState<Awaited<ReturnType<typeof api.checkKey>> | null>(null)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    api.checkKey(libraryKey).then(
      (found) => (found.same ? onClose() : setFound(found)),
      (error: Error) => setProblem(error.message),
    )
  }, [libraryKey])
  const count = (n: number) => `${n} ${n === 1 ? 'design' : 'designs'}`
  // Open once there is something to read, so a screen reader starts with the question.
  if (!found && !problem) return null
  return (
    <Dialog title="Open this library?" onClose={onClose}>
      <div className="error" role="alert">
        {problem}
      </div>
      {found && (
        <>
          <p tabIndex={-1} data-focus>
            The link opens a library with {count(found.designs)}.
            {found.yours > 0 && ` The ${count(found.yours)} in this browser will move into it.`}
          </p>
          <div className="buttons">
            <button type="button" className="outline" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="primary"
              onClick={() =>
                api
                  .openLibrary(libraryKey)
                  .then(onOpen, (error: Error) => setProblem(error.message))
              }
            >
              Open library
            </button>
          </div>
        </>
      )}
    </Dialog>
  )
}

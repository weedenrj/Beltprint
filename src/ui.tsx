import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { imageURL } from '../shared/catalog'
import { initials } from './art'
import { Glyph } from './glyphs'
import type { GlyphName } from './glyphs'

const mac = /Mac|iP(hone|ad|od)/.test(navigator.platform)
// Shortcuts as this computer writes them
export const keys = (text: string) =>
  mac ? text.replaceAll('Ctrl ', '⌘').replaceAll('Alt', '⌥') : text
export const Key = ({ children }: { children: string }) => <kbd>{keys(children)}</kbd>

export function Icon({ name, size = 26 }: { name: string; size?: number }) {
  const url = imageURL(name)
  const [broken, setBroken] = useState<string>()
  if (!url || broken === url)
    return (
      // The style sheet draws the initials, so they never count as text of the row around them.
      <i
        className="item initials"
        data-initials={initials(name)}
        style={{ width: size, height: size }}
        aria-hidden="true"
      />
    )
  return (
    <img
      className="item"
      src={url}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      draggable={false}
      onError={() => setBroken(url)}
    />
  )
}

export function IconButton({
  glyph,
  label,
  hint,
  size,
  ...props
}: { glyph: GlyphName; label: string; hint?: string; size?: number } & ComponentProps<'button'>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={hint ? `${label} (${keys(hint)})` : label}
      {...props}
    >
      <Glyph id={glyph} size={size} />
    </button>
  )
}

export function Dialog({
  title,
  onClose,
  children,
  className,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  // Closing before the element leaves the page gives focus back to whatever opened it.
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    dialog.querySelector<HTMLElement>('[data-focus]')?.focus()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={className}
      aria-labelledby={id}
      onCancel={(event) => {
        if (event.target !== ref.current) return
        event.preventDefault()
        onClose()
      }}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className="line">
        <h2 id={id}>{title}</h2>
        <IconButton glyph="close" label="Close" onClick={onClose} />
      </div>
      {children}
      {/* The page behind an open window can neither show nor speak a message. */}
      <Notices />
    </dialog>
  )
}

// A button that opens a small window beside itself.
export function Popup({
  label,
  trigger,
  box: boxClass,
  stay,
  children,
  ...props
}: {
  label: string
  trigger: ReactNode
  box?: string
  // Remain open after a choice
  stay?: boolean
  children: ReactNode
} & Omit<ComponentProps<'button'>, 'children'>) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button type="button" ref={button} title={label} popoverTarget={id} {...props}>
        {trigger}
      </button>
      <div
        ref={box}
        id={id}
        popover="auto"
        className={'menu ' + (boxClass ?? '')}
        role="group"
        aria-label={label}
        onToggle={(event) => setOpen(event.newState === 'open')}
        onBeforeToggle={(event) => {
          if (event.newState !== 'open') return
          setOpen(true)
          const { style } = box.current!
          const r = button.current!.getBoundingClientRect()
          const width = parseFloat(getComputedStyle(box.current!).width) || 250
          const left = r.left + width > innerWidth - 8 ? r.right - width : r.left
          style.left = Math.max(8, left) + 'px'
          // Open upward when the button is near the bottom.
          const up = r.bottom > innerHeight * 0.7
          style.top = up ? 'auto' : r.bottom + 6 + 'px'
          style.bottom = up ? innerHeight - r.top + 6 + 'px' : 'auto'
          style.maxHeight = (up ? r.top : innerHeight - r.bottom) - 14 + 'px'
        }}
        onClick={(event) => {
          if (!stay && (event.target as Element).closest('button, a')) box.current!.hidePopover()
        }}
      >
        {open && children}
      </div>
    </>
  )
}
export function MenuItem({
  glyph,
  note,
  shortcut,
  children,
  ...props
}: { glyph: GlyphName; note?: string; shortcut?: string } & ComponentProps<'button'>) {
  return (
    <button type="button" {...props}>
      <Glyph id={glyph} />
      <span>
        {children}
        {note && <small>{note}</small>}
      </span>
      {shortcut && <Key>{shortcut}</Key>}
    </button>
  )
}

// Short messages. One with an action stays until it is used or replaced.
type Notice = { text: string; action?: { label: string; run: () => void }; id: number }
let notice: Notice | null = null
let timer: ReturnType<typeof setTimeout>
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
const changed = () => listeners.forEach((listener) => listener())
export function notify(text: string, action?: Notice['action']) {
  notice = text ? { text, action, id: (notice?.id ?? 0) + 1 } : null
  clearTimeout(timer)
  if (text && !action) timer = setTimeout(() => notify(''), 5000)
  changed()
}
// Spoken by screen readers and never shown.
let spoken = ''
export function announce(text: string) {
  // A repeated sentence has to differ before it is read again.
  spoken = text === spoken ? text + '\u00a0' : text
  changed()
}

export function Notices() {
  const now = useSyncExternalStore(subscribe, () => notice)
  const said = useSyncExternalStore(subscribe, () => spoken)
  return (
    <>
      <div className="notices" role="status">
        {now && (
          <div className="notice" key={now.id}>
            {now.text}
            {now.action && (
              <button
                type="button"
                className="outline"
                onClick={() => {
                  now.action!.run()
                  notify('')
                }}
              >
                {now.action.label}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="sr-only" aria-live="polite">
        {said}
      </div>
    </>
  )
}

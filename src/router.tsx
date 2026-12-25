import { useSyncExternalStore } from 'react'
import type { ComponentProps } from 'react'

const listeners = new Set<() => void>()
const read = () => location.pathname + location.search
// The address the page was rendered for. The editor can rename its own address without a reload.
let current = read()
function show() {
  current = read()
  listeners.forEach((listener) => listener())
}
addEventListener('popstate', show)

export function navigate(to: string, replace = false) {
  history[replace ? 'replaceState' : 'pushState'](null, '', to)
  show()
  scrollTo(0, 0)
}
export const rename = (to: string) => history.replaceState(null, '', to)
export const useAddress = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    () => current,
  )

export function Link({ to, ...props }: { to: string } & Omit<ComponentProps<'a'>, 'href'>) {
  return (
    <a
      {...props}
      href={to}
      onClick={(event) => {
        props.onClick?.(event)
        // Leave new tabs and downloads to the browser.
        if (
          event.defaultPrevented ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        )
          return
        event.preventDefault()
        navigate(to)
      }}
    />
  )
}

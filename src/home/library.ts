import { useEffect, useState } from 'react'
import type { Listing } from '../../shared/api'
import { api } from '../api'

// Your designs and the shared ones. The list follows changes an agent makes.
export function useLibrary() {
  const [query, setQuery] = useState('')
  const [listing, setListing] = useState<Listing | null>(null)
  const [problem, setProblem] = useState('')
  // Raise to connect again, such as after the browser gets its first library
  const [turn, setTurn] = useState(0)

  useEffect(() => {
    let live = true
    const load = () =>
      api.library(query).then(
        (listing) => {
          if (!live) return
          setListing(listing)
          setProblem('')
        },
        (error: Error) => live && setProblem(error.message),
      )
    const wait = setTimeout(load, query ? 150 : 0)
    const source = new EventSource('/api/events')
    source.onmessage = load
    // Changes can be missed while the connection is down.
    source.onerror = () => (source.onopen = load)
    return () => {
      live = false
      clearTimeout(wait)
      source.close()
    }
  }, [query, turn])

  return { listing, problem, query, search: setQuery, reload: () => setTurn((turn) => turn + 1) }
}
export type LibraryState = ReturnType<typeof useLibrary>

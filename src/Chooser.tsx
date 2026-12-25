import { useDeferredValue, useState } from 'react'
import { label } from '../shared/blueprint'
import { filterItems } from '../shared/catalog'
import { fluids, recipes } from '../shared/data'
import { goalText } from '../shared/goals'
import { sources } from '../shared/processes'
import { Glyph } from './glyphs'
import { Dialog, Icon } from './ui'

const nicknames: Record<string, string> = {
  'electronic-circuit': 'green chip green circuit',
  'advanced-circuit': 'red chip red circuit',
  'processing-unit': 'blue chip blue circuit',
  'copper-cable': 'wire',
}
const searchText = (id: string) =>
  [
    label(id),
    nicknames[id],
    sources.has(id) && goalText({ item: id, amount: 2, unit: 's' }),
    sources.get(id)?.map(label),
  ]
    .flat()
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

const known = (id: string) => recipes.has(id) || fluids.has(id) || filterItems.includes(id)

// One picker for products, recipes, filters and icons.
export function Chooser({
  title,
  ids,
  current,
  note,
  clear,
  custom,
  onChoose,
  onClose,
}: {
  title: string
  ids: string[]
  current?: string | null
  note?: (id: string) => string
  // Name of the button that removes the current choice
  clear?: string
  // Accept an internal name from a mod
  custom?: boolean
  onChoose: (id: string | null) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState('')
  const search = (query: string) => {
    const words = query.toLowerCase().replaceAll('-', ' ').trim()
    const found = ids.filter((id) => searchText(id).includes(words))
    const typed = words.replaceAll(' ', '-')
    if (custom && !found.length && !known(typed) && /^[a-z0-9_-]+$/.test(typed)) found.push(typed)
    return found
  }
  const settled = useDeferredValue(query)
  const found = search(settled)
  const pick = (id: string | null) => {
    onChoose(id)
    onClose()
  }
  return (
    <Dialog title={title} onClose={onClose} className="chooser">
      <form
        onSubmit={(event) => {
          event.preventDefault()
          const [first] = search(query)
          if (query.trim() && first) pick(first)
        }}
      >
        <label className="search">
          <Glyph id="search" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search"
            aria-label={`Search ${title.toLowerCase()}`}
            autoComplete="off"
            data-focus
          />
        </label>
      </form>
      <p className="sr-only" role="status">
        {settled.trim() && `${found.length} matches`}
      </p>
      <div className="tiles scroll">
        {clear && current && (
          <button type="button" className="tile" onClick={() => pick(null)}>
            <Glyph id="close" size={32} />
            <span>{clear}</span>
          </button>
        )}
        {found.map((id) => (
          <button
            type="button"
            key={id}
            className="tile"
            aria-current={id === current || undefined}
            onClick={() => pick(id)}
          >
            <Icon name={id} size={32} />
            <span>{label(id)}</span>
            {note && <small>{ids.includes(id) ? note(id) : 'Custom'}</small>}
          </button>
        ))}
        {!found.length && <p>Nothing matches.</p>}
      </div>
    </Dialog>
  )
}

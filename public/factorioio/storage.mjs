import { parts } from './base.mjs'
import { bounds, empty, pages, starter, validate } from './core.mjs'
import { newBook } from './book.mjs'
import { buildLine, parseGoal } from './goals.mjs'
import { productionSummary } from './rates.mjs'

const prefix = 'rjw.factorio.v1.'
// Refresh cached library rows when the calculation or default display unit changes.
const rateVersion = 4
export const newId = () => crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-')
export const get = (key) => localStorage.getItem(prefix + key)
export function set(key, value) {
  if (value === null) localStorage.removeItem(prefix + key)
  else localStorage.setItem(prefix + key, value)
}

// A quota error writing the index must not strand a partial save or replace a good draft.
function commit(changes) {
  const previous = []
  try {
    for (const [key, value] of changes) {
      const old = get(key)
      if (old === value) continue
      set(key, value)
      previous.push([key, old])
    }
  } catch (error) {
    for (const [key, value] of previous.reverse()) set(key, value)
    throw error
  }
}

function defaults() {
  const target = '50 red chips/min'
  const red = empty('Red circuits')
  Object.assign(red.blueprint, buildLine(parseGoal(target)))
  return [
    { root: starter(), page: 0, preferences: {} },
    { root: newBook('Starter book', [starter(), red]), page: 0, preferences: { goals: { 1: target } } },
  ]
}

// Profiles created before the library became home also have unmarked starter copies.
export function hasWork() {
  const ids = Object.keys(index())
  if (!ids.length) return false
  if (ids.length > 2) return true
  const key = ({ root, preferences }) => JSON.stringify([root, preferences.goals || {}])
  const starters = new Set(defaults().map(key))
  return ids.some((id) => {
    try {
      const doc = read(id)
      return !starters.delete(key(doc)) || Object.values(doc.preferences).some((p) => p?.values?.length)
    } catch {
      return true // Keep damaged entries accessible for recovery.
    }
  })
}

export function describe({ root, preferences }, page) {
  const sheets = pages(root)
  const book = page == null && !!root.blueprint_book
  const first = sheets[page ?? 0]
  const subject = book ? root.blueprint_book : first
  const { w, h } = bounds(first)
  const counts = new Map()
  for (const sheet of book ? sheets : [first]) {
    for (const { name } of sheet.entities || []) {
      const p = parts.get(name)
      if (p?.categories || p?.mining || p?.lab || p?.boiler || (!p && /-furnace$|-mining-drill$/.test(name)))
        counts.set(name, (counts.get(name) ?? 0) + 1)
    }
  }
  const summary = book ? null : productionSummary(root, page ?? 0, preferences)
  return {
    rateVersion,
    name: subject.label || (page != null ? 'Page ' + (page + 1) : book ? 'Untitled book' : 'Untitled blueprint'),
    icon: subject.icons?.[0]?.signal?.name || (book ? 'blueprint-book' : summary.icon || 'blueprint'),
    book,
    pages: book ? sheets.length : 1,
    out: book ? sheets.length + (sheets.length === 1 ? ' page' : ' pages') : w ? summary.out : 'Empty',
    item: summary?.item,
    machines: [...counts].sort((a, b) => b[1] - a[1]).slice(0, 2),
    size: [w, h],
  }
}

function index() {
  const entries = JSON.parse(get('index') || '{}')
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) throw Error('Invalid library index.')
  return entries
}

export function read(id) {
  const doc = JSON.parse(get(id))
  if (!doc?.root) throw Error('Draft unavailable.')
  validate(doc.root)
  if (!Number.isInteger(doc.page)) doc.page = 0
  if (!doc.preferences || typeof doc.preferences !== 'object') doc.preferences = {}
  return doc
}

export function list(backfill = false) {
  const entries = index()
  let changed = false
  const rows = []
  for (const [id, entry] of Object.entries(entries)) {
    if (!entry || typeof entry !== 'object') continue
    if (backfill && (!entry.machines || (!entry.book && entry.rateVersion !== rateVersion))) {
      try {
        Object.assign(entry, describe(read(id)))
        changed = true
      } catch {
        // A missing or invalid draft must not hide healthy neighbors.
      }
    }
    const row = { ...entry, id }
    if (typeof row.name !== 'string') row.name = 'Untitled'
    if (!Array.isArray(row.machines) || !row.machines.every(Array.isArray)) row.machines = []
    rows.push(row)
  }
  if (changed) {
    try {
      set('index', JSON.stringify(entries))
    } catch {
      // Summaries can still be shown in a full browser profile.
    }
  }
  return rows.sort((a, b) => b.time - a.time)
}

export function write(id, doc) {
  const entries = index()
  const entry = { ...describe(doc), time: Date.now() }
  entries[id] = entry
  commit([[id, JSON.stringify(doc)], ['index', JSON.stringify(entries)]])
  return { ...entry, id }
}

export function remove(id, unsaved = null) {
  const entries = index()
  // If the pre-delete flush hit quota, Undo still needs the latest canvas.
  const saved = unsaved
    ? { id, entry: { ...describe(unsaved), time: Date.now() }, data: JSON.stringify(unsaved) }
    : { id, entry: entries[id], data: get(id) }
  delete entries[id]
  commit([[id, null], ['index', JSON.stringify(entries)]])
  return saved
}

export function restore({ id, entry, data }) {
  const entries = index()
  entries[id] = entry
  commit([[id, data], ['index', JSON.stringify(entries)]])
}

function append(entries, docs, extra = []) {
  const time = Date.now()
  const changes = docs.map((doc, i) => {
    const id = newId()
    entries[id] = { ...describe(doc), time: time - docs.length + 1 + i }
    return [id, JSON.stringify(doc)]
  })
  commit([...changes, ['index', JSON.stringify(entries)], ...extra])
}

// An explicit import keeps same-name edits and never resets an existing page or target.
export function importDesigns(roots) {
  const entries = index()
  const missing = new Map(roots.map((root) => [JSON.stringify(root), root]))
  for (const id of Object.keys(entries)) {
    try {
      missing.delete(JSON.stringify(read(id).root))
    } catch {
      // An unreadable draft is left untouched.
    }
  }
  const docs = Array.from(missing.values(), (root) => ({ root, page: 0, preferences: {} }))
  if (docs.length) append(entries, docs)
  return docs.length
}

export function seed(requested = false) {
  if (!requested && get('seeded')) return
  const entries = index()
  if (Object.keys(entries).length) return set('seeded', '1')
  append(entries, defaults(), [['seeded', '1']])
}

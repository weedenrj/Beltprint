import { empty, version } from './core.mjs'

export function newBook(name, sheets = [empty('Page 1')]) {
  return {
    blueprint_book: {
      item: 'blueprint-book', label: name, version, active_index: 0,
      blueprints: sheets.map((sheet, index) => ({ ...sheet, index })),
    },
  }
}

export function isNested(root) {
  const entries = root.blueprint_book?.blueprints
  return Array.isArray(entries) && entries.some((entry) => entry?.blueprint_book)
}

// Edit a detached document. Pages have editor positions, while the game counts
// every book slot, including upgrade and deconstruction planners.
export function editPages(doc, action, from, to) {
  const book = doc.root.blueprint_book
  const entries = book?.blueprints
  if (!Array.isArray(entries)) throw Error('Invalid book.')
  if (isNested(doc.root)) throw Error("Nested books can't be rearranged here yet")

  const record = (value) => value && typeof value === 'object' && !Array.isArray(value)
  const prefs = doc.preferences ?? {}
  if (!record(prefs)) throw Error('Invalid preferences.')
  const slots = []
  const rows = []
  entries.forEach((entry, slot) => {
    if (!record(entry)) throw Error('Invalid book entry.')
    if (!('blueprint' in entry)) return
    if (!record(entry.blueprint)) throw Error('Invalid blueprint.')
    const index = rows.length
    slots.push(slot)
    rows.push({ entry, index, goal: prefs.goals?.[index], settings: prefs['page' + index] })
  })
  const n = rows.length
  const valid = (i) => Number.isInteger(i) && i >= 0 && i < n
  if (!n || (action !== 'add' && action !== 'restore' && !valid(from))) throw Error('Invalid page.')
  const activeSlot = Number.isInteger(book.active_index) ? book.active_index : 0
  let active = entries.find((e) => e.index === activeSlot) ?? entries[activeSlot] ?? entries[0]
  let open = rows[doc.page]?.entry ?? rows[0].entry
  let index, removed
  if (action === 'move') {
    if (!valid(to)) throw Error('Invalid destination.')
    index = to
    rows.splice(to, 0, ...rows.splice(from, 1))
    // Move whole wrappers between blueprint slots, leaving planners in place.
    for (const [i, row] of rows.entries()) entries[slots[i]] = row.entry
  } else if (action === 'delete') {
    if (n === 1) throw Error('A book needs one page')
    const [row] = rows.splice(from, 1)
    removed = { ...row, slot: slots[from], active: active === row.entry, open: open === row.entry }
    entries.splice(removed.slot, 1)
    index = Math.min(from, n - 2)
    if (removed.active) active = rows[index].entry
    if (removed.open) open = rows[index].entry
  } else {
    let row, slot
    if (action === 'add') {
      index = n
      slot = entries.length
      row = { entry: empty('Page ' + (n + 1)) }
    } else if (action === 'duplicate') {
      index = from + 1
      slot = slots[from] + 1
      row = structuredClone(rows[from])
      const bp = row.entry.blueprint
      bp.label = (bp.label || 'Page ' + index) + ' copy'
    } else if (action === 'restore') {
      if (!record(from?.entry?.blueprint) || entries.includes(from.entry))
        throw Error('Invalid deleted page.')
      index = to ?? Math.min(from.index, n)
      if (!valid(index) && index !== n) throw Error('Invalid destination.')
      // Keep the same number of planners before the page if its neighbors allow.
      const first = index ? slots[index - 1] + 1 : 0
      slot = Math.max(first, Math.min(index + from.slot - from.index, slots[index] ?? entries.length))
      row = from
      if (from.active) active = row.entry
      if (from.open) open = row.entry
    } else throw Error('Unknown page action.')
    entries.splice(slot, 0, row.entry)
    rows.splice(index, 0, { ...row, index: null })
  }

  for (const [slot, entry] of entries.entries()) entry.index = slot
  book.active_index = active.index
  doc.page = rows.findIndex((row) => row.entry === open)
  for (let i = 0; i < n; i++) delete prefs['page' + i]
  if (prefs.goals) prefs.goals = {}
  rows.forEach(({ goal, settings }, i) => {
    if (goal !== undefined) {
      prefs.goals ??= {}
      prefs.goals[i] = goal
    }
    if (settings !== undefined) prefs['page' + i] = settings
  })
  doc.preferences = prefs
  // The editor can reuse history for surviving pages. New pages start fresh.
  return { index, order: rows.map((row) => row.index), removed }
}

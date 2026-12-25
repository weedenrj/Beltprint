import { empty, version } from './blueprint'
import { fluids } from './data'
import type { Blueprint, BookEntry, Document, Icon, PageSettings, Root } from './types'

type Row = {
  entry: BookEntry & { blueprint: Blueprint }
  // Position before the edit, or null for a page that did not exist
  index: number | null
  goal?: string
  settings?: PageSettings
}
export type RemovedPage = Row & { index: number; slot: number; active: boolean; open: boolean }
export type PageEdit =
  | { type: 'add' }
  | { type: 'delete'; page: number }
  | { type: 'duplicate'; page: number }
  | { type: 'move'; page: number; to: number }
  | { type: 'restore'; removed: RemovedPage; to?: number }

export function newBook(name: string, sheets: Root[] = [empty('Page 1')]) {
  return {
    blueprint_book: {
      item: 'blueprint-book',
      label: name,
      version,
      active_index: 0,
      blueprints: sheets.map((sheet, index) => ({ ...sheet, index })),
    },
  }
}

// Rename a blueprint or book, or change its first icon.
export function relabel(
  subject: { label?: string; icons?: Icon[] },
  name?: string,
  icon?: string | null,
) {
  if (name) subject.label = name
  if (!icon) return
  const others = Array.isArray(subject.icons) ? subject.icons.filter((i) => i?.index > 1) : []
  const type = fluids.has(icon) ? 'fluid' : 'item'
  subject.icons = [{ index: 1, signal: { type, name: icon } }, ...others]
}

export function isNested(root: Root) {
  const entries = root.blueprint_book?.blueprints
  return Array.isArray(entries) && entries.some((entry) => entry?.blueprint_book)
}

// Edit a detached document. Pages have editor positions, while the game counts
// every book slot, including upgrade and deconstruction planners.
export function editPages(doc: Document, edit: PageEdit) {
  const book = doc.root.blueprint_book
  const entries = book?.blueprints
  if (!Array.isArray(entries)) throw Error('Invalid book.')
  if (isNested(doc.root)) throw Error("Nested books can't be rearranged here yet")

  const record = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value)
  const prefs = doc.preferences ?? {}
  if (!record(prefs)) throw Error('Invalid preferences.')
  const slots: number[] = []
  const rows: Row[] = []
  entries.forEach((entry, slot) => {
    if (!record(entry)) throw Error('Invalid book entry.')
    if (!('blueprint' in entry)) return
    if (!record(entry.blueprint)) throw Error('Invalid blueprint.')
    const index = rows.length
    slots.push(slot)
    rows.push({
      entry: entry as Row['entry'],
      index,
      goal: prefs.goals?.[index],
      settings: prefs['page' + index] as PageSettings | undefined,
    })
  })
  const n = rows.length
  const valid = (i: number) => Number.isInteger(i) && i >= 0 && i < n
  if (!n || ('page' in edit && !valid(edit.page))) throw Error('Invalid page.')
  const activeSlot = Number.isInteger(book!.active_index) ? book!.active_index! : 0
  let active = entries.find((e) => e.index === activeSlot) ?? entries[activeSlot] ?? entries[0]
  let open = rows[doc.page]?.entry ?? rows[0].entry
  let index: number
  let removed: RemovedPage | undefined
  if (edit.type === 'move') {
    if (!valid(edit.to)) throw Error('Invalid destination.')
    index = edit.to
    rows.splice(edit.to, 0, ...rows.splice(edit.page, 1))
    // Move whole wrappers between blueprint slots, leaving planners in place.
    for (const [i, row] of rows.entries()) entries[slots[i]] = row.entry
  } else if (edit.type === 'delete') {
    if (n === 1) throw Error('A book needs one page')
    const [row] = rows.splice(edit.page, 1)
    removed = {
      ...row,
      index: edit.page,
      slot: slots[edit.page],
      active: active === row.entry,
      open: open === row.entry,
    }
    entries.splice(removed.slot, 1)
    index = Math.min(edit.page, n - 2)
    if (removed.active) active = rows[index].entry
    if (removed.open) open = rows[index].entry
  } else {
    let row: Row, slot: number
    if (edit.type === 'add') {
      index = n
      slot = entries.length
      row = { entry: empty('Page ' + (n + 1)), index: null }
    } else if (edit.type === 'duplicate') {
      index = edit.page + 1
      slot = slots[edit.page] + 1
      row = structuredClone(rows[edit.page])
      const bp = row.entry.blueprint
      bp.label = (bp.label || 'Page ' + index) + ' copy'
    } else {
      const old = edit.removed
      if (!record(old?.entry?.blueprint) || entries.includes(old.entry))
        throw Error('Invalid deleted page.')
      index = edit.to ?? Math.min(old.index, n)
      if (!valid(index) && index !== n) throw Error('Invalid destination.')
      // Keep the same number of planners before the page if its neighbors allow.
      const first = index ? slots[index - 1] + 1 : 0
      slot = Math.max(first, Math.min(index + old.slot - old.index, slots[index] ?? entries.length))
      row = old
      if (old.active) active = row.entry
      if (old.open) open = row.entry
    }
    entries.splice(slot, 0, row.entry)
    rows.splice(index, 0, { ...row, index: null })
  }

  for (const [slot, entry] of entries.entries()) entry.index = slot
  book!.active_index = active.index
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

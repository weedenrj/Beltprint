// Designs live in one SQLite file. Each keeps the string Factorio reads and the targets it can't hold.
import { Database } from 'bun:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Change, Design, Entry, Saved } from '../shared/api'
import { decode, encode } from '../shared/blueprint'
import { describe, starters, summaryVersion } from '../shared/describe'
import type { Preferences, Root } from '../shared/types'

// An error worth showing to the person or agent who made the request.
export class Problem extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

type Row = {
  id: string
  owner: string
  string: string
  preferences: string
  summary: string
  shared: number
  revision: number
  updated_at: number
}
type Content = { root?: Root } & Partial<Saved>
// Hears how many bytes a save adds, and may refuse them
export type Keep = (bytes: number) => void

// Each entry upgrades the file by one version. Add to the end and never edit an old one.
const schema = [
  `CREATE TABLE designs (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL, -- hash of a library key, or empty for the starter designs
    name TEXT NOT NULL,
    string TEXT NOT NULL,
    preferences TEXT NOT NULL,
    summary TEXT NOT NULL,
    shared INTEGER NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deleted_at INTEGER
  ) STRICT;
  CREATE INDEX designs_by_owner ON designs (owner, updated_at);
  CREATE INDEX designs_shared ON designs (updated_at) WHERE shared = 1;`,
]
const day = 24 * 60 * 60 * 1000
const limit = 2000
export const megabyte = 1024 * 1024
// The largest popular books take 2.9 MB.
export const largest = 3 * megabyte

const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
export function randomText(length: number) {
  let text = ''
  while (text.length < length)
    for (const byte of crypto.getRandomValues(new Uint8Array(length)))
      if (byte < 248 && text.length < length) text += letters[byte % 62]
  return text
}
// A key opens one library. Only its hash is stored.
export const newKey = () => randomText(32)
export const isKey = (key: unknown): key is string =>
  typeof key === 'string' && /^[A-Za-z0-9]{32}$/.test(key)
export const ownerOf = (key: string) => new Bun.CryptoHasher('sha256').update(key).digest('hex')

// Targets and supplies as the editor writes them. Anything else is left out, because other players
// may open this design.
function clean({ goals, patch, ...pages }: Preferences): Preferences {
  const pick = (from: unknown, fits: (value: unknown) => boolean) =>
    Object.fromEntries(Object.entries(from ?? {}).filter(([, value]) => fits(value)))
  const isText = (value: unknown) => typeof value === 'string' && value.length <= 200
  const isNumber = (value: unknown) => value === null || Number.isFinite(value)
  const isSetting = (value: unknown) =>
    Array.isArray(value)
      ? value.length <= 100 && value.every(isNumber)
      : isText(value) || isNumber(value) || typeof value === 'boolean'
  return {
    ...(goals && { goals: pick(goals, isText) as Preferences['goals'] }),
    ...(typeof patch === 'boolean' && { patch }),
    ...Object.fromEntries(
      Object.entries(pages)
        .filter(([, page]) => page instanceof Object && !Array.isArray(page))
        .map(([key, page]) => [key, pick(page, isSetting)]),
    ),
  }
}

export const tooLarge = () =>
  new Problem(413, 'This design is too large. One can take up to 3 MB.')
function fit(string: string) {
  if (string.length > largest) throw tooLarge()
  return string
}
async function prepare({ root, string, preferences: given }: Content) {
  fit(string ?? '')
  const preferences = clean(given ?? {})
  const settings = JSON.stringify(preferences)
  if (settings.length > 500_000) throw new Problem(400, 'There are too many targets and supplies.')
  let content: Root
  try {
    content = root ?? (await decode(string ?? ''))
  } catch (error) {
    throw new Problem(400, (error as Error).message)
  }
  const summary = describe({ root: content, preferences })
  // The list does without the page names of a book that has more than the largest popular ones.
  if (JSON.stringify(summary.sheets ?? []).length > 64_000) delete summary.sheets
  return {
    name: summary.name,
    // Keep a string from the game exactly as it was.
    string: !root && string!.trim().startsWith('0') ? string!.trim() : fit(await encode(content)),
    preferences: settings,
    summary: JSON.stringify(summary),
  }
}
type Stored = Pick<Row, 'string' | 'preferences' | 'summary'>
const sizeOf = (row: Stored) => row.string.length + row.preferences.length + row.summary.length

export class Library {
  #db: Database
  #capacity: number
  #watchers = new Set<(change: Change & { owner: string }) => void>()

  // The disk holds 5 GB. Saving stops before it is full, because then nothing would work.
  constructor(file: string, capacity = 4096 * megabyte) {
    this.#capacity = capacity
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
    const db = (this.#db = new Database(file, { create: true, strict: true }))
    db.run('PRAGMA journal_mode = WAL')
    db.run('PRAGMA synchronous = NORMAL')
    db.run('PRAGMA busy_timeout = 5000')
    const { user_version: version } = db.query('PRAGMA user_version').get() as {
      user_version: number
    }
    for (const [i, sql] of schema.entries())
      if (i >= version)
        db.transaction(() => {
          db.run(sql)
          db.run(`PRAGMA user_version = ${i + 1}`)
        })()
  }

  // Bring the starters and stored summaries up to date, then forget old deletions.
  async refresh() {
    const now = Date.now()
    for (const { id, ...content } of starters()) {
      const row = await prepare(content)
      this.#db
        .query(
          `INSERT INTO designs (id, owner, name, string, preferences, summary, shared, created_at, updated_at)
           VALUES ($id, '', $name, $string, $preferences, $summary, 1, $now, 0)
           ON CONFLICT (id) DO UPDATE SET name = $name, string = $string, preferences = $preferences, summary = $summary`,
        )
        .run({ id, ...row, now })
    }
    const stale = this.#db
      .query(`SELECT * FROM designs WHERE json_extract(summary, '$.version') IS NOT ?`)
      .all(summaryVersion) as Row[]
    for (const row of stale)
      try {
        const { name, summary } = await prepare({
          string: row.string,
          preferences: JSON.parse(row.preferences),
        })
        this.#db
          .query('UPDATE designs SET name = ?, summary = ? WHERE id = ? AND revision = ?')
          .run(name, summary, row.id, row.revision)
      } catch (error) {
        // One design that can't be described must not keep the server from starting.
        console.error(`Design ${row.id} kept its old summary.`, error)
      }
    this.#db.query('DELETE FROM designs WHERE deleted_at < ?').run(now - 30 * day)
  }

  #entry(row: Omit<Row, 'string' | 'preferences'>, owner: string | null): Entry {
    return {
      ...JSON.parse(row.summary),
      id: row.id,
      mine: !!owner && row.owner === owner,
      shared: !!row.shared,
      revision: row.revision,
      updated: row.updated_at,
    }
  }
  #row(id: string) {
    const row = this.#db
      .query('SELECT * FROM designs WHERE id = ? AND deleted_at IS NULL')
      .get(id) as Row | null
    if (!row) throw new Problem(404, 'This design does not exist, or it was deleted.')
    return row
  }
  #owned(id: string, owner: string) {
    const row = this.#row(id)
    if (row.owner !== owner) throw new Problem(403, 'This design belongs to another library.')
    return row
  }

  // Newest first. Every word has to appear in the name, product or machines.
  list(owner: string | null, { shared = false, query = '', count = limit } = {}) {
    const words = query
      .toLowerCase()
      .split(/[\s-]+/)
      .filter(Boolean)
      .slice(0, 8)
    const rows = this.#db
      .query(
        `SELECT id, owner, summary, shared, revision, updated_at FROM designs
         WHERE deleted_at IS NULL AND ${shared ? 'shared = 1' : 'owner = ?'}
         ${words.map(() => `AND instr(lower(name || ' ' || summary), ?)`).join(' ')}
         ORDER BY updated_at DESC, id LIMIT ?`,
      )
      .all(...(shared ? [] : [owner ?? '-']), ...words, count) as Row[]
    // Once the page names add up to 2 MB, the remaining books come without theirs.
    let room = 2 * megabyte
    return rows.map((row) => {
      const entry = this.#entry(row, owner)
      room -= row.summary.length
      if (room < 0) delete entry.sheets
      return entry
    })
  }

  // Anyone with the ID can read a design. IDs can't be guessed.
  read(id: string, owner: string | null): Design {
    const row = this.#row(id)
    return {
      ...this.#entry(row, owner),
      string: row.string,
      preferences: JSON.parse(row.preferences) as Preferences,
    }
  }

  // Only what a save adds counts, so editing a full library still works.
  #keep(row: Stored, old: Stored | null, keep?: Keep) {
    const added = sizeOf(row) - (old ? sizeOf(old) : 0)
    if (added <= 0) return
    const { used } = this.#db
      .query(
        `SELECT (page_count - freelist_count) * page_size AS used
         FROM pragma_page_count, pragma_freelist_count, pragma_page_size`,
      )
      .get() as { used: number }
    if (used + added > this.#capacity)
      throw new Problem(507, 'Beltprint has no space left for now. Copy this design to keep it.')
    keep?.(added)
  }

  async create(owner: string, content: Content, keep?: Keep) {
    const { total } = this.#db
      .query('SELECT count(*) AS total FROM designs WHERE owner = ? AND deleted_at IS NULL')
      .get(owner) as { total: number }
    if (total >= limit) throw new Problem(409, `A library holds up to ${limit} designs.`)
    const row = await prepare(content)
    this.#keep(row, null, keep)
    const id = randomText(12)
    this.#db
      .query(
        `INSERT INTO designs (id, owner, name, string, preferences, summary, shared, created_at, updated_at)
         VALUES ($id, $owner, $name, $string, $preferences, $summary, $shared, $now, $now)`,
      )
      .run({ id, owner, ...row, shared: content.shared ? 1 : 0, now: Date.now() })
    return this.#changed(id, owner)
  }

  // Pass the revision an edit started from, so nobody overwrites work they haven't seen.
  async update(id: string, owner: string, content: Content, keep?: Keep) {
    const old = this.#owned(id, owner)
    const row = await prepare({
      root: content.root,
      string: content.string ?? old.string,
      preferences: content.preferences ?? JSON.parse(old.preferences),
    })
    this.#keep(row, old, keep)
    const { changes } = this.#db
      .query(
        `UPDATE designs SET name = $name, string = $string, preferences = $preferences,
           summary = $summary, shared = $shared, revision = revision + 1, updated_at = $now
         WHERE id = $id AND owner = $owner AND revision = $revision AND deleted_at IS NULL`,
      )
      .run({
        id,
        owner,
        ...row,
        shared: (content.shared ?? old.shared) ? 1 : 0,
        now: Date.now(),
        revision: content.revision ?? old.revision,
      })
    if (!changes) throw new Problem(409, 'This design changed somewhere else in the meantime.')
    return this.#changed(id, owner)
  }

  // Deleted designs can come back for 30 days.
  remove(id: string, owner: string) {
    const { name, revision } = this.#entry(this.#owned(id, owner), owner)
    this.#db.query('UPDATE designs SET deleted_at = ? WHERE id = ?').run(Date.now(), id)
    this.#tell({ id, owner, revision, deleted: true })
    return name
  }
  restore(id: string, owner: string) {
    this.#db.query('UPDATE designs SET deleted_at = NULL WHERE id = ? AND owner = ?').run(id, owner)
    return this.#changed(id, owner)
  }

  // Joins one library to another, or moves it to a new key.
  move(from: string, to: string) {
    this.#db.query('UPDATE designs SET owner = ? WHERE owner = ?').run(to, from)
  }

  #changed(id: string, owner: string) {
    const entry = this.#entry(this.#owned(id, owner), owner)
    this.#tell({ id, owner, revision: entry.revision })
    return entry
  }
  #tell(change: Change & { owner: string }) {
    for (const watcher of this.#watchers) watcher(change)
  }
  watch(watcher: (change: Change & { owner: string }) => void) {
    this.#watchers.add(watcher)
    return () => void this.#watchers.delete(watcher)
  }
  close() {
    this.#db.close()
  }
}

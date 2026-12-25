import { Database } from 'bun:sqlite'
import { afterAll, beforeAll, expect, spyOn, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Library } from '../server/library'
import { decode, encode, starter } from '../shared/blueprint'
import { start } from './helpers'

let app: Awaited<ReturnType<typeof start>>
let string: string
beforeAll(async () => {
  app = await start()
  string = await encode(starter())
})
afterAll(() => app.stop())

test('a first save starts a private library that only its browser can change', async () => {
  const me = app.visitor(),
    someone = app.visitor()
  const saved = await me('/api/designs', 'POST', { string })
  expect(saved.status).toBe(200)
  expect(saved.headers.get('set-cookie')).toMatch(/^library=\w{32};.*HttpOnly/i)
  const { id, name, out } = await saved.json()
  expect({ name, out }).toEqual({ name: 'Green circuits', out: '6/s' })

  const mine = await (await me('/api/library')).json()
  expect(mine.yours.map((entry: { id: string }) => entry.id)).toEqual([id])
  const theirs = await (await someone('/api/library')).json()
  expect(theirs.yours).toEqual([])
  expect(theirs.shared.map((entry: { id: string }) => entry.id).sort()).toEqual([
    'green-circuits',
    'starter-book',
  ])

  // Anyone with the link can read it, and nobody else can write to it.
  const read = await (await someone('/api/designs/' + id)).json()
  expect(read).toMatchObject({ mine: false, string })
  expect((await someone('/api/designs/' + id, 'DELETE')).status).toBe(403)
  await someone('/api/designs', 'POST', { string })
  expect((await someone('/api/designs/' + id, 'PUT', { shared: true })).status).toBe(403)
  expect((await me('/api/designs/green-circuits', 'PUT', { shared: false })).status).toBe(403)
})

test('an edit based on an old revision is refused', async () => {
  const me = app.visitor()
  const { id, revision } = await (await me('/api/designs', 'POST', { string })).json()
  const next = await me('/api/designs/' + id, 'PUT', {
    preferences: { goals: { 0: '3 gears/s' } },
    revision,
  })
  expect((await next.json()).revision).toBe(revision + 1)
  const late = await me('/api/designs/' + id, 'PUT', { shared: true, revision })
  expect(late.status).toBe(409)
  const now = await (await me('/api/designs/' + id)).json()
  expect(now).toMatchObject({ shared: false, preferences: { goals: { 0: '3 gears/s' } }, string })
})

test('a deleted design comes back with undo', async () => {
  const me = app.visitor()
  const { id } = await (await me('/api/designs', 'POST', { string })).json()
  expect(await (await me('/api/designs/' + id, 'DELETE')).json()).toEqual({
    deleted: 'Green circuits',
  })
  expect((await me('/api/designs/' + id)).status).toBe(404)
  expect((await me(`/api/designs/${id}/restore`, 'POST')).status).toBe(200)
  expect((await me('/api/designs/' + id)).status).toBe(200)
})

test('bad input gets a reason instead of a stack trace', async () => {
  const me = app.visitor()
  const bad = await me('/api/designs', 'POST', { string: 'hello' })
  expect(bad.status).toBe(400)
  expect((await bad.json()).error).toBe('Paste a complete Factorio string or blueprint JSON.')
  expect((await me('/api/nothing')).status).toBe(404)
})

test('uploads count by their real size, even when a request leaves it out', async () => {
  const fresh = await start()
  const half = new Uint8Array(4 * 1024 * 1024)
  const upload = async () => {
    // A body that arrives in pieces has no size up front.
    const body = new ReadableStream({
      start(pieces) {
        pieces.enqueue(half)
        pieces.enqueue(half)
        pieces.close()
      },
    })
    return (await fetch(fresh.origin + '/api/key/check', { method: 'POST', body })).status
  }
  for (let i = 0; i < 8; i++) expect(await upload()).toBe(400)
  expect(await upload()).toBe(429)
  fresh.stop()
})

test("a design from someone else can't break the list everyone sees", async () => {
  const me = app.visitor()
  const save = (root: object, preferences = {}) =>
    me('/api/designs', 'POST', { string: JSON.stringify(root), preferences })
  const page = { blueprint: { entities: [] } }
  for (const root of [
    { blueprint: { icons: [{ index: 1, signal: { name: {} } }] } },
    { blueprint: { label: {} } },
    { blueprint: { description: {} } },
    { blueprint_book: { blueprints: [page], icons: [{ index: 1, signal: { name: 7 } }] } },
    { blueprint_book: { blueprints: [null, page] } },
    { blueprint_book: { blueprints: Array(1001).fill(page) } },
  ])
    expect((await save(root)).status).toBe(400)

  // Long names are cut, and settings the editor never writes are left out.
  const settings = { smelting: 'iron-plate', values: [1, null] }
  const saved = await save(
    { blueprint: { label: 'x'.repeat(9000) } },
    {
      goals: { 0: '3 gears/s', 1: {} },
      patch: 'yes',
      page0: { ...settings, odd: {}, values2: ['a'] },
      page1: 'text',
    },
  )
  const design = await (await me('/api/designs/' + (await saved.json()).id)).json()
  expect(design.name).toHaveLength(200)
  expect(design.preferences).toEqual({ goals: { 0: '3 gears/s' }, page0: settings })
})

test('designs survive a restart, even beside one that can not be read', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'beltprint-'))
  const file = join(folder, 'beltprint.db')
  const before = new Library(file)
  const { id } = await before.create('me', { string })
  const damaged = await before.create('me', { string })
  before.close()
  const db = new Database(file)
  db.run(`UPDATE designs SET summary = json_set(summary, '$.version', 0)`)
  db.run(`UPDATE designs SET string = 'damaged' WHERE id = ?`, [damaged.id])
  db.close()

  const log = spyOn(console, 'error').mockImplementation(() => {})
  const after = new Library(file)
  await after.refresh()
  expect(log).toHaveBeenCalledTimes(1)
  log.mockRestore()
  expect(after.read(id, 'me')).toMatchObject({ mine: true, string, version: 1 })
  expect(after.list('me')).toHaveLength(2)
  after.close()
  rmSync(folder, { recursive: true })
})

test('the library link opens the same library in another browser and brings its designs along', async () => {
  const laptop = app.visitor(),
    phone = app.visitor()
  await laptop('/api/designs', 'POST', { string })
  await phone('/api/designs', 'POST', { string })
  const { link, mcp } = await (await laptop('/api/key', 'POST')).json()
  const key = link.split('#key=')[1]
  expect(mcp).toBe(`${app.origin}/mcp/${key}`)
  expect(await (await phone('/api/key/check', 'POST', { key })).json()).toEqual({
    designs: 1,
    yours: 1,
    same: false,
  })
  await phone('/api/key', 'PUT', { key })
  expect((await (await laptop('/api/library')).json()).yours).toHaveLength(2)

  // A new address closes the old one.
  await laptop('/api/key', 'DELETE')
  expect((await (await laptop('/api/library')).json()).yours).toHaveLength(2)
  expect((await (await phone('/api/library')).json()).yours).toHaveLength(0)
})

test('other sites need a key, because cookies only count on our own pages', async () => {
  const me = app.visitor()
  const { id } = await (await me('/api/designs', 'POST', { string })).json()
  const cross = { 'Sec-Fetch-Site': 'cross-site' }
  expect((await me('/api/designs/' + id, 'DELETE', undefined, cross)).status).toBe(403)
  expect((await me('/api/designs', 'POST', { string }, cross)).status).toBe(403)
  const { link } = await (await me('/api/key', 'POST')).json()
  const bearer = { ...cross, Authorization: 'Bearer ' + link.split('#key=')[1] }
  expect((await app.visitor()('/api/designs', 'POST', { string }, bearer)).status).toBe(200)
  expect((await (await me('/api/library')).json()).yours).toHaveLength(2)
  expect(
    (await app.visitor()('/api/library', 'GET', undefined, { Authorization: 'Bearer short' }))
      .status,
  ).toBe(401)
})

test('import strings and previews are plain links', async () => {
  const me = app.visitor()
  expect(await (await me('/d/green-circuits.txt')).text()).toBe(string)
  const page = await decode(await (await me('/d/starter-book.txt?page=2')).text())
  expect(page.blueprint?.label).toBe('Red circuits')
  expect((await me('/d/starter-book.txt?page=9')).status).toBe(404)
  const map = await me('/api/designs/starter-book/preview.svg?page=2')
  expect(map.headers.get('content-type')).toBe('image/svg+xml')
  expect(await map.text()).toStartWith('<svg')
})

test('an open page hears about changes as they are saved', async () => {
  const me = app.visitor(),
    watcher = app.visitor()
  const { id } = await (await me('/api/designs', 'POST', { string })).json()
  const stream = (await watcher('/api/events?design=' + id)).body!.getReader()
  await stream.read()
  await me('/api/designs/' + id, 'PUT', { shared: true })
  const { value } = await stream.read()
  expect(new TextDecoder().decode(value)).toBe(`data: {"id":"${id}","revision":2}\n\n`)
  await stream.cancel()
})

// Anyone can save, so these send what someone would who wants to break the site.
import { expect, spyOn, test } from 'bun:test'
import { randomBytes } from 'node:crypto'
import { Library } from '../server/library'
import { encode, starter } from '../shared/blueprint'
import { checkLayout } from '../shared/checks'
import { preview } from '../shared/describe'
import { applyLayout } from '../shared/layout'
import type { Blueprint } from '../shared/types'
import { start } from './helpers'

const megabyte = 1024 * 1024
const elsewhere = { 'X-Real-IP': '203.0.113.5' }
// Noise can't be compressed, so this string is about 1.3 times as long.
const noise = (bytes: number) =>
  encode({ blueprint: { entities: [], description: randomBytes(bytes).toString('base64') } })
const row = (name: string, y: number, count: number) =>
  Array.from({ length: count / 500 }, (_, i) => ({
    name,
    x: 0,
    y: y + i,
    repeat: { count: 500, dx: 1 },
  }))

test('one design takes up to 3 MB, even when a request leaves out its size', async () => {
  const app = await start()
  const me = app.visitor()
  const log = spyOn(console, 'error')
  const large = await me('/api/designs', 'POST', { string: 'x'.repeat(3 * megabyte + 1) })
  expect(large.status).toBe(413)
  expect((await large.json()).error).toContain('up to 3 MB')
  // A body that arrives in pieces has no size up front.
  const body = new ReadableStream({
    start(pieces) {
      for (let i = 0; i < 4; i++) pieces.enqueue(new Uint8Array(megabyte))
      pieces.close()
    },
  })
  expect((await fetch(app.origin + '/api/designs', { method: 'POST', body })).status).toBe(413)
  expect(log).not.toHaveBeenCalled()
  log.mockRestore()
  // This one is small until it is unpacked.
  const bomb = Bun.deflateSync(Buffer.alloc(200 * megabyte, 'a'), { windowBits: 15 }).toBase64()
  expect((await me('/api/designs', 'POST', { string: '0' + bomb })).status).toBe(400)
  app.stop()
})

test('one address saves about 20 MB a day, and everyone else carries on', async () => {
  const app = await start()
  const me = app.visitor()
  const string = await noise(2 * megabyte)
  const ids: string[] = []
  for (;;) {
    const saved = await me('/api/designs', 'POST', { string })
    if (saved.status === 429) break
    ids.push((await saved.json()).id)
  }
  expect(ids.length * string.length).toBeWithin(20 * megabyte, 24 * megabyte)
  const small = await encode(starter())
  expect((await me('/api/designs/' + ids[0], 'PUT', { string: small })).status).toBe(200)
  expect((await me('/api/designs/' + ids[1], 'DELETE')).status).toBe(200)
  expect((await app.visitor()('/api/designs', 'POST', { string }, elsewhere)).status).toBe(200)
  app.stop()
})

test('a full disk stops new designs and nothing else', async () => {
  const library = new Library(':memory:', megabyte)
  const string = await noise(100_000)
  const { id } = await library.create('me', { string })
  const fill = async () => {
    for (let i = 0; i < 20; i++) await library.create('me', { string })
  }
  expect(await fill().catch((error) => error.status)).toBe(507)
  expect(library.read(id, 'me').string).toBe(string)
  await library.update(id, 'me', { string: await encode(starter()) })
  expect(library.remove(id, 'me')).toBe('Green circuits')
})

test('an address that keeps the server busy has to wait, and nobody else does', async () => {
  const app = await start()
  const me = app.visitor()
  let now = 0
  // Every job seems to take 3 seconds.
  const clock = spyOn(performance, 'now').mockImplementation(() => (now += 3000))
  const visits = [await me('/api/library'), await me('/api/library'), await me('/api/library')]
  clock.mockRestore()
  expect(visits.map(({ status }) => status)).toEqual([200, 200, 429])
  const call = { name: 'search_library', arguments: {} }
  const agent = await me(
    '/mcp',
    'POST',
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: call },
    { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
  )
  expect(await agent.text()).toContain('Too much at once')
  expect((await me('/api/library', 'GET', undefined, elsewhere)).status).toBe(200)
  app.stop()
})

test('a crowd of requests from one address holds up the others by one', async () => {
  const app = await start()
  const me = app.visitor()
  const order: string[] = []
  // Every job lasts until all requests are here.
  const { promise: finished, resolve: finish } = Promise.withResolvers<void>()
  app.library.read = ((id: string) => {
    order.push(id)
    return finished
  }) as never
  const mine = Array.from({ length: 12 }, () => me('/api/designs/green-circuits'))
  await Bun.sleep(50)
  const theirs = me('/api/designs/starter-book', 'GET', undefined, elsewhere)
  await Bun.sleep(50)
  finish()
  await Promise.all([...mine, theirs])
  expect(order).toHaveLength(13)
  expect(order.indexOf('starter-book')).toBe(1)
  app.stop()
})

test('fake books and crowded pages stay light for everyone who opens the library', async () => {
  const library = new Library(':memory:')
  const book = (pages: number) => ({
    blueprint_book: {
      item: 'blueprint-book',
      blueprints: Array.from({ length: pages }, () => ({ blueprint: { label: 'x'.repeat(200) } })),
    },
  })
  const huge = await library.create('me', { root: book(1000) })
  expect(huge).toMatchObject({ pages: 1000, out: '1000 pages' })
  expect(huge.sheets).toBeUndefined()
  for (let i = 0; i < 50; i++) await library.create('me', { root: book(200) })
  const list = library.list('me')
  expect(list.at(0)!.sheets).toHaveLength(200)
  expect(JSON.stringify(list).length).toBeLessThan(2.2 * megabyte)

  const page: Blueprint = { item: 'blueprint', entities: [] }
  for (let i = 0; i < 100_000; i++)
    page.entities!.push({
      entity_number: i + 1,
      name: 'transport-belt',
      position: { x: (i % 400) + 0.5, y: Math.floor(i / 400) + 0.5 },
    })
  expect(preview(page).length).toBeLessThan(300_000)
})

test('tens of thousands of poles and machines are placed and checked in a moment', () => {
  const page: Blueprint = { item: 'blueprint', entities: [] }
  const began = performance.now()
  applyLayout(page, { add: row('small-electric-pole', 0, 25_000) })
  // Each pole joins the ones before it, so they form one network.
  expect(page.wires).toHaveLength(24_999)
  applyLayout(page, { add: row('small-lamp', 100, 24_500) })
  expect(checkLayout(page)).toEqual([
    "Outside every pole's supply area: small-lamp at 0,100; small-lamp at 1,100; small-lamp at 2,100; small-lamp at 3,100; and 24496 more",
  ])
  expect(performance.now() - began).toBeLessThan(2000)
})

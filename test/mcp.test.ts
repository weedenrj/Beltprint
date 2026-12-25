import { afterAll, beforeAll, expect, test } from 'bun:test'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { decode, pages } from '../shared/blueprint'
import { checkLayout } from '../shared/checks'
import { start } from './helpers'

let app: Awaited<ReturnType<typeof start>>
beforeAll(async () => void (app = await start()))
afterAll(() => app.stop())

async function connect(path = '/mcp') {
  const client = new Client({ name: 'test', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(app.origin + path)))
  return {
    client,
    async call(name: string, args: Record<string, unknown> = {}) {
      const result = await client.callTool({ name, arguments: args })
      const [{ text }] = result.content as { text: string }[]
      return { text, failed: !!result.isError, id: /^design: (.+)$/m.exec(text)?.[1] ?? '' }
    },
  }
}
const own = async () => connect('/mcp/' + (await library()).key)
async function library() {
  const browser = app.visitor()
  const { link } = await (await browser('/api/key', 'POST')).json()
  return { browser, key: link.split('#key=')[1] as string }
}

test('tools stay within the limits agents and browsers set', async () => {
  const { client } = await own()
  const { tools } = await client.listTools()
  expect(tools.map((tool) => tool.name)).toEqual([
    'search_library',
    'read_design',
    'get_import_string',
    'find_parts_and_recipes',
    'plan_production',
    'build_line',
    'create_design',
    'edit_design',
    'delete_design',
  ])
  for (const { name, description, inputSchema } of tools) {
    expect(name.length).toBeLessThanOrEqual(30)
    expect(description!.length).toBeLessThanOrEqual(500)
    const descriptions = [
      ...JSON.stringify(inputSchema).matchAll(/"description":"((?:[^"\\]|\\.)*)"/g),
    ]
    for (const [, text] of descriptions) expect(text.length).toBeLessThanOrEqual(150)
  }
  expect(client.getInstructions()).toContain('Import string')
})

test('an agent inside a page on another site may connect', async () => {
  const response = await fetch(app.origin + '/mcp', {
    method: 'OPTIONS',
    headers: { Origin: 'https://example.com', 'Access-Control-Request-Method': 'POST' },
  })
  expect(response.status).toBe(204)
  expect(response.headers.get('access-control-allow-origin')).toBe('*')
  expect(response.headers.get('access-control-allow-headers')).toContain('Mcp-Protocol-Version')
})

test('an agent plans, builds, fixes and hands over a design', async () => {
  const { browser, key } = await library()
  const agent = await connect('/mcp/' + key)
  expect((await agent.call('plan_production', { target: '50 red circuits/min' })).text).toContain(
    'advanced-circuit',
  )

  const line = await agent.call('build_line', { target: '50 red circuits/min' })
  expect(line.text).toContain('Target met')
  expect(line.text).toContain('"in":"electronic-circuit"')

  const made = await agent.call('create_design', {
    name: 'Gears',
    target: '30 gears/min',
    icon: 'iron-gear-wheel',
    parts: [
      { name: 'transport-belt', x: 0, y: 0, facing: 'east', repeat: { count: 8, dx: 1 } },
      { name: 'inserter', x: 2, y: 1, facing: 'south' },
      { name: 'assembling-machine-2', x: 1, y: 2, recipe: 'iron-gear-wheel' },
      { name: 'inserter', x: 2, y: 5, facing: 'south' },
    ],
  })
  expect(made.failed).toBe(false)
  expect(made.text).toContain('No power poles')
  expect(made.text).toContain('Nothing to take from or drop onto: inserter at 2,5')

  const fixed = await agent.call('edit_design', {
    design: made.id,
    add: [
      { name: 'transport-belt', x: 0, y: 6, facing: 'east', repeat: { count: 8, dx: 1 } },
      { name: 'medium-electric-pole', x: 4, y: 3 },
    ],
  })
  expect(fixed.text).not.toContain('problems')
  expect(fixed.text).toContain('Target met: 30/min iron-gear-wheel')

  // The person sees it in their library, and the string holds what the agent placed.
  const { yours } = await (await browser('/api/library')).json()
  expect(yours.map((entry: { name: string }) => entry.name)).toContain('Gears')
  const root = await decode(await (await browser(`/d/${made.id}.txt`)).text())
  const [bp] = pages(root)
  expect(checkLayout(bp)).toEqual([])
  expect(bp.entities).toHaveLength(20)
  expect(bp.entities!.find((e) => e.name === 'inserter')?.direction).toBe(0)
  expect((await agent.call('get_import_string', { design: made.id })).text).toContain('string: 0e')
  const mall = await agent.call('create_design', {
    name: 'Tiny mall',
    parts: [
      { name: 'assembling-machine-1', x: 0, y: 0, recipe: 'transport-belt' },
      { name: 'assembling-machine-1', x: 0, y: 4, recipe: 'inserter' },
    ],
  })
  expect(mall.text).toContain('Makes 2/s Transport belt')
  expect(mall.text).toContain('Also makes 1/s Inserter')
  expect(await agent.call('get_import_string', { design: 'starter-book', page: 9 })).toMatchObject({
    failed: true,
    text: 'This design has 2 pages.',
  })
})

test('nothing is saved when parts overlap or names are wrong', async () => {
  const agent = await own()
  const { id } = await agent.call('build_line', { target: '50 red circuits/min' })
  const before = await agent.call('read_design', { design: id })
  const clash = await agent.call('edit_design', {
    design: id,
    add: [
      { name: 'steel-chest', x: 30, y: 30 },
      { name: 'steel-chest', x: 0, y: 0 },
      { name: 'assembler', x: 40, y: 40 },
      { name: 'inserter', x: 50, y: 50 },
      { name: 'chemical-plant', x: 60, y: 60, recipe: 'iron-gear-wheel' },
    ],
  })
  expect(clash.failed).toBe(true)
  expect(clash.text).toContain('steel-chest at 0,0 overlaps fast-transport-belt at 0,0.')
  expect(clash.text).toContain('Unknown part "assembler".')
  expect(clash.text).toContain('needs `facing`')
  expect(clash.text).toContain("chemical-plant can't make iron-gear-wheel.")
  expect((await agent.call('read_design', { design: id })).text).toBe(before.text)
})

test('what an agent reads can be written back unchanged', async () => {
  const agent = await own()
  const read = await agent.call('read_design', { design: 'green-circuits' })
  const parts = read.text
    .split('\nparts:\n')[1]
    .split('\n')
    .map((line) => JSON.parse(line))
  const copy = await agent.call('create_design', { name: 'Copy', parts })
  const again = await agent.call('read_design', { design: copy.id })
  expect(again.text.split('\nparts:\n')[1]).toBe(read.text.split('\nparts:\n')[1])
})

test('books grow a page at a time, and a blueprint can become a book', async () => {
  const agent = await own()
  const { id } = await agent.call('build_line', { target: '30 gears/min' })
  const second = await agent.call('build_line', { target: '20 pipes/min', design: id, page: 2 })
  expect(second.text).toContain('pages: 2')
  const read = await agent.call('read_design', { design: id, page: 2 })
  expect(read.text).toContain('Target met: 20/min pipe')
  const single = await agent.call('edit_design', { design: id, page: 1, delete_page: true })
  expect(single.text).toContain('pages: 1')
})

test("editing someone else's design keeps a copy", async () => {
  const agent = await own()
  const edited = await agent.call('edit_design', {
    design: `${app.origin}/d/green-circuits`,
    name: 'Mine now',
  })
  expect(edited.text).toContain('Saved as a copy')
  expect(edited.id).not.toBe('green-circuits')
  const found = await agent.call('search_library', { query: 'mine now', only: 'yours' })
  expect(found.text).toContain(edited.id)
})

test('someone without a library gets a key with the first save', async () => {
  const agent = await connect()
  expect((await agent.call('search_library', { query: 'green circuits' })).text).toContain(
    'green-circuits',
  )
  const first = await agent.call('build_line', { target: '30 gears/min' })
  const key = /^library_key: (\w{32})$/m.exec(first.text)?.[1]
  expect(key).toBeDefined()
  expect(first.text).toMatch(new RegExp(`^tell_the_person: .+/#key=${key}$`, 'm'))
  const stranger = await agent.call('delete_design', { design: first.id })
  expect(stranger.failed).toBe(true)
  expect((await agent.call('delete_design', { design: first.id, key })).text).toContain('deleted:')
  expect(
    (await agent.call('delete_design', { design: first.id, restore: true, key })).text,
  ).toContain('restored:')
})

test('the same tools answer the page, for agents inside the browser', async () => {
  const { browser } = await library()
  const list = await (await browser('/api/tools')).json()
  expect(list).toHaveLength(9)
  const made = await (
    await browser('/api/tools/build_line', 'POST', { target: '30 gears/min' })
  ).json()
  expect(made.design).toMatch(/^\w{12}$/)
  const wrong = await browser('/api/tools/build_line', 'POST', { target: 'lots of gears' })
  expect(wrong.status).toBe(400)
  expect((await wrong.json()).error).toContain('Could not read the target')
})

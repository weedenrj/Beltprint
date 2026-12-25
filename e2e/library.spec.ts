import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import type { Page } from '@playwright/test'
import { access, expect, grid, listing, openGrid, stored, test } from './fixtures'

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true })
const rows = (page: Page) => page.locator('.rows tbody tr')

async function connect(address: string) {
  const client = new Client({ name: 'test', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(address)))
  return async (name: string, args: Record<string, unknown> = {}) => {
    const { content } = await client.callTool({ name, arguments: args })
    return (content as { text: string }[])[0].text
  }
}

test('designs can be saved, renamed, listed, deleted and brought back', async ({ page }) => {
  await page.goto('/')
  await button(page, 'More for Green circuits').click()
  await button(page, 'Save to your library').click()
  await expect(page.getByRole('link', { name: 'Green circuits copy' })).toBeVisible()

  await button(page, 'More for Green circuits copy').click()
  await button(page, 'Rename and icon').click()
  await page.getByLabel('Name', { exact: true }).fill('Chips')
  await button(page, 'Save').click()
  await expect(page.getByRole('link', { name: 'Chips' })).toBeVisible()

  await button(page, 'More for Chips').click()
  await button(page, 'List publicly').click()
  await expect(page.getByText('Everyone can find “Chips” under Shared now.')).toBeVisible()
  await button(page, 'More for Chips').click()
  await button(page, 'Stop sharing publicly').click()
  await expect(page.getByText('“Chips” is no longer listed.')).toBeVisible()

  await button(page, 'More for Chips').click()
  await button(page, 'Delete').click()
  await expect(button(page, 'Undo deleting Chips')).toBeFocused()
  expect((await listing(page)).yours).toHaveLength(0)
  await expect(button(page, /^Yours/)).toHaveText('Yours0')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('link', { name: 'Chips' })).toBeFocused()
  expect((await listing(page)).yours).toHaveLength(1)
})

test('search looks at names, products and machines', async ({ page }) => {
  await page.goto('/')
  const circuits = page.getByRole('link', { name: 'Green circuits', exact: true })
  await expect(circuits).toBeVisible()
  const search = page.getByLabel('Search designs')
  await search.fill('starter')
  await expect(circuits).toBeHidden()
  await expect(page.getByRole('link', { name: 'Starter book' })).toBeVisible()
  await search.fill('electronic assembling')
  await expect(circuits).toBeVisible()
  await search.fill('nothing like this')
  await expect(page.getByText('Nothing matches “nothing like this”.')).toBeVisible()
})

test('strings and files import, and mistakes explain themselves', async ({ page }) => {
  const string = await (await page.request.get('/d/green-circuits.txt')).text()
  await page.goto('/')
  await button(page, 'Import').click()
  const field = page.getByLabel('Blueprint or book string')
  await expect(field).toBeFocused()
  await field.fill('not a blueprint')
  await page.getByRole('dialog').getByRole('button', { name: 'Import' }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).not.toBeEmpty()
  await field.fill(string)
  await page.getByRole('dialog').getByRole('button', { name: 'Import' }).click()
  await expect(grid(page)).toBeVisible()
  expect((await stored(page)).root.blueprint!.label).toBe('Green circuits')

  await page.goto('/')
  await button(page, 'Import').click()
  await page.locator('input[type=file]').setInputFiles(
    ['one.txt', 'two.txt'].map((name) => ({
      name,
      mimeType: 'text/plain',
      buffer: Buffer.from(string),
    })),
  )
  await button(page, 'Import 2 files').click()
  await expect(page.getByText('2 designs added to your library.')).toBeVisible()
  expect((await listing(page)).yours).toHaveLength(3)
})

test('a pasted string starts an import', async ({ page }) => {
  await page.goto('/')
  await expect(rows(page).first()).toBeVisible()
  await page.evaluate(() => navigator.clipboard.writeText('0e-pasted'))
  await page.keyboard.press('ControlOrMeta+v')
  await expect(page.getByLabel('Blueprint or book string')).toHaveValue('0e-pasted')
})

test('an open design follows what an agent builds', async ({ page }) => {
  await openGrid(page, '/new?goal=30+gears/min')
  await page.locator('.blank').getByRole('button', { name: 'Build line' }).click()
  const { id, bp } = await stored(page)
  const agent = await connect((await access(page)).mcp)
  expect(
    await agent('edit_design', { design: id, add: [{ name: 'steel-chest', x: 40, y: 0 }] }),
  ).toContain(id)
  await expect(page.getByText('Updated with a change made elsewhere.')).toBeVisible()
  await grid(page).press('b')
  await expect(page.getByRole('region', { name: 'Build list' })).toContainText('Steel chest')
  // Undo takes the agent's change back.
  await grid(page).press('ControlOrMeta+z')
  await expect.poll(async () => (await stored(page)).bp.entities!.length).toBe(bp.entities!.length)

  // New designs appear in the library while it is open.
  await page.goto('/')
  await expect(rows(page)).toHaveCount(1)
  await agent('create_design', { name: 'From the agent' })
  await expect(page.getByRole('link', { name: 'From the agent' })).toBeVisible()
})

test('two people editing at once lose nothing', async ({ page, context, browser }) => {
  await openGrid(page, '/new')
  await page.keyboard.press('2')
  await page.keyboard.press('Enter')
  const { id } = await stored(page)
  const { link } = await access(page)

  const other = await (await browser.newContext()).newPage()
  await other.goto(link)
  await expect(other).toHaveURL('/')
  await expect(other.getByText('The link opens a library with 1 design.')).toBeFocused()
  await other.getByRole('button', { name: 'Open library' }).click()
  await expect(other.getByRole('link', { name: 'Untitled blueprint' })).toBeVisible()

  // An edit made without a connection meets one that was saved in the meantime.
  await context.setOffline(true)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(page.getByText(/^Not saved\. No connection/)).toBeVisible()
  await other.request.put('/api/designs/' + id, {
    data: { preferences: { goals: { 0: '1 gear/s' } } },
  })
  await context.setOffline(false)
  await button(page, 'Try again').click()
  await expect(page.getByText('This design was changed somewhere else')).toBeVisible()
  await button(page, 'Keep mine').click()
  expect((await stored(page)).bp.entities).toHaveLength(2)
  await other.context().close()
})

test('tools inside the page act on what the person has open', async ({ page }) => {
  await page.addInitScript(() => {
    const tools: Record<string, any> = ((window as any).tools = {})
    Object.assign(document, {
      modelContext: { registerTool: (tool: any) => void (tools[tool.name] = tool) },
    })
  })
  const call = (name: string, input = {}) =>
    page.evaluate(([name, input]) => (window as any).tools[name].execute(input), [
      name,
      input,
    ] as const)
  await page.goto('/')
  await expect.poll(() => page.evaluate(() => Object.keys((window as any).tools).length)).toBe(11)
  expect(await call('get_open_design')).toContain('looking at the library')
  expect(await call('build_line', { target: '30 gears/min' })).toContain('Target met')
  await expect(grid(page)).toBeVisible()
  await expect(page).toHaveURL(/\/d\/\w{12}/)
  await grid(page).press('n')
  expect(await call('get_open_design')).toMatch(/selected parts, by center: [\w-]+/)
  await call('open_design', { design: 'starter-book', page: 2 })
  await expect(page.getByRole('complementary', { name: 'Production' })).toContainText('52.5')
})

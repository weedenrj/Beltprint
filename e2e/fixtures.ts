import { test as base, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import type { Listing } from '../shared/api'
import { decode, pages } from '../shared/blueprint'

const icon = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

// Every test starts as a new visitor. The wiki that hosts the icons is never contacted.
export const test = base.extend<{ quiet: void }>({
  quiet: [
    async ({ page, context }, use) => {
      await context.route('https://wiki.factorio.com/**', (route) =>
        route.fulfill({ contentType: 'image/png', body: icon }),
      )
      // Answers take a moment, as they do on a real connection.
      await context.route(/\/(api|d)\//, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 100))
        await route.continue().catch(() => {})
      })
      const problems: string[] = []
      page.on('pageerror', (error) => problems.push(error.message))
      page.on('console', (message) => {
        // Refused requests and lost connections are part of some tests.
        if (message.type() === 'error' && !/^Failed to load resource/.test(message.text()))
          problems.push(message.text())
      })
      await use()
      expect(problems).toEqual([])
    },
    { auto: true },
  ],
})
export { expect }

export const grid = (page: Page) => page.locator('#grid')
export async function openGrid(page: Page, path: string) {
  await page.goto(path)
  await expect(grid(page)).toBeFocused()
}

// What the server has stored for the open design, once every edit is saved
export async function stored(page: Page, number = 0) {
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  const id = new URL(page.url()).pathname.split('/')[2]
  const { string } = await (await page.request.get('/api/designs/' + id)).json()
  const root = await decode(string)
  const bp = pages(root)[number]
  const at = (bp.entities ?? []).map(
    ({ name, position: { x, y }, direction = 0 }) => `${name} ${x},${y} ${direction}`,
  )
  return { id, root, bp, at }
}
export const listing = async (page: Page) =>
  (await (await page.request.get('/api/library')).json()) as Listing

// The library link of this visitor, and the address for an agent
export async function access(page: Page) {
  return page.evaluate(async () =>
    (await fetch('/api/key', { method: 'POST' })).json(),
  ) as Promise<{
    mcp: string
    link: string
  }>
}

import { AxeBuilder } from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect, grid, openGrid, test } from './fixtures'

async function check(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    // An open menu may cover part of the page strip under it.
    .exclude('header:has(.file + :popover-open) .pages')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze()
  expect(
    violations.flatMap(({ id, nodes }) =>
      nodes.map((node) => `${id}: ${node.html} ${node.failureSummary}`),
    ),
  ).toEqual([])
}
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true })
const press = (key: string) => (page: Page) => grid(page).press(key)
const click =
  (...names: (string | RegExp)[]) =>
  async (page: Page) => {
    for (const name of names) await button(page, name).click()
  }

const scenes: Record<
  string,
  [path: string, setup?: (page: Page) => Promise<unknown>, ready?: string]
> = {
  library: ['/', undefined, 'Starter book'],
  'open book': ['/', click('Pages of Starter book'), 'Red circuits'],
  'row menu': ['/', click('More for Green circuits'), 'Save to your library'],
  items: ['/', click(/^Make Advanced circuit/), 'Items'],
  import: ['/', click('Import'), 'Choose files'],
  connect: ['/?connect', undefined, 'Claude Code'],
  artwork: ['/', click('Artwork'), 'MIT license'],
  'library link': [
    '/#key=' + 'A'.repeat(32),
    undefined,
    'The link opens a library with 0 designs.',
  ],
  'missing page': ['/nowhere', undefined, 'Nothing at this address'],
  'missing design': ['/d/missing', undefined, 'Nothing to open here'],
  'empty grid': ['/new', undefined, 'Empty grid'],
  plan: ['/new?goal=50+red+chips/min', undefined, 'Build line'],
  rates: ['/d/starter-book?page=2', undefined, 'Target met'],
  'target form': ['/d/starter-book?page=2', click('Edit target'), 'Remove'],
  'blueprint menu': ['/d/starter-book', click('Starter book'), 'Rename book'],
  'copy menu': ['/d/starter-book', click('Copy and share options'), 'This page only'],
  'page list': ['/d/starter-book', click(/^All pages/), 'Add page'],
  parts: ['/d/starter-book', press('/'), 'Logistics'],
  placing: ['/new', press('1'), 'Done'],
  shortcuts: ['/d/starter-book', press('?'), 'While the grid has focus'],
  'selected machine': ['/d/starter-book?page=2', selectMachine, 'Duplicate'],
  recipe: [
    '/d/starter-book?page=2',
    async (page) => {
      await selectMachine(page)
      await grid(page).press('Enter')
    },
    'No recipe',
  ],
  'build list': ['/d/starter-book', press('b'), 'Base craft/s'],
  rename: ['/d/starter-book', click('Starter book', 'Rename book'), 'Save'],
  export: ['/d/starter-book', click('Copy and share options', /^Export/), 'Download .txt'],
}
// Walk to the first machine in reading order.
async function selectMachine(page: Page) {
  const title = page.getByRole('region', { name: 'Selection' }).getByRole('heading')
  await grid(page).press('n')
  for (let i = 0; i < 90 && !(await title.textContent())?.includes('Assembling'); i++)
    await grid(page).press('n')
  await expect(title).toContainText('Assembling')
}

for (const [name, [path, setup, ready]] of Object.entries(scenes)) {
  test(`${name} passes the accessibility rules`, async ({ page }) => {
    await page.goto(path)
    if (path !== '/nowhere' && path !== '/d/missing')
      await expect(page.locator('#grid, .rows table').first()).toBeVisible()
    await setup?.(page)
    if (ready) await expect(page.locator('body')).toContainText(ready)
    await check(page)
  })
}

test('initials stand in when the wiki has no icons to give', async ({ page }) => {
  await page.route('https://wiki.factorio.com/**', (route) => route.abort())
  for (const path of ['/', '/d/starter-book?page=2']) {
    await page.goto(path)
    const initials = page.locator('.initials')
    await expect(initials.first()).toBeVisible()
    const stretched = await initials.evaluateAll((all) =>
      all.filter((e) => Math.abs(e.clientWidth - e.clientHeight) > 1).map((e) => e.outerHTML),
    )
    expect(stretched).toEqual([])
    await check(page)
  }
})

test('a page that fails says so', async ({ context }) => {
  // Opened by hand, because the errors are expected here.
  const page = await context.newPage()
  await page.route('**/api/library*', (route) =>
    route.fulfill({ json: { yours: [], shared: [{ id: 'odd', name: 'Odd' }] } }),
  )
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Something broke on this page' })).toBeFocused()
  await check(page)
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true })
  const steps: Record<string, (page: Page) => Promise<unknown>> = {
    library: (page) => page.goto('/'),
    editor: (page) => page.goto('/d/starter-book?page=2'),
    'production sheet': async (page) => {
      await page.goto('/d/starter-book?page=2')
      await page.getByRole('button', { name: /Production panel/ }).tap()
    },
    parts: async (page) => {
      await page.goto('/d/starter-book')
      await button(page, 'Parts').tap()
    },
  }
  for (const [name, open] of Object.entries(steps))
    test(`${name} passes the accessibility rules`, async ({ page }) => {
      await open(page)
      await expect(page.locator('.dock, .rows table').first()).toBeVisible()
      await check(page)
    })
})

test('nothing scrolls sideways at 320 pixels', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  for (const path of ['/', '/?connect', '/d/starter-book']) {
    await page.goto(path)
    await expect(page.locator('.dock, .rows table').first()).toBeAttached()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  }
  // Every control stays inside the window.
  const outside = await page.locator('button:visible').evaluateAll((buttons) =>
    buttons
      .filter((b) => !b.closest('.tabs'))
      .map((b) => [b.getBoundingClientRect(), b.textContent || b.ariaLabel] as const)
      .filter(([r]) => r.left < 0 || r.right > innerWidth || r.bottom > innerHeight)
      .map(([, name]) => name),
  )
  expect(outside).toEqual([])
})

test('windows take the focus and give it back', async ({ page }) => {
  await openGrid(page, '/d/starter-book')
  const menu = button(page, 'Starter book')
  await menu.press('Enter')
  await page.keyboard.press('Tab')
  await expect(button(page, 'New blueprint')).toBeFocused()
  await button(page, 'Rename book').press('Enter')
  await expect(page.getByLabel('Name', { exact: true })).toBeFocused()
  await button(page, 'Change icon').press('Enter')
  await expect(page.getByLabel('Search icons')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(button(page, 'Change icon')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()

  await grid(page).press('?')
  await expect(page.getByRole('dialog', { name: 'Shortcuts' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(grid(page)).toBeFocused()
})

test('messages stay readable while a window is open', async ({ page }) => {
  await page.goto('/?connect')
  const dialog = page.getByRole('dialog', { name: 'Connect an agent' })
  await dialog.getByRole('button', { name: 'Copy address' }).click()
  await expect(dialog.getByRole('status').filter({ hasText: 'Address copied.' })).toBeVisible()
})

test('the first Tab stop skips to the grid', async ({ page }) => {
  await openGrid(page, '/d/starter-book')
  const skip = page.getByRole('link', { name: 'Skip to the grid' })
  await skip.focus()
  await expect(skip).toBeInViewport()
  await skip.press('Enter')
  await expect(grid(page)).toBeFocused()
})

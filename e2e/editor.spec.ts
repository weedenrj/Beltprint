import type { Page } from '@playwright/test'
import { decode } from '../shared/blueprint'
import { expect, grid, openGrid, stored, test } from './fixtures'

const said = (page: Page) => page.locator('[aria-live=polite]')
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: true })
// Parts relative to the first one, so the tests don't depend on where the view starts
async function layout(page: Page) {
  const { bp } = await stored(page)
  const [first] = bp.entities ?? []
  return (bp.entities ?? []).map(({ name, position: { x, y }, direction = 0 }) =>
    [name, x - first.position.x, y - first.position.y, direction].join(' '),
  )
}

test('a factory can be built with the keyboard alone', async ({ page }) => {
  await openGrid(page, '/new')
  const { keyboard } = page
  await keyboard.press('2')
  await expect(said(page)).toHaveText(/Placing Fast transport belt/)
  for (const key of ['Right', 'Right', 'Down']) await keyboard.press('Shift+Arrow' + key)
  expect(await layout(page)).toEqual([
    'fast-transport-belt 0 0 4',
    'fast-transport-belt 1 0 4',
    'fast-transport-belt 2 0 8',
    'fast-transport-belt 2 1 8',
  ])

  // A machine goes where the cursor is, and says so.
  await keyboard.press('1')
  await keyboard.press('ArrowRight')
  await keyboard.press('ArrowRight')
  await keyboard.press('Enter')
  await expect(said(page)).toHaveText(/Placed Assembling machine 2/)
  await keyboard.press('Enter')
  await expect(said(page)).toHaveText(/No room here/)
  await keyboard.press('Escape')

  // Enter selects it, and Enter again opens its recipes.
  await keyboard.press('Enter')
  await expect(said(page)).toHaveText(/Assembling machine 2, selected/)
  await keyboard.press('Enter')
  await expect(page.getByLabel('Search recipe')).toBeFocused()
  await keyboard.type('gear')
  await keyboard.press('Enter')
  await expect(grid(page)).toBeFocused()
  const { bp } = await stored(page)
  expect(bp.entities!.at(-1)!.recipe).toBe('iron-gear-wheel')

  await keyboard.press('Alt+ArrowDown')
  await expect(said(page)).toHaveText(/Moved to/)
  expect((await layout(page)).at(-1)).toBe('assembling-machine-2 5 3 0')
  await keyboard.press('Delete')
  await expect(said(page)).toHaveText(/Deleted 1 part/)
  await keyboard.press('ControlOrMeta+z')
  await expect(said(page)).toHaveText(/Undone/)
  expect(await layout(page)).toHaveLength(5)
  await keyboard.press('ControlOrMeta+Shift+z')
  expect(await layout(page)).toHaveLength(4)

  // Shift and the arrows select an area. N walks from part to part.
  await keyboard.press('n')
  await expect(said(page)).toHaveText(/Fast transport belt, facing east, selected/)
  await keyboard.press('Shift+ArrowRight')
  await expect(said(page)).toHaveText(/^2 selected/)
  await keyboard.press('r')
  await expect(said(page)).toHaveText(/Rotated|no room/i)
})

test('the mouse draws, selects, moves and erases', async ({ page }) => {
  await openGrid(page, '/new')
  const { mouse } = page
  const tile = 35
  const x = 700,
    y = 330
  const drag = async (...points: [number, number][]) => {
    await mouse.move(...points[0])
    await mouse.down()
    for (const point of points.slice(1)) await mouse.move(...point, { steps: 4 })
    await mouse.up()
  }
  await button(page, 'Fast transport belt, key 2').click()
  await drag([x, y], [x + 4 * tile, y], [x + 4 * tile, y + 2 * tile])
  const belts = await layout(page)
  expect(belts).toHaveLength(7)
  expect(belts[3]).toBe('fast-transport-belt 3 0 4')
  expect(belts[4]).toBe('fast-transport-belt 4 0 8')
  await button(page, /^Done/).click()

  await mouse.click(x, y)
  await expect(page.getByRole('region', { name: 'Selection' })).toContainText('Fast transport belt')
  await drag([x, y], [x, y + 3 * tile])
  expect((await layout(page))[1]).toBe('fast-transport-belt 1 -3 4')
  await button(page, 'Undo').click()

  await drag([x - tile, y - tile], [x + 2.4 * tile, y + tile])
  await expect(page.getByRole('region', { name: 'Selection' })).toContainText('3 selected')
  // Buttons move the selection too, for anyone who can't drag.
  await button(page, 'Move up').click()
  expect((await layout(page))[3]).toBe('fast-transport-belt 3 1 4')

  await button(page, 'Erase').click()
  await drag([x + 4 * tile, y + 2 * tile], [x + 4 * tile, y + tile])
  expect(await layout(page)).toHaveLength(5)
  await mouse.move(20, 400)
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('ControlOrMeta+d')
  expect(await layout(page)).toHaveLength(10)
})

test('a double click sets a recipe and the panel follows', async ({ page }) => {
  await openGrid(page, '/new')
  await button(page, 'Assembling machine 2, key 1').click()
  await page.mouse.click(700, 330)
  await page.keyboard.press('Escape')
  await page.mouse.dblclick(720, 350)
  await page
    .getByRole('dialog', { name: 'Recipe' })
    .getByRole('button', { name: /^Copper cable/ })
    .click()
  await expect(page.getByRole('region', { name: 'Selection' })).toContainText('Copper cable')
  await page.locator('.summary.top').click()
  await expect(page.getByRole('complementary', { name: 'Production' })).toContainText(
    'Copper cable',
  )
})

test('a target becomes a working line', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Make Advanced circuit/ }).click()
  await page.getByLabel('Search items').fill('green circuit')
  await page.keyboard.press('Enter')
  await page.getByLabel('How many per second').fill('2')
  await button(page, 'Plan line').click()
  await expect(page.locator('.blank')).toContainText('2 green chips/s')
  await page.locator('.blank').getByRole('button', { name: 'Build line' }).click()
  await expect(page.getByText('Target met').first()).toBeVisible()
  const { root } = await stored(page)
  expect(root.blueprint!.label).toBe('Green chips')
  await page.reload()
  await expect(page.getByText('Target met').first()).toBeVisible()
})

test('books keep every page through edits and undo', async ({ page }) => {
  await openGrid(page, '/d/starter-book')
  await button(page, /^All pages/).click()
  await button(page, 'Duplicate page').click()
  await expect(page.getByText('Saved as your own copy.')).toBeVisible()
  await expect(page.locator('.tabs button')).toHaveCount(3)
  await button(page, 'Delete page').click()
  await expect(page.locator('.tabs button')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await page.locator('.notice').getByRole('button', { name: 'Undo' }).click()
  await expect(page.locator('.tabs button')).toHaveCount(3)
  await grid(page).press('PageDown')
  await expect(page).toHaveURL(/page=\d/)
  const { root } = await stored(page)
  expect(root.blueprint_book!.blueprints).toHaveLength(3)
})

test('Copy puts the design on the clipboard as an import string', async ({ page }) => {
  await openGrid(page, '/d/green-circuits')
  await button(page, 'Copy').click()
  await expect(page.getByText(/Blueprint copied/)).toBeVisible()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toMatch(/^0e/)
  const string = await (await page.request.get('/d/green-circuits.txt')).text()
  expect(await decode(copied)).toEqual(await decode(string))
})

test.describe('with a finger', () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true })
  test('a tap selects, one finger pans and two zoom', async ({ page }) => {
    await openGrid(page, '/d/starter-book?page=2')
    const box = (await grid(page).boundingBox())!
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2
    const clip = { ...box, height: box.height - 150 }
    const picture = async () => (await page.screenshot({ clip })).toString('base64')
    const touch = await page.context().newCDPSession(page)
    const send = (type: string, ...points: [number, number][]) =>
      touch.send('Input.dispatchTouchEvent', {
        type: type as 'touchStart',
        touchPoints: points.map(([x, y], id) => ({ x, y, id })),
      })
    const before = await picture()
    await send('touchStart', [x, y])
    for (let i = 1; i <= 5; i++) await send('touchMove', [x + i * 12, y])
    await send('touchEnd')
    await expect.poll(picture).not.toBe(before)
    await expect(page.getByRole('region', { name: 'Selection' })).toHaveCount(0)

    const moved = await picture()
    await send('touchStart', [x - 20, y], [x + 20, y])
    for (let i = 1; i <= 5; i++) await send('touchMove', [x - 20 - i * 10, y], [x + 20 + i * 10, y])
    await send('touchEnd')
    await expect.poll(picture).not.toBe(moved)

    await button(page, 'Fit to screen').tap()
    await expect.poll(picture).toBe(before)
    await page.touchscreen.tap(x, y - 30)
    await expect(page.getByRole('region', { name: 'Selection' })).toBeVisible()
  })
})

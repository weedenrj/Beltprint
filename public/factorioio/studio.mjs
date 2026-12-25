import {
  empty,
  decode,
  encode,
  pages,
  factoryViews,
  catalog,
  recipesFor,
  placementItem,
  directionOf,
  facing,
  label,
  size,
  rect,
  bounds,
  belt,
  isArm,
  hasRecipe,
  ports,
  spatialIndex,
} from './core.mjs'
import { parseGoal, goalText, goalItems, buildLine, linePorts, minRate } from './goals.mjs'
import { partDetails, showRates } from './calculator.mjs'
import { craftBatch, formatRate, isMine } from './rates.mjs'
import { renderer } from './render.mjs'
import { itemIcon as img, esc } from './art.mjs'
import { fluidNetwork } from './fluids.mjs'
import { sources } from './processes.mjs'
import { filterItems } from './inventory.mjs'
import { parts, recipes, fluids, terrain } from './base.mjs'
import { glyph } from './icons.mjs'
import * as store from './storage.mjs'
import { showLibrary } from './library.mjs'

const startTitle = document.title
const $ = (s) => document.querySelector(s),
  all = (s) => [...document.querySelectorAll(s)]
const btn = (icon, id, title) =>
  '<button id="' +
  id +
  '" aria-label="' +
  title +
  '" title="' +
  title +
  '">' +
  glyph(icon) +
  '</button>'
for (const el of all('[data-icon]')) el.innerHTML = glyph(el.dataset.icon)
// Show the shortcuts this computer uses.
const mac = /Mac|iP(hone|ad|od)/.test(navigator.platform)
const keys = (text) => (mac ? text.replace(/Ctrl[ +]/g, '⌘').replace('Alt', '⌥') : text)
for (const el of all('kbd')) el.textContent = keys(el.textContent)
for (const el of all('button[title]')) {
  el.title = keys(el.title)
  if (!el.textContent.trim() || el.dataset.rates !== undefined)
    el.setAttribute('aria-label', el.title.replace(/ \([^)]*\)$/, ''))
}
const canvas = $('#canvas'),
  dialog = $('#dialog'),
  libraryWindow = $('#libraryWindow'),
  inspector = $('#inspector')
let root,
  bp,
  page = 0,
  docId,
  tool = 'select',
  brush = null,
  hover = null,
  gesture,
  space = false,
  filter = null
let preview = [],
  invalid = false,
  marquee = null,
  mouse = null,
  annotations = null,
  plumbing,
  showList = false,
  spotlight = null,
  summary = null
const selection = new Set()
// Each page keeps its own undo steps while the document is open.
let back = [],
  forward = [],
  histories = new Map()
let grid,
  preferences = {},
  loadingPlan = false
const getScene = () => ({
  bp,
  selected: selection,
  preview,
  invalid,
  hover,
  filter,
  drag: gesture?.done ? gesture.move : null,
  erase: tool === 'erase',
  marquee,
  annotations,
  plumbing,
  patch: bp && isMine(bp) && preferences.patch !== false,
  spotlight,
})
const { view, paint, invalidate } = renderer(canvas, getScene)
let timer, saver
function toast(text) {
  clearTimeout(timer)
  $('#notice').textContent = text
  $('#notice').hidden = false
  timer = setTimeout(() => ($('#notice').hidden = true), 3200)
}
const nameOf = () => root.blueprint_book?.label || bp.label || 'Untitled blueprint'
let unsaved = false
function markSaved() {
  unsaved = false
  $('#saved').dataset.state = 'saved'
  $('#saved').textContent = 'Saved'
}
function save() {
  clearTimeout(saver)
  if (!root) return false
  try {
    store.write(docId, { root, page, preferences })
    markSaved()
    return true
  } catch {
    unsaved = true
    $('#saved').dataset.state = 'error'
    $('#saved').textContent = 'Unsaved'
    toast('Local storage unavailable or full. Export a copy.')
    return false
  }
}
function dirty() {
  if (history.state?.blank) history.replaceState({ editor: true, draft: docId }, '')
  unsaved = true
  $('#saved').dataset.state = 'busy'
  $('#saved').textContent = 'Saving…'
  clearTimeout(saver)
  saver = setTimeout(save, 350)
}
function flush() {
  if (unsaved) save()
}
window.addEventListener('pagehide', flush)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) flush()
})
window.addEventListener('beforeunload', (e) => {
  if (unsaved && !save()) {
    e.preventDefault()
    e.returnValue = true
  }
})
// Every page of a book gets a tab. Saved factories use short names for their floors.
function setupBook(list) {
  const book = !!root.blueprint_book
  const views = factoryViews(list)
  const many = list.length > 3
  $('#pageStrip').hidden = !book
  $('header').classList.toggle('book', book)
  $('#pageStrip').classList.toggle('many', many)
  $('#book').hidden = $('#prevPage').hidden = $('#nextPage').hidden = !many
  $('#copyAll').hidden = $('#copyPage').hidden = !book
  $('#editPage').hidden = !book
  $('#renameLabel').textContent = book ? 'Rename book' : 'Rename'
  const copy = $('#quickCopy')
  const count = list.length + (list.length === 1 ? ' page' : ' pages')
  copy.title = book ? 'Copy the whole book, ' + count : 'Copy blueprint'
  copy.setAttribute('aria-label', copy.title)
  $('#copyLabel').innerHTML = book ? 'Copy book<small>' + count + '</small>' : 'Copy'
  $('#copyAllNote').textContent = count + ' in one string'
  const tabs = $('#pageTabs')
  tabs.replaceChildren()
  if (!book) return
  list.forEach((p, i) => {
    const button = document.createElement('button')
    const name = views?.[i] || p.label || 'Page ' + (i + 1)
    button.title = p.label || name
    const icons = views && i === 2 ? ['factory-2'] : pageIcons(p).slice(0, 2)
    button.innerHTML = icons.map((id) => img(id, 20)).join('')
    const text = document.createElement('span')
    text.className = 'truncate'
    text.textContent = name
    button.append(text)
    button.onclick = () => {
      if (i !== page) switchPage(i)
    }
    button.ondblclick = () => naming(true)
    tabs.append(button)
  })
}
const pageIcons = (p) =>
  (Array.isArray(p.icons) ? p.icons : []).map((icon) => icon?.signal?.name).filter(Boolean)
function stepPage(by) {
  const next = page + by
  if (root.blueprint_book && next >= 0 && next < pages(root).length) switchPage(next)
}
$('#prevPage').onclick = () => stepPage(-1)
$('#nextPage').onclick = () => stepPage(1)
function showPages(on) {
  $('#pages').hidden = !on
  $('#book').setAttribute('aria-expanded', String(on))
}
function updateCopy() {
  const empty = !(bp?.entities?.length || bp?.tiles?.length)
  const nothing = loadingPlan || (empty && !root?.blueprint_book)
  $('#copyPage').disabled = loadingPlan || empty
  $('#quickCopy').disabled = $('#copyMore').disabled = $('#copyAll').disabled = nothing
}
function update() {
  grid = spatialIndex(bp.entities)
  invalidate()
  $('#title').textContent = nameOf()
  $('#undo').disabled = !back.length
  $('#redo').disabled = !forward.length
  $('.history').hidden = !back.length && !forward.length
  const list = pages(root)
  for (const [i, tab] of [...$('#pageTabs').children].entries()) {
    if (i === page) tab.setAttribute('aria-current', 'page')
    else tab.removeAttribute('aria-current')
  }
  $('#page').textContent = page + 1 + ' / ' + list.length
  $('#pageName').textContent = bp.label || 'Page ' + (page + 1)
  $('#prevPage').disabled = !page
  $('#nextPage').disabled = page === list.length - 1
  $('#copyPageNote').textContent = bp.label || 'Page ' + (page + 1)
  $('#export').disabled = !(bp.entities?.length || bp.tiles?.length || root.blueprint_book)
  updateCopy()
  document.title = nameOf() + ' · Beltprint'
  plumbing = fluidNetwork(bp.entities)
  annotations = [...ports(bp), ...linePorts(bp), ...plumbing.labels]
  const warning = $('#fluidWarning')
  warning.hidden = !plumbing.mixed.size
  warning.textContent = warning.hidden
    ? ''
    : 'Separate the highlighted connections for ' +
      [...plumbing.mixed].map(label).join(' and ') +
      '. Rates assume separate pipes.'
  rates()
  blank()
  inspect()
  paint()
}
function checkpoint(at = page) {
  const history = histories.get(at)
  if (!history) return
  const { back, forward } = history
  const snapshot = JSON.stringify(pages(root)[at])
  const limit = Math.max(2, Math.min(80, Math.floor(18000000 / snapshot.length)))
  if (back.length >= limit) back.splice(0, back.length - limit + 1)
  back.push(snapshot)
  forward.length = 0
}
function changed() {
  update()
  dirty()
}
function restore(from, to) {
  if (!from.length || gesture) return
  to.push(JSON.stringify(bp))
  const snapshot = JSON.parse(from.pop())
  for (const k of Object.keys(bp)) delete bp[k]
  Object.defineProperties(bp, Object.getOwnPropertyDescriptors(snapshot))
  mode('select')
  if (root.blueprint_book) setupBook(pages(root))
  changed()
}
$('#undo').onclick = () => restore(back, forward)
$('#redo').onclick = () => restore(forward, back)
let autoFit = true
// On wide screens the title bar and production window float over the grid. Fit beside them.
function clearance() {
  const desk = canvas.getBoundingClientRect()
  const pad = { left: 16, right: 16, top: 14, bottom: 74 }
  const over = (el) => {
    const r = el.getBoundingClientRect()
    return !el.hidden && r.height && r.top < desk.bottom && r.bottom > desk.top ? r : null
  }
  const head = over($('header'))
  if (head) pad.top = head.bottom - desk.top + 12
  const side = over($('#sidebar'))
  if (side) pad.left = side.right - desk.left + 12
  return pad
}
function fit() {
  autoFit = true
  const b = bounds(bp)
  const pad = clearance()
  const w = Math.max(80, view.w - pad.left - pad.right),
    h = Math.max(50, view.h - pad.top - pad.bottom)
  view.scale = b.w ? Math.max(0.005, Math.min(68, w / (b.w + 4.5), h / (b.h + 2.1))) : 35
  view.x = b.x + b.w / 2 - (pad.left - pad.right) / 2 / view.scale
  view.y = b.y + b.h / 2 - (pad.top - pad.bottom) / 2 / view.scale
  paint()
}
function resize() {
  view.w = canvas.clientWidth
  view.h = canvas.clientHeight
  paint()
}
new ResizeObserver(() => {
  resize()
  if (bp && autoFit && view.w && view.h && (bp.entities?.length || bp.tiles?.length)) fit()
}).observe(canvas)
function local(x, y) {
  return { x: view.x + (x - view.w / 2) / view.scale, y: view.y + (y - view.h / 2) / view.scale }
}
function zoom(scale, x = view.w / 2, y = view.h / 2) {
  autoFit = false
  const focus = local(x, y)
  view.scale = Math.max(0.005, Math.min(150, scale))
  const after = local(x, y)
  view.x += focus.x - after.x
  view.y += focus.y - after.y
  paint()
}
function showHome() {
  let hasWork = false
  try {
    hasWork = store.hasWork()
  } catch {
    // New factory also works with browser storage disabled.
  }
  if (hasWork) startLibrary()
  else $('#startActions').hidden = false
}

function canLeaveDraft() {
  return !unsaved || save() || confirm('Your changes could not be saved. Discard this draft?')
}

function startScreen(newFactory = false) {
  // A belt stroke changes the grid before pointerup marks the draft dirty.
  finish(true)
  if (!canLeaveDraft()) return false
  // Leaving through the library picker also consumes the editor entry.
  if (history.state?.editor) history.back()
  unsaved = false
  for (const popover of all(':popover-open')) popover.hidePopover()
  dialog.close()
  root = bp = docId = undefined
  designPreview = undefined
  histories = new Map()
  $('header').hidden = $('main').hidden = true
  $('#start').hidden = false
  $('#notice').hidden = true
  document.title = startTitle
  $('#startGoal').fill()
  $('#startProblem').hidden = true
  $('#startActions').hidden = !newFactory
  if (!newFactory && !libraryWindow.open) showHome()
  if (!$('#startActions').hidden) $('#startGoal .pick').focus({ preventScroll: true })
  return true
}

function openDoc(doc, id = store.newId(), i = 0, settings = {}, saved = false) {
  if (!canLeaveDraft()) return false
  clearTimeout(saver)
  unsaved = false
  $('#saved').textContent = ''
  delete $('#saved').dataset.state
  // A new blank canvas becomes a saved draft on the first edit.
  designPreview = undefined
  docId = id ?? store.newId()
  preferences = settings
  root = doc
  histories = new Map()
  $('#start').hidden = true
  $('header').hidden = $('main').hidden = false
  showPalette(false)
  for (const id of ['#menu', '#copyMenu']) if ($(id).matches(':popover-open')) $(id).hidePopover()
  setupBook(pages(doc))
  switchPage(i, false)
  // Keep one editor entry above home, even when switching drafts or reloading a file.
  const state = { editor: true, draft: docId, blank: id === null }
  if (history.state?.editor) history.replaceState(state, '', location.pathname)
  else {
    history.replaceState(null, '', location.pathname)
    history.pushState(state, '')
  }
  if (saved) markSaved()
  else if (id !== null) save()
  return true
}
function switchPage(i, persist = true) {
  const list = pages(root)
  page = list[i] ? i : 0
  bp = list[page]
  if (!histories.has(page)) histories.set(page, { back: [], forward: [] })
  ;({ back, forward } = histories.get(page))
  showPages(false)
  gesture = null
  mode('select')
  const goal = preferences.goals?.[page] || ''
  $('#calculator').scrollTop = 0
  showTarget()
  $('#problem').hidden = true
  if (!persist) panel(panelStarts(goal), false)
  update()
  const tab = $('#pageTabs').children[page]
  if (tab) {
    const strip = $('#pageTabs')
    strip.scrollLeft = tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2
  }
  resize()
  fit()
  if (persist) dirty()
}
function load(id, at) {
  if (id === docId) {
    if (at != null && at !== page) switchPage(at)
    return true
  }
  const data = store.read(id)
  const opened = openDoc(data.root, id, at ?? data.page, data.preferences, true)
  if (opened && at != null && at !== data.page) dirty()
  return opened
}
function mode(next, source = null) {
  brush = source
  selection.clear()
  preview = []
  marquee = hover = filter = null
  showList = false
  setTool(next)
  inspect()
  paint()
}
function setTool(next) {
  tool = next
  for (const b of all('[data-tool]')) b.classList.toggle('active', b.dataset.tool === tool)
  for (const b of all('[data-part]')) b.classList.toggle('active', b.dataset.part === brush?.name)
  canvas.style.cursor = tool === 'hand' ? 'grab' : tool === 'select' ? 'default' : 'crosshair'
  hint()
  blank()
}
const compass = [
  'north',
  'northeast',
  'east',
  'southeast',
  'south',
  'southwest',
  'west',
  'northwest',
]
function heading(e) {
  const { name } = e,
    direction = directionOf(e)
  if (terrain.has(name)) return 'paint floor'
  if (
    /assembling|pole|substation|chest|lab|furnace|solar|accumulator|lamp|radar|roboport|panel|factory/.test(
      name,
    )
  )
    return ''
  const q = Math.round(direction / 2) % 8
  return isArm(name) ? 'drops ' + compass[(q + 4) % 8] : 'facing ' + compass[q]
}
function hint() {
  const text = {
    erase: 'Click or drag over parts to erase',
    pick: 'Click a part to place more of it',
    hand: 'Drag to pan',
    area: 'Drag across parts to select them',
  }[tool]
  $('#hint').hidden = tool === 'select'
  $('#rotate').hidden = !brush || terrain.has(brush.name)
  $('#flip').hidden = !brush?.name.endsWith('underground-belt')
  if (brush)
    $('#hintText').innerHTML =
      img(brush.name, 24) +
      '<span><b>' +
      esc(label(brush.name)) +
      '</b><small>' +
      [
        brush.recipe && esc(label(brush.recipe)),
        heading(brush),
        brush.type && (brush.type === 'input' ? 'entrance' : 'exit'),
      ]
        .filter(Boolean)
        .join(' · ') +
      '</small></span>'
  else $('#hintText').textContent = text || ''
}
// Give an empty page a clear first step without covering the grid.
function blank() {
  const card = $('#blank')
  const show = bp && !(bp.entities?.length || bp.tiles?.length) && tool === 'select' && !gesture
  card.hidden = !show
  if (!show) return
  const goal = summary?.goal
  const build = summary?.build
  card.innerHTML = goal
    ? '<h2>' +
      esc(goal.text) +
      '</h2><p>Needs ' +
      esc(goal.missing) +
      '</p><div>' +
      (build ? '<button class="primary" id="blankBuild">Build line</button>' : '') +
      '<button class="outline" id="blankPlace">Place ' +
      esc(goal.machineLabel) +
      '</button></div>'
    : '<h2>Empty grid</h2><p>Pick a part from the quickbar, or start from a target.</p><div><button class="outline" id="blankGoal">Set a target</button><button class="outline" id="blankImport">Import</button></div>'
  if (build) $('#blankBuild').onclick = build
  if (goal) $('#blankPlace').onclick = goal.start
  else {
    $('#blankGoal').onclick = editTarget
    $('#blankImport').onclick = () => importDialog()
  }
}
function setGoal(value) {
  const goals = (preferences.goals ??= {})
  if (value) goals[page] = value
  else delete goals[page]
  $('#calculator').scrollTop = 0
  showTarget()
  $('#problem').hidden = true
  if (brush?.recipe) mode('select')
  rates()
  blank()
  dirty()
}
function startGoal(goal) {
  const text = goalText(goal)
  const title = text.slice(text.indexOf(' ') + 1, text.lastIndexOf('/'))
  openDoc(empty(label(title)), undefined, 0, { goals: { 0: text } })
}
// A target is an item and a rate. Choose both instead of typing a phrase.
const firstTarget = { item: 'advanced-circuit', amount: 1, unit: 's' }
function targetForm(form, verb, apply) {
  form.innerHTML =
    '<button type="button" class="pick outline" title="Choose what to make"></button>' +
    '<select name="via" aria-label="Production method" hidden></select>' +
    '<label class="amount"><input name="amount" type="number" inputmode="decimal" min="' +
    minRate +
    '" max="1000000" step="any" required aria-label="How many"></label>' +
    '<div class="rate-switch" role="group" aria-label="Rate"><button type="button" data-unit="min" title="Per minute">/min</button><button type="button" data-unit="s" title="Per second">/s</button></div>' +
    '<button class="primary">' +
    verb +
    '</button>'
  const goal = { ...firstTarget }
  const pick = form.querySelector('.pick'),
    amount = form.elements.amount,
    via = form.elements.via
  via.onchange = () => {
    goal.via = via.value
  }
  const show = () => {
    const options = sources.get(goal.item)
    via.hidden = options.length < 2
    via.replaceChildren(...options.map((id) => new Option(label(id), id)))
    via.value = goal.via || options[0]
    pick.innerHTML =
      img(goal.item, 30) +
      '<span class="truncate">' +
      esc(label(goal.item)) +
      '</span>' +
      glyph('down', 14)
    pick.setAttribute('aria-label', 'Make ' + label(goal.item) + '. Change item')
    for (const b of form.querySelectorAll('[data-unit]'))
      b.setAttribute('aria-pressed', String(b.dataset.unit === goal.unit))
  }
  form.fill = (next) => {
    Object.assign(goal, { via: undefined }, next || firstTarget)
    amount.value = goal.amount
    show()
  }
  pick.onclick = () =>
    chooseItem(pick, goal.item, (id) => {
      if (id !== goal.item) delete goal.via
      goal.item = id
      show()
      amount.select()
    })
  for (const b of form.querySelectorAll('[data-unit]'))
    b.onclick = () => {
      goal.unit = b.dataset.unit
      show()
    }
  form.onsubmit = (e) => {
    e.preventDefault()
    const n = Number(amount.value)
    if (!(n >= minRate && n <= 1e6)) return amount.focus()
    apply({ ...goal, amount: n })
  }
  form.fill()
}
function chooseItem(anchor, current, done) {
  const box = $('#itemPicker'),
    query = $('#itemQuery'),
    tiles = $('#itemTiles')
  const host = anchor.closest('dialog') || document.body
  if (box.parentNode !== host) host.append(box)
  const fill = () => {
    const q = query.value.toLowerCase().trim()
    tiles.innerHTML =
      goalItems
        .filter((id) =>
          [
            label(id),
            goalText({ item: id, amount: 2, unit: 's' }),
            ...sources.get(id).map(label),
          ].some((text) => text.toLowerCase().includes(q.replaceAll('-', ' '))),
        )
        .map(
          (id) =>
            '<button type="button" class="tile' +
            (id === current ? ' active' : '') +
            '" data-goal="' +
            id +
            '" title="' +
            label(id) +
            '">' +
            img(id, 32) +
            '<span>' +
            label(id) +
            '</span></button>',
        )
        .join('') || '<p>No matching items.</p>'
  }
  query.value = ''
  query.oninput = fill
  query.onkeydown = (e) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    tiles.querySelector('[data-goal]')?.click()
  }
  tiles.onclick = (e) => {
    const id = e.target.closest('[data-goal]')?.dataset.goal
    if (id) done(id)
  }
  fill()
  box.style.maxHeight = ''
  box.showPopover()
  // Open below the button when there is room, and never cover it.
  const r = anchor.getBoundingClientRect(),
    w = box.offsetWidth,
    h = box.offsetHeight
  const below = innerHeight - r.bottom - 12,
    above = r.top - 12
  const down = below >= Math.min(h, 280) || below >= above
  const room = Math.max(160, down ? below : above)
  box.style.maxHeight = room + 'px'
  box.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px'
  box.style.top = (down ? r.bottom + 4 : Math.max(8, r.top - 4 - Math.min(h, room))) + 'px'
  tiles.scrollTop = 0
  if (matchMedia('(pointer:fine)').matches) query.focus()
}
targetForm($('#startGoal'), 'Plan line', startGoal)
targetForm($('#editGoal'), 'Set', (goal) => {
  setGoal(goalText(goal))
  canvas.focus()
})
// A saved target is compared automatically. Only open the form to change it.
function showTarget(open = false) {
  const goal = parseGoal(preferences.goals?.[page] || '')
  $('#targetMenu span').textContent = goal ? 'Edit target' : 'Set target'
  $('#goalBox').hidden = !open
  if (!open) return
  $('#clearGoal').hidden = !goal
  const current = goalItems.includes(summary?.item)
    ? { ...firstTarget, item: summary.item, via: summary.via }
    : null
  $('#editGoal').fill(goal || current)
  $('#editGoal .primary').textContent = goal ? 'Update' : 'Set target'
}
function editTarget() {
  panel(true)
  showTarget(true)
  $('#editGoal input').select()
}
$('#targetMenu').onclick = editTarget
$('#calculator').onclick = (event) => {
  if (event.target.closest('#changeTarget')) editTarget()
}
$('#cancelGoal').onclick = () => showTarget()
$('#clearGoal').onclick = () => setGoal('')
function rates() {
  showRates({
    mixed: !!plumbing?.mixed.size,
    root,
    bp,
    page,
    preferences,
    save: dirty,
    togglePatch: () => paint(),
    report,
    spotlight: (item) => {
      if (spotlight === item) return
      spotlight = item
      paint()
    },
    place: (source) => {
      mode('place', source)
      canvas.focus()
    },
    generate: () => {
      if (bp.entities?.length || bp.tiles?.length || gesture) return
      const line = buildLine(parseGoal(preferences.goals[page]))
      checkpoint()
      mode('select')
      Object.assign(bp, line)
      changed()
      if (compact.matches) panel(false, false)
      resize()
      fit()
      canvas.focus()
    },
  })
}
// Keep the result and its limit visible while the panel is closed.
function report(next) {
  if (plumbing?.mixed.size)
    next = {
      ...next,
      tone: 'short',
      alert: 'Mixed fluids',
      value: next?.value ? next.value + ' est.' : '',
    }
  summary = next
  for (const el of all('[data-rates]')) {
    el.classList.toggle('empty', !next)
    el.classList.toggle('warning', !!next?.alert)
    el.dataset.tone = next?.tone || ''
    el.setAttribute(
      'aria-label',
      next?.alert ? 'Production panel · ' + next.alert + ' · ' + next.value : 'Production panel',
    )
  }
  for (const el of all('[data-summary]')) {
    if (next?.alert) {
      el.innerHTML =
        glyph('alert', 19) + '<span>' + esc(next.alert) + '</span><b>' + esc(next.value) + '</b>'
    } else {
      el.innerHTML = next
        ? img(next.item, 22) + '<b>' + esc(next.value) + '</b><span>' + esc(next.text) + '</span>'
        : '<span>No rate estimate</span>'
    }
  }
}
// The panel docks beside the grid on wide screens and rises from the bottom on small ones.
const compact = matchMedia('(max-width: 760px)')
function panelStarts(goal) {
  if (compact.matches) return !!goal && !(bp.entities?.length || bp.tiles?.length)
  let closed
  try {
    closed = store.get('panel') === 'closed'
  } catch {}
  return !!goal || (!closed && !!(bp.entities?.length || bp.tiles?.length))
}
function panel(on, remember = true) {
  $('#sidebar').hidden = !on
  for (const b of all('[data-rates]')) b.setAttribute('aria-expanded', String(on))
  if (!on) {
    $('#problem').hidden = true
    showTarget()
  }
  if (remember && !compact.matches)
    try {
      store.set('panel', on ? 'open' : 'closed')
    } catch {}
  resize()
  if (autoFit && (bp.entities?.length || bp.tiles?.length)) fit()
}
for (const b of all('[data-rates]')) b.onclick = () => panel($('#sidebar').hidden)
$('#closeRates').onclick = () => {
  panel(false)
  canvas.focus()
}
for (const menu of all('.menu'))
  menu.addEventListener('click', (e) => {
    if (e.target.closest('button')) menu.hidePopover()
  })
function showPalette(on) {
  $('#palette').hidden = !on
  $('#parts').setAttribute('aria-expanded', String(on))
  if (on) {
    if (!$('#categories').childElementCount) palette()
    showPages(false)
    if (matchMedia('(pointer:fine)').matches) $('#query').focus()
  }
}
$('#parts').onclick = () => showPalette($('#palette').hidden)
$('#quickParts').innerHTML = [
  'assembling-machine-2',
  'fast-transport-belt',
  'fast-inserter',
  'medium-electric-pole',
]
  .map(
    (name, i) =>
      '<button data-part="' +
      name +
      '" title="' +
      label(name) +
      ' (' +
      (i + 1) +
      ')" aria-label="' +
      label(name) +
      '">' +
      img(name, 32) +
      '<kbd>' +
      (i + 1) +
      '</kbd></button>',
  )
  .join('')
$('.tools').onclick = (e) => {
  const name = e.target.closest('[data-part]')?.dataset.part
  if (!name) return
  mode('place', {
    name,
    ...facing(name, defaultDirection(name)),
    ...(name.endsWith('underground-belt') ? { type: 'input' } : {}),
  })
  showPalette(false)
  canvas.focus()
}
function palette() {
  const query = $('#query')
    .value.toLowerCase()
    .trim()
    .replaceAll('-', ' ')
    .replace(/(belts|inserters|assemblers|poles|splitters|chests)$/, (s) => s.slice(0, -1))
  let html = ''
  for (const [section, ids] of Object.entries(catalog)) {
    const filtered = ids.filter((id) =>
      (
        label(id) +
        ' ' +
        (section === 'Fluids' ? 'fluids liquids oil water petroleum' : section) +
        ' ' +
        (id.includes('assembling')
          ? 'assembler ' + id.at(-1)
          : id.includes('belt') || id.includes('splitter')
            ? (id.startsWith('fast') ? 'red ' : id.startsWith('express') ? 'blue ' : 'yellow ') +
              (id.includes('belt') ? 'belt' : 'splitter')
            : '')
      )
        .toLowerCase()
        .includes(query),
    )
    if (!filtered.length) continue
    html +=
      '<h3><button>' +
      section +
      glyph('down', 14) +
      '</button></h3><div class="tiles">' +
      filtered
        .map(
          (n) =>
            '<button class="tile ' +
            (brush?.name === n ? 'active' : '') +
            '" title="' +
            label(n) +
            '" aria-label="' +
            label(n) +
            '" data-part="' +
            n +
            '">' +
            img(n, 36) +
            '<span>' +
            label(n) +
            '</span></button>',
        )
        .join('') +
      '</div>'
  }
  $('#categories').innerHTML = html || '<p>No matching parts.</p>'
  for (const b of all('#categories h3 button'))
    b.onclick = () => {
      const group = b.parentElement.nextElementSibling
      group.hidden = !group.hidden
      b.querySelector('svg').style.transform = group.hidden ? 'rotate(-90deg)' : ''
    }
}
function defaultDirection(name) {
  return belt(name) || name.endsWith('splitter') || name.endsWith('underground-belt') ? 4 : 0
}
$('#query').oninput = palette
function row(item, text, sub = '', extra = '') {
  return (
    '<button class="row" ' +
    extra +
    '>' +
    img(item) +
    '<span class="truncate">' +
    esc(text) +
    '</span><small>' +
    esc(sub) +
    '</small></button>'
  )
}
// Only follow the disk copy while the editor still shows the original design.
let designPreview
function openDesign(name, plan, id, start, settings) {
  if (openDoc(plan, id, start, settings) && window.updates) {
    designPreview = { name, id: docId, original: JSON.stringify(root) }
  }
}
if (window.updates) {
  const clean = () =>
    designPreview &&
    designPreview.id === docId &&
    !gesture &&
    !dialog.open &&
    !libraryWindow.open &&
    JSON.stringify(root) === designPreview.original

  window.addEventListener('blueprint', async ({ detail: { name, text } }) => {
    if (designPreview?.name !== name || designPreview.id !== docId) return
    // A newer save can finish decoding first.
    const current = { ...designPreview }
    designPreview = current
    try {
      const plan = await decode(text)
      if (designPreview !== current) return
      if (!clean()) return toast('File changed. Reopen the design to keep your draft separate.')
      openDesign(current.name, plan, docId, page, preferences)
    } catch (error) {
      toast(error.message)
    }
  })
  window.addEventListener('before-reload', () => {
    if (!clean()) return
    const query = new URLSearchParams({ plan: designPreview.name, page: page + 1 })
    history.replaceState(history.state, '', '?' + query)
  })
}
async function readDesign(name) {
  const response = await fetch('/__designs/' + name + '.txt', { cache: 'no-store' })
  if (!response.ok) throw Error('Blueprint unavailable')
  return decode(await response.text())
}
async function importLocalDesigns() {
  history.replaceState(null, '', location.pathname)
  try {
    const response = await fetch('/__designs')
    if (!response.ok) throw Error('Could not read the local designs folder.')
    const names = await response.json()
    const designs = []
    for (const name of names) {
      try {
        designs.push(await readDesign(name))
      } catch (error) {
        throw Error(name + '.txt · ' + error.message)
      }
    }
    const added = store.importDesigns(designs)
    const skipped = names.length - added
    const message = names.length
      ? added + ' added · ' + skipped + ' already in Library'
      : 'No local designs found.'
    startLibrary(message)
  } catch (error) {
    toast(
      error.name === 'QuotaExceededError'
        ? 'Local storage is full. No designs imported.'
        : error.message,
    )
  }
}
function startLibrary(message) {
  flush()
  if (!root) $('#startActions').hidden = true
  showLibrary({
    home: !root && $('.launch'),
    message,
    currentId: docId,
    unsaved,
    open: load,
    import: importDialog,
    export: exportDialog,
    target: () => startScreen(true),
    copy: copyNow,
    chooseItem,
    // Stage edits separately so a quota error leaves both the canvas and the saved draft intact.
    read(id) {
      return id === docId ? structuredClone({ root, page, preferences }) : store.read(id)
    },
    write(id, doc, { order, rename }) {
      const entry = store.write(id, doc)
      if (id !== docId) return entry
      if (rename != null) checkpoint(rename)
      if (order) {
        const remapped = new Map()
        order.forEach((old, i) => {
          if (histories.has(old)) remapped.set(i, histories.get(old))
        })
        histories = remapped
        root = doc.root
        preferences = doc.preferences
        setupBook(pages(root))
        switchPage(doc.page, false)
      } else {
        // Keep the user's zoom and selection while changing a name or icon.
        const subject = (doc) => (rename == null ? doc.blueprint_book : pages(doc)[rename])
        const { label, icons } = subject(doc.root)
        subject(root).label = label
        if (icons) subject(root).icons = icons
        setupBook(pages(root))
        update()
      }
      markSaved()
      return { ...entry, unsaved: false }
    },
    remove(id) {
      const draft = id === docId && unsaved ? { root, page, preferences } : null
      const removed = store.remove(id, draft)
      if (id === docId) {
        clearTimeout(saver)
        unsaved = false
        startScreen()
      }
      return removed
    },
    closed() {
      // Deleting the current draft leaves the picker open for Undo.
      if (!root && $('#startActions').hidden) showHome()
      if (unsaved) save()
    },
  })
}
function modal(title, body) {
  $('#modal').innerHTML =
    '<div class="line"><h2 id="dialogTitle">' +
    esc(title) +
    '</h2>' +
    btn('close', 'close', 'Close') +
    '</div>' +
    body
  $('#close').onclick = () => dialog.close()
  if (!dialog.open) dialog.showModal()
}
function naming(currentPage = false) {
  modal(
    currentPage && root.blueprint_book
      ? 'Page name'
      : root.blueprint_book
        ? 'Book name'
        : 'Blueprint name',
    '<form id="naming"><input class="field" id="name" aria-label="Name" required maxlength="120" placeholder="Name" value="' +
      esc(currentPage ? bp.label || '' : nameOf()) +
      '"><div class="actions"><button type="submit" class="primary">Rename</button></div></form>',
  )
  $('#name').select()
  $('#naming').onsubmit = (e) => {
    e.preventDefault()
    const name = $('#name').value.trim() || 'Untitled'
    if (currentPage || !root.blueprint_book) {
      checkpoint()
      bp.label = name
    } else root.blueprint_book.label = name
    setupBook(pages(root))
    changed()
    save()
    dialog.close()
  }
}
$('#editName').onclick = () => naming()
$('#editPage').onclick = () => naming(true)
$('#create').onclick = () => openDoc(empty('Untitled blueprint'), null)
$('#library').onclick = () => startLibrary()
$('#book').onclick = () => {
  const box = $('#pages')
  if (!box.hidden) return showPages(false)
  showPalette(false)
  const list = pages(root)
  box.innerHTML =
    (list.length > 12
      ? '<input id="findPage" class="field" type="search" placeholder="Find a page" aria-label="Find a page">'
      : '') +
    list
      .map((p, i) =>
        row(
          pageIcons(p)[0] || 'blueprint',
          p.label || 'Page ' + (i + 1),
          i + 1,
          'data-page="' + i + '"' + (i === page ? ' aria-current="page"' : ''),
        ),
      )
      .join('')
  showPages(true)
  const rows = all('[data-page]')
  for (const b of rows)
    b.onclick = () => {
      if (+b.dataset.page === page) showPages(false)
      else switchPage(+b.dataset.page)
    }
  rows[page].scrollIntoView({ block: 'nearest' })
  if ($('#findPage'))
    $('#findPage').oninput = (e) => {
      const q = e.target.value.toLowerCase().trim()
      for (const b of rows) b.hidden = !b.textContent.toLowerCase().includes(q)
    }
}
async function readText(f) {
  if (f.size > 32 * 1024 * 1024) throw Error('Choose a file under 32 MB.')
  return f.text()
}
function importDialog(input = '') {
  if (libraryWindow.matches(':modal')) libraryWindow.close()
  modal(
    'Import blueprint',
    '<textarea id="string" aria-label="Blueprint input" spellcheck="false" placeholder="Paste a blueprint, book or JSON"></textarea><div id="error" class="error"></div><div class="actions"><input id="upload" type="file" accept=".txt,.json,.bp" hidden><button id="browse" class="outline">Choose file</button><button id="read" class="primary">Import</button></div>',
  )
  $('#string').value = input
  $('#string').focus()
  $('#browse').onclick = () => $('#upload').click()
  $('#upload').onchange = async () => {
    const f = $('#upload').files[0]
    if (f)
      try {
        const field = $('#string')
        field.value = await readText(f)
        $('#error').textContent = ''
      } catch (e) {
        if ($('#error')) $('#error').textContent = e.message
      }
  }
  $('#read').onclick = async () => {
    const button = $('#read')
    button.disabled = true
    try {
      const data = await decode($('#string').value)
      if (!dialog.open || button !== $('#read')) return
      if (!openDoc(data)) return
      libraryWindow.close()
      dialog.close()
      if (!unsaved) toast('Imported')
    } catch (e) {
      if ($('#error')) $('#error').textContent = e.message
    } finally {
      button.disabled = false
    }
  }
}
$('#import').onclick = $('#startImport').onclick = () => importDialog()
$('#startLibrary').onclick = () => startLibrary()
$('#startNew').onclick = () => openDoc(empty('Untitled blueprint'), null)
$('#home').onclick = () => history.back()
window.addEventListener('paste', (e) => {
  if (dialog.open || e.target.matches('input,textarea,select')) return
  const str = e.clipboardData.getData('text').trim()
  if (str) importDialog(str)
})
window.addEventListener('dragover', (e) => {
  e.preventDefault()
  if (!dialog.open && !libraryWindow.matches(':modal')) $('#drop').hidden = false
})
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) $('#drop').hidden = true
})
window.addEventListener('drop', async (e) => {
  e.preventDefault()
  $('#drop').hidden = true
  const f = e.dataTransfer.files[0]
  if (f && !dialog.open)
    try {
      importDialog(await readText(f))
    } catch (e) {
      toast(e.message)
    }
})
async function copyNow(data, notify = toast) {
  if (loadingPlan || gesture || !data) return
  const book = !!data.blueprint_book
  const encoded = encode(data)
  try {
    // Safari requires the write itself to run within the click gesture.
    if (navigator.clipboard?.write && window.ClipboardItem) {
      const blob = encoded.then((text) => new Blob([text], { type: 'text/plain' }))
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })])
    } else {
      const text = await encoded
      await navigator.clipboard.writeText(text)
    }
    notify(
      (book ? 'Book copied · ' + pages(data).length + ' pages' : 'Blueprint copied') +
        '. Paste into Import string in Factorio.',
    )
    if (notify === toast) flashCopied()
  } catch {
    try {
      const text = await encoded
      modal(
        'Copy ' + (book ? 'book' : 'blueprint'),
        '<textarea id="manualCopy" aria-label="Blueprint string" readonly></textarea><p>Press Ctrl+C or ⌘C, or touch and hold to copy.</p>',
      )
      $('#manualCopy').value = text
      $('#manualCopy').focus()
      $('#manualCopy').select()
    } catch (e) {
      notify(e.message)
    }
  }
}
let copiedTimer
function flashCopied() {
  const icon = $('#quickCopy i')
  clearTimeout(copiedTimer)
  icon.innerHTML = glyph('check')
  copiedTimer = setTimeout(() => (icon.innerHTML = glyph('copy')), 2000)
}
$('#quickCopy').onclick = $('#copyAll').onclick = () => copyNow(root)
$('#copyPage').onclick = () => copyNow({ blueprint: bp })
let exportRequest = 0
$('#export').onclick = () => exportDialog(root, toast, bp)
async function exportDialog(source, notify, currentPage) {
  modal(
    'Export blueprint',
    '<div class="line"><span id="outName" class="truncate"></span>' +
      (currentPage ? btn('pen', 'rename', 'Rename') : '') +
      '</div>' +
      (currentPage && source.blueprint_book
        ? '<select id="scope" aria-label="Export scope"><option value="book">Entire book</option><option value="page">Current blueprint</option></select>'
        : '') +
      '<textarea id="out" readonly aria-label="Blueprint string"></textarea><div class="actions"><button class="outline" id="download">Download .txt</button><button class="primary" id="copy">' +
      glyph('copy') +
      ' Copy string</button></div>',
  )
  if (currentPage) $('#rename').onclick = () => naming($('#scope')?.value === 'page')
  async function fill() {
    const pageOnly = $('#scope')?.value === 'page'
    const data = pageOnly ? { blueprint: currentPage } : source
    $('#copy').className = pageOnly ? 'outline' : 'primary'
    const n = data.blueprint_book?.label || data.blueprint?.label || 'Blueprint'
    $('#outName').textContent = n
    $('#copy').disabled = $('#download').disabled = true
    const request = ++exportRequest
    let text
    try {
      text = await encode(data)
    } catch (e) {
      $('#out').value = e.message
      return
    }
    if (request !== exportRequest || !$('#out')) return
    $('#out').value = text
    $('#copy').disabled = $('#download').disabled = false
    $('#copy').onclick = async () => {
      try {
        await navigator.clipboard.writeText(text)
        dialog.close()
        notify(data.blueprint_book ? 'Book copied' : 'Blueprint copied')
      } catch {
        $('#out').select()
        $('#copy').textContent = 'Press Ctrl+C'
      }
    }
    $('#download').onclick = () => {
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
      link.download = n.replace(/[^a-zA-Z0-9_-]+/g, '-') + '.txt'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 5000)
    }
  }
  if ($('#scope')) $('#scope').onchange = fill
  await fill()
}
$('#credits').onclick = () =>
  modal(
    'Artwork',
    `
    <div class="credits">
      <p>Factorio icons © Wube Software Ltd. All rights reserved. No redistribution.</p>
      <p>Icons come from the <a href="https://wiki.factorio.com/Factorio:Copyrights" target="_blank" rel="noopener">official Factorio Wiki</a>. The <a href="https://factorio.com/terms-of-service" target="_blank" rel="noopener">Factorio terms</a> apply.</p>
      <p>Factory buildings and icons from <a href="https://mods.factorio.com/mod/factorissimo-2-notnotmelon" target="_blank" rel="noopener">Factorissimo 3</a> by MagmaMcFry, LambdaLemon, TheKingJo and contributors. <a href="/factorioio/factorissimo/LICENSE" target="_blank" rel="noopener">MIT license</a></p>
      <p>Beltprint is an independent, noncommercial fan tool. Wube does not sponsor or endorse it.</p>
    </div>`,
  )
$('#help').onclick = () =>
  modal(
    'Shortcuts',
    [
      ['Select / move', 'V'],
      ['Pan', 'Right drag / Space + drag'],
      ['Zoom', 'Scroll / pinch / + −'],
      ['Quickbar parts', '1 to 4'],
      ['Sample part', 'Q'],
      ['Erase', 'E'],
      ['Rotate', 'R'],
      ['Flip tunnel end', 'T'],
      ['Select all', 'Ctrl A'],
      ['Duplicate selection', 'Ctrl D'],
      ['Undo / redo', 'Ctrl Z / Ctrl Y'],
      ['Fit', 'F'],
      ['Previous / next page', 'Page Up / Page Down'],
      ['Production panel', 'I'],
      ['Recipe icons', 'Alt'],
      ['Build list', 'B'],
      ['Grid', 'G'],
      ['Search parts', '/'],
      ['Import', 'Ctrl V'],
      ['Cancel', 'Esc'],
    ]
      .map(([a, k]) => '<div class="line">' + a + '<kbd>' + keys(k) + '</kbd></div>')
      .join(''),
  )

function inspect() {
  $('#bill').classList.toggle('active', showList)
  inspector.hidden = !showList && !selection.size
  if (inspector.hidden) return
  const header = (name) =>
    '<div class="line"><b>' + esc(name) + '</b>' + btn('close', 'dismiss', 'Close') + '</div>'
  if (showList) {
    const counts = new Map()
    for (const e of [...(bp.entities || []), ...(bp.tiles || [])]) {
      const id = placementItem(e.name)
      counts.set(id, (counts.get(id) || 0) + (parts.get(e.name)?.count || 1))
    }
    const items = [...counts].sort((a, b) => b[1] - a[1])
    inspector.innerHTML =
      header('Build list') +
      (items.length
        ? '<div class="bill-head"><span>Part</span><span>Base craft/s</span><span>Count</span></div>'
        : '') +
      (items
        .map(([name, count], i) => {
          const batch = craftBatch(name)
          const rate = batch ? formatRate(batch[1] / batch[0]) : '—'
          return `<button class="row" data-focus="${i}">${img(name)}
            <span>${esc(label(name))}</span><small>${rate}</small><b>${count}</b></button>`
        })
        .join('') || '<p>Place a part to begin.</p>')
    if (typeof bp.description === 'string' && bp.description) {
      const info = document.createElement('p')
      info.className = 'description'
      info.textContent = bp.description
      inspector.append(info)
    }
    for (const b of all('[data-focus]'))
      b.onclick = () => {
        const n = items[b.dataset.focus][0]
        filter = filter === n ? null : n
        for (const q of all('[data-focus]')) q.classList.toggle('selected', !!filter && q === b)
        paint()
      }
  } else {
    const [e] = selection,
      single = selection.size === 1
    inspector.innerHTML =
      header(single ? label(e.name) : selection.size + ' selected') +
      (single
        ? '<div class="spot">' +
          img(e.name, 28) +
          '<small>' +
          e.position.x +
          ', ' +
          e.position.y +
          '  ·  ' +
          size(e).join(' × ') +
          ' tiles</small></div>'
        : '') +
      (hasRecipe(e.name) && [...selection].every((t) => t.name === e.name)
        ? '<button id="recipe" class="outline choose">' +
          (e.recipe ? img(e.recipe) + esc(label(e.recipe)) : 'Set recipe') +
          '</button>'
        : '') +
      (single && parts.get(e.name)?.mirror && parts.get(e.name)?.ports
        ? '<button id="mirrorPorts" class="outline choose" aria-pressed="' +
          !!e.mirror +
          '">Mirror ports</button>'
        : '') +
      (single && e.type && e.name.endsWith('underground-belt')
        ? '<button id="tunnel" class="outline choose">' +
          esc(label(e.type)) +
          ' · Switch end</button>'
        : '') +
      (single && isArm(e.name)
        ? '<button id="filter" class="outline choose">' +
          (e.filters?.[0]?.name ? 'Filter · ' + esc(label(e.filters[0].name)) : 'Set filter') +
          '</button>'
        : '') +
      (single
        ? partDetails(e, parseGoal(preferences.goals?.[page] || ''), preferences['page' + page])
        : '') +
      '<div class="line edits">' +
      '<button id="spin" title="Rotate (R)">' +
      glyph('rotate') +
      'Rotate</button><button id="duplicate" title="' +
      keys('Duplicate (Ctrl D)') +
      '">' +
      glyph('copy') +
      'Duplicate</button><button id="delete" class="danger" title="Delete (Del)">' +
      glyph('trash') +
      'Delete</button>' +
      '</div>'
    $('#delete').onclick = removeSelected
    $('#duplicate').onclick = duplicate
    $('#spin').onclick = rotate
    if ($('#mirrorPorts'))
      $('#mirrorPorts').onclick = () => {
        checkpoint()
        if (e.mirror) delete e.mirror
        else e.mirror = true
        changed()
      }
    if ($('#tunnel')) $('#tunnel').onclick = toggleEnd
    if ($('#recipe')) $('#recipe').onclick = () => recipeDialog(e, false)
    if ($('#filter')) $('#filter').onclick = () => recipeDialog(e, true)
  }
  $('#dismiss').onclick = () => mode('select')
}
function recipeDialog(e, isFilter) {
  const list = isFilter ? filterItems : recipesFor(e.name)
  modal(
    isFilter ? 'Inserter filter' : 'Select recipe',
    '<input id="find" class="field" placeholder="Search or enter internal name"><div class="scroll" id="options"></div>',
  )
  function choose(n) {
    checkpoint()
    for (const a of selection) {
      if (isFilter) {
        a.use_filters = !!n
        a.filters = n ? [{ index: 1, name: n }] : []
        a.filter_mode = 'whitelist'
      } else {
        if (n) a.recipe = n
        else delete a.recipe
      }
    }
    changed()
    dialog.close()
  }
  function populate() {
    const q = $('#find').value.toLowerCase().trim().replaceAll(' ', '-')
    const terms = {
      'electronic-circuit': 'green-chip green-circuit',
      'advanced-circuit': 'red-chip red-circuit',
      'processing-unit': 'blue-chip blue-circuit',
      'copper-cable': 'wire',
      'chemical-science-pack': 'blue-science',
    }
    const ids = list.filter((n) => n.includes(q) || terms[n]?.includes(q))
    const custom =
      q &&
      !ids.length &&
      !recipes.has(q) &&
      !fluids.has(q) &&
      !filterItems.includes(q) &&
      /^[a-z0-9_-]+$/.test(q)
    if (custom) ids.push(q)
    $('#options').innerHTML =
      '<button class="row" id="clear">Clear</button>' +
      ids
        .map((n, i) => {
          const info = custom ? 'Custom' : isFilter ? '' : recipes.get(n).seconds + ' s'
          return row(n, label(n), info, 'data-choose="' + i + '"')
        })
        .join('') +
      (ids.length ? '' : '<p>No compatible matches for ' + esc(label(e.name)) + '.</p>')
    $('#clear').onclick = () => choose(null)
    for (const el of all('[data-choose]')) el.onclick = () => choose(ids[el.dataset.choose])
  }
  $('#find').oninput = populate
  populate()
  $('#find').focus()
}
function overlaps(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
}
function hit(p) {
  return grid.hit(p)
}
function conflicts(group, ignore) {
  return grid.conflicts(group, ignore)
}
function remove(group) {
  for (const e of group) grid.remove(e)
  invalidate()
  const ids = new Set([...group].map((e) => e.entity_number))
  bp.entities = bp.entities.filter((e) => !group.has(e))
  if (bp.wires) bp.wires = bp.wires.filter(([a, , b]) => !ids.has(a) && !ids.has(b))
}
function removeSelected() {
  if (!selection.size) return
  checkpoint()
  remove(selection)
  mode('select')
  changed()
}
function add(e) {
  bp.entities ??= []
  e.entity_number = grid.next()
  grid.insert(e)
  invalidate()
  bp.entities.push(e)
  const reach = parts.get(e.name)?.wireReach
  if (!reach) return
  const dist = (t) => Math.hypot(e.position.x - t.position.x, e.position.y - t.position.y)
  const poles = bp.entities
    .filter((t) => t !== e && dist(t) <= Math.min(parts.get(t.name)?.wireReach || 0, reach))
    .sort((a, b) => dist(a) - dist(b))
  if (poles.length) (bp.wires ??= []).push([poles[0].entity_number, 5, e.entity_number, 5])
}
function gridStep(group) {
  return [...group].some((e) => parts.get(e.name)?.grid === 2) ? 2 : 1
}
function duplicate() {
  if (!selection.size) return
  const original = [...selection]
  const b = bounds({ entities: original })
  const step = gridStep(original)
  const delta = Math.ceil((b.w + 1) / step) * step
  let offset = delta
  const group = structuredClone(original)
  do {
    group.forEach((e, i) => (e.position.x = original[i].position.x + offset))
    offset += delta
  } while (conflicts(group))
  checkpoint()
  const ids = new Map()
  let id = bp.entities.reduce((v, e) => Math.max(v, e.entity_number), 0)
  for (const e of group) {
    ids.set(e.entity_number, ++id)
    e.entity_number = id
    bp.entities.push(e)
  }
  if (bp.wires)
    bp.wires.push(
      ...bp.wires
        .filter(([a, , b]) => ids.has(a) && ids.has(b))
        .map(([a, p, b, q]) => [ids.get(a), p, ids.get(b), q]),
    )
  selection.clear()
  group.forEach((e) => selection.add(e))
  changed()
  const a = bounds({ entities: group })
  view.x = a.x + a.w / 2
  view.y = a.y + a.h / 2
  paint()
}
function rotate() {
  if (brush) {
    const step = 16 / (parts.get(brush.name)?.directions || 4)
    Object.assign(brush, facing(brush.name, (directionOf(brush) + step) % 16))
    if (mouse) ghost(mouse)
    hint()
    paint()
    return
  }
  const group = selection.size ? [...selection] : hover ? [hover] : []
  if (!group.length) {
    toast('Select a part to rotate')
    return
  }
  const b = bounds({ entities: group })
  const next = group.map((e) => {
    const x = e.position.x - b.x,
      y = e.position.y - b.y
    return {
      ...e,
      position: { x: b.x + b.h - y, y: b.y + x },
      ...facing(e.name, (directionOf(e) + 4) % 16),
    }
  })
  if (conflicts(next, new Set(group))) {
    toast('Rotation blocked')
    return
  }
  checkpoint()
  group.forEach((e, i) => Object.assign(e, next[i]))
  changed()
}
function toggleEnd() {
  const e = brush || [...selection][0]
  if (!e?.name.endsWith('underground-belt')) return
  if (!brush) checkpoint()
  e.type = e.type === 'input' ? 'output' : 'input'
  if (brush) {
    if (mouse) ghost(mouse)
    hint()
    paint()
  } else changed()
}
function sample(e) {
  if (!e) return
  const copy = structuredClone(e)
  for (const k of ['position', 'entity_number', 'connections', 'neighbours']) delete copy[k]
  mode('place', copy)
}
function snapped(p) {
  const spacing = parts.get(brush.name)?.trainSpacing
  if (spacing) {
    const track = hit(p)
    const dir = directionOf(brush)
    const angle = track?.name === 'straight-rail' ? directionOf(track) % 8 : dir % 8
    const axis = angle === 4 ? 'x' : 'y',
      cross = axis === 'x' ? 'y' : 'x'
    const position = {
      [axis]: Math.round(p[axis]),
      [cross]:
        track?.name === 'straight-rail' ? track.position[cross] : Math.floor(p[cross] / 2) * 2 + 1,
    }
    for (const e of bp.entities || []) {
      if (!parts.get(e.name)?.trainSpacing || e.position[cross] !== position[cross]) continue
      const gap = position[axis] - e.position[axis]
      if (Math.abs(Math.abs(gap) - spacing) <= 1)
        position[axis] = e.position[axis] + Math.sign(gap) * spacing
    }
    return { ...brush, position, ...facing(brush.name, angle + (dir >= 8 ? 8 : 0)) }
  }
  const [w, h] = size(brush)
  const step = parts.get(brush.name)?.grid || 1
  const snap = (n) => Math.floor(n / step) * step
  return { ...brush, position: { x: snap(p.x) + w / 2, y: snap(p.y) + h / 2 } }
}
function ghost(p) {
  preview = [snapped(p)]
  invalid = !terrain.has(brush.name) && conflicts(preview)
}
function stroke(p) {
  const g = gesture
  const item = hit(p)
  if (terrain.has(brush?.name) || (g.type === 'erase' && !item)) {
    const x = Math.floor(p.x),
      y = Math.floor(p.y)
    const tile = bp.tiles?.find((t) => t.position.x === x && t.position.y === y)
    const name = g.type === 'erase' ? undefined : brush.name
    if (name === tile?.name) return
    if (!g.done) checkpoint()
    if (!name) bp.tiles.splice(bp.tiles.indexOf(tile), 1)
    else if (tile) tile.name = name
    else (bp.tiles ||= []).push({ name, position: { x, y } })
    autoFit = false
    g.done = true
    return
  }
  if (g.type === 'erase') {
    if (item) {
      if (!g.done) checkpoint()
      remove(new Set([item]))
      g.done = true
    }
    return
  }
  const e = snapped(p)
  if (conflicts([e])) return
  autoFit = false
  if (!g.done) checkpoint()
  if (g.lastPart && belt(brush.name)) {
    const dx = e.position.x - g.lastPart.position.x,
      dy = e.position.y - g.lastPart.position.y
    if (Math.abs(dx) + Math.abs(dy) === 1) {
      brush.direction =
        e.direction =
        g.lastPart.direction =
          dx > 0 ? 4 : dx < 0 ? 12 : dy > 0 ? 8 : 0
    }
  }
  add(e)
  g.lastPart = e
  g.done = true
  if (brush.name.endsWith('underground-belt')) toggleEnd()
}
function coords(e) {
  const b = canvas.getBoundingClientRect()
  return local(e.clientX - b.left, e.clientY - b.top)
}
canvas.oncontextmenu = (e) => e.preventDefault()
canvas.onwheel = (e) => {
  e.preventDefault()
  const b = canvas.getBoundingClientRect()
  zoom(
    view.scale * Math.exp(-Math.max(-200, Math.min(200, e.deltaY)) * (e.ctrlKey ? 0.008 : 0.0018)),
    e.clientX - b.left,
    e.clientY - b.top,
  )
  mouse = coords(e)
  if (brush) ghost(mouse)
}
// Defer painting with a finger until a tap or drag is distinguishable from a pinch.
const touches = new Map()
let pinch
function pair() {
  const [a, b] = touches.values(),
    r = canvas.getBoundingClientRect()
  return {
    x: (a.clientX + b.clientX) / 2 - r.left,
    y: (a.clientY + b.clientY) / 2 - r.top,
    span: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
  }
}
canvas.onpointerdown = (e) => {
  if (e.pointerType === 'touch') {
    touches.set(e.pointerId, e)
    canvas.setPointerCapture(e.pointerId)
    if (touches.size >= 2) {
      finish(true)
      pinch = pair()
      return
    }
  }
  if (gesture || pinch) return
  showPalette(false)
  showPages(false)
  canvas.focus()
  const pos = (mouse = coords(e)),
    item = tool === 'area' ? undefined : hit(pos)
  // Always allow panning without changing the active brush or the layout.
  // One finger pans, too, unless it starts on a part that is already selected.
  const touchPan = e.pointerType === 'touch' && tool === 'select' && !selection.has(item)
  const type =
    e.button === 1 || e.button === 2 || space || touchPan
      ? 'hand'
      : tool === 'area'
        ? 'select'
        : tool
  if (type === 'hand') {
    e.preventDefault()
    preview = []
    hover = null
  }
  if (type === 'pick') {
    sample(item)
    return
  }
  if (type === 'erase') {
    selection.clear()
    inspect()
  }
  canvas.setPointerCapture(e.pointerId)
  gesture = {
    type,
    start: pos,
    last: pos,
    px: e.clientX,
    py: e.clientY,
    x: view.x,
    y: view.y,
    id: e.pointerId,
    ...(touchPan ? { pressed: item || null } : {}),
  }
  $('#readout').hidden = true
  if (type === 'hand') canvas.style.cursor = 'grabbing'
  if (type === 'select') {
    showList = false
    filter = null
    if (item) {
      if (e.shiftKey && selection.has(item)) selection.delete(item)
      else {
        if (!e.shiftKey && !selection.has(item)) selection.clear()
        selection.add(item)
      }
      gesture.move = new Set(selection)
    } else {
      if (!e.shiftKey) selection.clear()
      gesture.box = true
    }
    inspect()
  }
  if (['place', 'erase'].includes(type)) {
    if (e.pointerType === 'touch') gesture.tap = true
    else stroke(pos)
  }
  paint()
}
canvas.onpointermove = (e) => {
  if (touches.has(e.pointerId)) touches.set(e.pointerId, e)
  if (pinch) {
    if (touches.size >= 2) {
      const p = pair()
      zoom((view.scale * p.span) / pinch.span, pinch.x, pinch.y)
      view.x -= (p.x - pinch.x) / view.scale
      view.y -= (p.y - pinch.y) / view.scale
      pinch = p
    }
    return
  }
  if (gesture?.tap) {
    if (Math.hypot(e.clientX - gesture.px, e.clientY - gesture.py) < 6) return
    gesture.tap = false
    stroke(gesture.start)
  }
  if (gesture && gesture.pressed !== undefined) {
    if (Math.hypot(e.clientX - gesture.px, e.clientY - gesture.py) < 6) return
    delete gesture.pressed
  }
  mouse = coords(e)
  const g = gesture
  if (g && e.pointerId !== g.id) return
  if (!g) {
    hover = tool === 'select' || tool === 'pick' || tool === 'erase' ? hit(mouse) : null
    const port =
      view.alt &&
      annotations?.find(
        (p) =>
          Math.abs(mouse.x - p.x) < 0.62 &&
          Math.abs(mouse.y - p.y) < (Array.isArray(p.id) ? 1.22 : 0.62),
      )
    const text = port
      ? (port.output ? 'Out · ' : 'In · ') + [port.id].flat().map(label).join(' + ')
      : hover
        ? [hover.name, hover.recipe, plumbing?.fluidOf.get(hover)]
            .filter(Boolean)
            .map(label)
            .join(' · ')
        : ''
    $('#readout').hidden = !text || e.pointerType === 'touch'
    $('#readout').textContent = text
    if (brush) ghost(mouse)
  } else if (g.type === 'hand') {
    autoFit = false
    view.x = g.x - (e.clientX - g.px) / view.scale
    view.y = g.y - (e.clientY - g.py) / view.scale
  } else if (g.box) {
    marquee = {
      x: Math.min(mouse.x, g.start.x),
      y: Math.min(mouse.y, g.start.y),
      w: Math.abs(mouse.x - g.start.x),
      h: Math.abs(mouse.y - g.start.y),
    }
  } else if (g.move) {
    const step = gridStep(g.move)
    const dx = Math.round((mouse.x - g.start.x) / step) * step,
      dy = Math.round((mouse.y - g.start.y) / step) * step
    preview = [...g.move].map((t) => ({
      ...t,
      position: { x: t.position.x + dx, y: t.position.y + dy },
    }))
    invalid = conflicts(preview, g.move)
    g.done = !!(dx || dy)
  } else if (!brush?.name.endsWith('underground-belt') || g.type === 'erase') {
    let x = Math.floor(g.last.x),
      y = Math.floor(g.last.y)
    const a = Math.floor(mouse.x),
      b = Math.floor(mouse.y)
    if (Math.abs(a - x) + Math.abs(b - y) < 300) {
      while (x !== a || y !== b) {
        if (Math.abs(a - x) >= Math.abs(b - y)) x += Math.sign(a - x)
        else y += Math.sign(b - y)
        stroke({ x: x + 0.5, y: y + 0.5 })
      }
    }
    g.last = mouse
  }
  paint()
}
function finish(cancel = false) {
  const g = gesture
  if (!g) return
  if (!cancel && marquee)
    for (const e of bp.entities || []) if (overlaps(rect(e), marquee)) selection.add(e)
  // A tap selects. Dragging a finger only pans.
  if (!cancel && g.pressed !== undefined) {
    selection.clear()
    showList = false
    filter = null
    if (g.pressed) selection.add(g.pressed)
  }
  if (g.move && g.done && !cancel && !invalid) {
    autoFit = false
    checkpoint()
    ;[...g.move].forEach((e, i) => (e.position = preview[i].position))
  }
  if (g.move && invalid && !cancel) toast('Space occupied')
  gesture = null
  preview = []
  marquee = null
  invalid = false
  hover = null
  setTool(tool === 'area' && !cancel ? 'select' : tool)
  if (g.done) changed()
  else {
    inspect()
    paint()
  }
}
function release(e) {
  touches.delete(e.pointerId)
  if (!touches.size) pinch = null
  if (gesture?.id !== e.pointerId) return
  const cancel = e.type !== 'pointerup'
  if (!cancel && gesture.tap) stroke(gesture.start)
  finish(cancel)
}
canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = release
canvas.onpointerleave = () => {
  if (!gesture) {
    hover = mouse = null
    $('#readout').hidden = true
    preview = []
    paint()
  }
}
canvas.ondblclick = (e) => {
  const t = hit(coords(e))
  if (tool === 'select' && t && hasRecipe(t.name)) recipeDialog(t, false)
}
for (const b of all('[data-tool]')) b.onclick = () => mode(b.dataset.tool)
$('#rotate').onclick = rotate
$('#flip').onclick = toggleEnd
$('#zoomIn').onclick = () => zoom(view.scale * 1.25)
$('#zoomOut').onclick = () => zoom(view.scale * 0.8)
$('#fit').onclick = fit
for (const key of ['grid', 'alt'])
  $('#' + key).onclick = () => {
    view[key] = !view[key]
    $('#' + key).setAttribute('aria-pressed', String(view[key]))
    paint()
  }
$('#bill').onclick = () => {
  filter = null
  selection.clear()
  showList = !showList
  inspect()
  paint()
}
window.onkeydown = (e) => {
  if (dialog.open || libraryWindow.open || !root) return
  if (e.target.matches('input,textarea,select')) {
    if (e.key === 'Escape') {
      if (e.target.id === 'query') {
        e.target.value = ''
        palette()
        showPalette(false)
      }
      if (e.target.id === 'findPage') showPages(false)
      if (e.target.form?.id === 'editGoal') showTarget()
      canvas.focus()
    }
    return
  }
  const k = e.key.toLowerCase(),
    mod = e.ctrlKey || e.metaKey
  if (k === 'escape') {
    finish(true)
    mode('select')
    showPages(false)
    showPalette(false)
    return
  }
  if (gesture) return
  if (mod) {
    if (!['a', 'z', 'y', 'd', 's'].includes(k)) return
    e.preventDefault()
    if (k === 'z' || k === 'y') $('#' + (k === 'y' || e.shiftKey ? 'redo' : 'undo')).click()
    if (k === 'd') duplicate()
    if (k === 's') {
      if (save()) toast('Saved in this browser')
    }
    if (k === 'a') {
      mode('select')
      for (const t of bp.entities || []) selection.add(t)
      inspect()
      paint()
    }
    return
  }
  if (k === ' ') {
    // Keep Space working for buttons reached with the keyboard.
    if (e.target.matches('button:focus-visible')) return
    space = true
    e.preventDefault()
    return
  }
  if (k === '/' || k === '?') e.preventDefault()
  if (k === '/') {
    showPalette(true)
    $('#query').focus()
    return
  }
  if (k === 'q') {
    if (hover) sample(hover)
    else mode(brush ? 'select' : 'pick')
    return
  }
  if (k >= '1' && k <= '4' && k.length === 1) return $('#quickParts').children[k - 1].click()
  if (k === 't') toggleEnd()
  if (k === 'pageup' || k === 'pagedown') {
    e.preventDefault()
    return stepPage(k === 'pageup' ? -1 : 1)
  }
  if (k === 'delete' || k === 'backspace') removeSelected()
  const actions = { v: 'select', h: 'hand', e: 'erase' }
  if (Object.hasOwn(actions, k)) mode(actions[k])
  if (k === '+' || k === '-' || k === '=') return zoom(view.scale * (k === '-' ? 0.8 : 1.25))
  const buttons = {
    r: 'rotate',
    g: 'grid',
    b: 'bill',
    f: 'fit',
    i: 'rates',
    alt: 'alt',
    '?': 'help',
  }
  if (Object.hasOwn(buttons, k) && !e.repeat) {
    e.preventDefault()
    $('#' + buttons[k]).click()
  }
}
window.onkeyup = (e) => {
  if (e.key === ' ') space = false
}
window.onblur = () => {
  touches.clear()
  pinch = null
  space = false
  finish(true)
}
resize()
const params = new URLSearchParams(location.search)
const importing = window.updates && params.get('import') === 'designs'
function restoreEditor(state) {
  if (state.draft === docId) return
  if (state.blank && !store.get(state.draft)) openDoc(empty('Untitled blueprint'), null)
  else load(state.draft)
  libraryWindow.close()
  dialog.close()
}
window.addEventListener('popstate', ({ state }) => {
  if (state?.editor) {
    try {
      restoreEditor(state)
    } catch {
      // A draft can be deleted while it is in the Forward history.
      history.back()
      toast('This draft is no longer available.')
    }
  } else if (root) {
    if (!startScreen()) return history.forward()
    if (libraryWindow.matches(':modal')) libraryWindow.close()
  }
})
function resume() {
  try {
    store.seed()
  } catch {
    // A full profile can still have readable drafts.
  }
  try {
    const navigation = performance.getEntriesByType('navigation')[0]?.type
    const linked = importing || params.has('plan') || params.has('goal')
    if (history.state?.draft && navigation !== 'navigate' && !linked) restoreEditor(history.state)
  } catch {
    // The start screen still works when browser storage is blocked.
  }
  if (!root && history.state?.draft && !params.has('plan')) history.replaceState(null, '')
}
async function openLinkedPlan() {
  if (importing) return importLocalDesigns()
  const key = params.get('plan')
  if (!key) {
    const goal = parseGoal(params.get('goal') || '')
    if (goal) startGoal(goal)
    return
  }
  const initial = root
  const localFile = window.updates && /^[\w-]+$/.test(key)
  if (!localFile) {
    history.replaceState(null, '', location.pathname)
    return toast('That design is no longer hosted here. Start from a target or import a string.')
  }
  loadingPlan = true
  $('#quickCopy').disabled = true
  try {
    const plan = await readDesign(key)
    if (root !== initial || back.length || gesture || dialog.open || libraryWindow.open) return
    const start = Number(params.get('page') || 1) - 1
    const serialized = JSON.stringify(plan)
    let match,
      settings = {}
    let entries = []
    try {
      entries = store.list()
    } catch {}
    for (const entry of entries) {
      if (entry.name !== (plan.blueprint_book?.label || plan.blueprint?.label)) continue
      try {
        const saved = store.read(entry.id)
        if (JSON.stringify(saved.root) !== serialized) continue
        match = entry.id
        settings = saved.preferences
        break
      } catch {
        // Ignore a damaged draft while looking for the disk copy.
      }
    }
    openDesign(key, plan, match, Number.isInteger(start) ? start : 0, settings)
  } catch (e) {
    toast(e.message)
  } finally {
    loadingPlan = false
    updateCopy()
  }
}
queueMicrotask(() => {
  resume()
  openLinkedPlan().finally(() => {
    if (!root && !libraryWindow.open) showHome()
  })
})

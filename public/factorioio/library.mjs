import { empty, label, pages } from './core.mjs'
import { itemIcon as img, esc } from './art.mjs'
import { glyph } from './icons.mjs'
import { mapPreview } from './preview.mjs'
import { undoRow } from './deletion.mjs'
import { editPages, isNested, newBook } from './book.mjs'
import * as store from './storage.mjs'

const dialog = document.querySelector('#libraryWindow')
const $ = (selector) => dialog.querySelector(selector)
const list = $('#libraryRows')
const tbody = $('tbody')
const preview = $('#libraryPreview')
const search = $('#librarySearch')
const menu = $('#newMenu')
const nestedHint = "Nested books can't be rearranged here yet"
const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

function ago(time, short = false) {
  const minutes = Math.round((Date.now() - time) / 60000)
  if (!Number.isFinite(minutes)) return ''
  if (minutes < 1) return 'just now'
  if (minutes < 60) return minutes + (short ? ' min' : ' min ago')
  if (minutes < 1440) return Math.round(minutes / 60) + (short ? ' h' : ' h ago')
  if (minutes < 2880) return short ? 'Yesterday' : 'yesterday'
  return new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function iconButton(action, title, icon, disabled = '') {
  return `<button data-action="${action}" aria-label="${title}" title="${esc(disabled || title)}"
    ${disabled ? 'disabled' : ''}>${glyph(icon, 16)}</button>`
}
function actions(row) {
  const parent = row.parent
  const lock = parent?.nested ? nestedHint : ''
  const last = parent?.pages === 1 ? 'A book needs one page' : ''
  return `<div class="entry-actions">
    ${parent ? iconButton('move', 'Drag to reorder (Alt+Up or Alt+Down)', 'grip', lock) : ''}
    ${iconButton('rename', 'Rename and icon', 'pen')}
    ${iconButton('duplicate', 'Duplicate', 'copy', lock)}
    ${parent ? '' : iconButton('export', 'Export string', 'export')}
    ${iconButton('delete', 'Delete', 'trash', lock || last)}
  </div>`
}
const mainButtons = `<div class="preview-actions">
  <button class="primary" data-action="open">Open</button>
  <button class="outline" data-action="copy">Copy</button>
</div>`
const map = '<canvas class="entry-map" role="img" aria-label="Blueprint layout"></canvas>'
function machines(row) {
  return (row.machines || []).map(([name, n]) =>
    `<span title="${esc(label(name))}">${img(name, 17)}${esc(n)}</span>`,
  ).join('')
}
function detail(row) {
  const [w, h] = row.size || []
  const units = row.item && row.out ? ' ' + row.item.toLowerCase() : ''
  const output = row.out?.includes('/') ? row.out.replace('/', units + '/') : row.out
  return `${map}<h2>${esc(row.name)}</h2>
    <p>${row.unsaved ? 'Unsaved changes · export a copy' : 'Edited ' + ago(row.time) + ' · saved in this browser'}</p>
    <dl>
      <div><dt>Output</dt><dd>${esc(output || '—')}</dd></div>
      <div><dt>Machines</dt><dd class="machine-counts">${machines(row) || '—'}</dd></div>
      <div><dt>Size</dt><dd>${w ? Math.ceil(w) + ' × ' + Math.ceil(h) + ' tiles' : 'Empty'}</dd></div>
    </dl>${mainButtons}`
}

const iconOf = (row) => row.icon || (row.book ? 'blueprint-book' : 'blueprint')
function nameCell(row, mini) {
  const icon = mini ? map : img(iconOf(row), 24)
  const badge = row.book ? '<b>' + esc(row.pages) + '</b>' : ''
  const caret = row.book
    ? `<button data-action="expand" aria-expanded="${!!row.expanded}" title="${row.expanded ? 'Collapse' : 'Show'} pages"
        aria-label="${row.expanded ? 'Collapse' : 'Show'} pages">${glyph(row.expanded ? 'down' : 'right', 14)}</button>`
    : ''
  const note = [row.out, row.parent ? '' : ago(row.time, true)].filter(Boolean).join(' · ')
  return `<div class="identity">
    <span class="entry-icon">${icon}${badge}</span>${caret}
    <div class="entry-text"><span class="entry-name truncate" title="${esc(row.name)}">${esc(row.name)}</span>
    <small class="truncate">${esc(note)}</small></div>
  </div>`
}
function editCell(row) {
  return `<td colspan="4"><div class="entry-edit">
    <button class="entry-icon" data-action="icon" aria-label="Change icon" title="Change icon">${img(iconOf(row), 23)}</button>
    <input class="field" aria-label="Name" maxlength="120" autocomplete="off" value="${esc(row.name)}">
    ${iconButton('save', 'Save name', 'check')}${iconButton('cancel', 'Cancel rename', 'close')}
  </div></td>`
}

// Rows retain their identity across sorting and page edits, including during the undo interval.
export function showLibrary(editor) {
  let entries, visible, selected, editing, sort, compact
  let unavailable = false
  const deleted = new Map()
  const elements = new Map()
  const rows = new WeakMap()
  const livePages = (book) => book.children.filter((row) => !deleted.has(row))
  const entryOf = (row) => row.parent || row
  const rowAt = (target) => rows.get(target?.closest('tr'))
  const current = (row) => editor.read(entryOf(row).id)
  let statusTimer
  function status(message) {
    clearTimeout(statusTimer)
    const box = $('#libraryStatus')
    box.textContent = message
    box.hidden = !message
    if (message) statusTimer = setTimeout(() => (box.hidden = true), 3600)
  }
  function guard(fn) {
    try {
      fn()
    } catch (error) {
      status(error.name === 'QuotaExceededError' ? 'Local storage is full. Export a copy.' : error.message)
    }
  }

  // On small screens draw only the maps that scroll into view.
  const miniMaps = new IntersectionObserver((items) => {
    for (const { target, isIntersecting } of items) {
      if (!isIntersecting && target.isConnected) continue
      miniMaps.unobserve(target)
      if (!target.isConnected) continue
      const row = rowAt(target)
      try {
        mapPreview(target, row.sheet || pages(current(row).root)[0])
      } catch {
        target.replaceWith('—')
      }
    }
  }, { root: list })

  function drawRow(row) {
    const tr = elements.get(row)
    const active = row === selected
    const previousMap = tr.querySelector('.entry-icon canvas')
    if (previousMap) miniMaps.unobserve(previousMap)
    tr.className = row.parent ? 'book-page' : ''
    tr.classList.toggle('selected', active)
    tr.setAttribute('aria-selected', active)
    if (row === editing) {
      tr.innerHTML = editCell(row)
      return
    }
    const buttons = active && !editing ? actions(row) : ''
    if (compact) {
      tr.innerHTML = `<td colspan="4">${nameCell(row, !active)}
        ${active ? map + mainButtons + buttons : ''}</td>`
    } else {
      tr.innerHTML = `<td>${nameCell(row, !!row.parent)}</td>
        <td class="truncate">${esc(row.out || '')}</td>
        <td><div class="machine-counts">${machines(row)}</div></td>
        <td>${buttons || (row.parent ? '' : ago(row.time, true))}</td>`
    }
    const thumb = tr.querySelector('.entry-icon canvas')
    if (thumb) miniMaps.observe(thumb)
  }

  let previewSheet
  function drawMap() {
    const canvas = compact ? $('td > canvas') : preview.querySelector('canvas')
    if (canvas && previewSheet) mapPreview(canvas, previewSheet)
  }
  function drawPreview() {
    previewSheet = null
    preview.replaceChildren()
    if (selected) list.setAttribute('aria-activedescendant', elements.get(selected).id)
    else list.removeAttribute('aria-activedescendant')
    if (!selected || editing?.fresh) return
    try {
      previewSheet = selected.sheet || pages(current(selected).root)[0]
      if (!compact) preview.innerHTML = detail(selected)
      drawMap()
    } catch {
      preview.textContent = 'Draft unavailable.'
      status('Draft unavailable.')
    }
  }

  function reveal() {
    const tr = elements.get(selected)
    if (tr) tr.scrollIntoView({ block: 'nearest' })
    if (!editing) list.focus({ preventScroll: true })
  }
  function select(row) {
    if (!row || deleted.has(row) || editing) return
    if (row !== selected) {
      const old = selected
      selected = row
      if (old) drawRow(old)
      drawRow(row)
      drawPreview()
    }
    reveal()
  }

  function render() {
    const input = editing && $('.entry-edit input')
    const query = search.value.trim().toLowerCase()
    const byTime = (a, b) => b.time - a.time
    const order = sort.endsWith('name') ? (a, b) => byName.compare(a.name, b.name) : byTime
    const reverse = sort === '-name' || sort === 'time'
    entries.sort((a, b) => reverse ? order(b, a) : order(a, b))
    const filtered = entries.filter((entry) => entry.name.toLowerCase().includes(query))
    if (editing?.fresh) filtered.unshift(editing)
    visible = filtered.flatMap((row) => row.expanded && !deleted.has(row) ? [row, ...row.children] : [row])
    if (!visible.includes(selected) || deleted.has(selected)) selected = visible.find((row) => !deleted.has(row))
    for (const button of dialog.querySelectorAll('[data-sort]')) {
      const active = sort.endsWith(button.dataset.sort)
      button.parentNode.setAttribute('aria-sort', active ? (sort.startsWith('-') ? 'descending' : 'ascending') : 'none')
      button.disabled = !!editing
    }
    search.disabled = $('#libraryNew').disabled = $('#newFactory').disabled = !!editing
    miniMaps.disconnect()
    elements.clear()
    const fragment = document.createDocumentFragment()
    visible.forEach((row, index) => {
      const strip = deleted.get(row)
      const tr = strip?.row || document.createElement('tr')
      elements.set(row, tr)
      rows.set(tr, row)
      tr.id = 'entry-' + index
      if (!strip) drawRow(row)
      fragment.append(tr)
      if (row.parent && row === row.parent.children.at(-1)) {
        const add = document.createElement('tr')
        rows.set(add, row.parent)
        add.innerHTML = `<td colspan="4"><button data-action="add"
          ${row.parent.nested ? 'disabled title="' + esc(nestedHint) + '"' : ''}>
          ${glyph('plus', 16)}Add page</button></td>`
        fragment.append(add)
      }
    })
    tbody.replaceChildren(fragment)
    const empty = $('#libraryEmpty')
    empty.hidden = !!visible.length
    empty.querySelector('p').textContent = unavailable
      ? 'Browser storage is unavailable. You can still import and export blueprints.'
      : entries.length ? 'No matching blueprints or books.' : 'Your library is empty.'
    empty.querySelector('button').hidden = unavailable || !!entries.length
    drawPreview()
    if (editing) {
      for (const button of dialog.querySelectorAll('.library-body button:not(.entry-edit button, .deleted button)'))
        button.disabled = true
      if (input) {
        const next = $('.entry-edit input')
        next.value = input.value
        next.setSelectionRange(input.selectionStart, input.selectionEnd)
        if (chosenIcon) $('.entry-edit .entry-icon').innerHTML = img(chosenIcon, 23)
        next.focus()
      }
    } else {
      $('.library-tools [data-action=import]').disabled = false
    }
  }

  function summarize(book, doc) {
    const sheets = pages(doc.root)
    book.nested = isNested(doc.root)
    book.children ??= sheets.map(() => ({ parent: book }))
    livePages(book).forEach((row, at) => {
      Object.assign(row, store.describe(doc, at), { sheet: sheets[at], at, time: book.time, unsaved: book.unsaved })
    })
  }
  function expand(book) {
    if (!book.children) summarize(book, current(book))
    book.expanded = !book.expanded
    selected = book
    render()
    reveal()
  }
  function write(entry, doc, change) {
    Object.assign(entry, editor.write(entry.id, doc, change))
    if (entry.children) summarize(entry, doc)
  }

  function open(row) {
    if (editor.open(entryOf(row).id, row.at)) dialog.close()
  }
  function create(book) {
    search.value = ''
    beginEdit({ book, fresh: true, name: book ? 'Untitled book' : 'Untitled blueprint' })
  }
  let chosenIcon, previous
  function beginEdit(row) {
    previous = selected
    selected = editing = row
    chosenIcon = null
    render()
    reveal()
    $('.entry-edit input').select()
  }
  function finishEdit(save) {
    const row = editing
    if (save) {
      const name = $('.entry-edit input').value.trim() || 'Untitled'
      const doc = row.fresh
        ? { root: row.book ? newBook(name) : empty(name), page: 0, preferences: {} }
        : current(row)
      const subject = row.book ? doc.root.blueprint_book : pages(doc.root)[row.at ?? 0]
      subject.label = name
      if (chosenIcon) {
        const other = Array.isArray(subject.icons) ? subject.icons.filter((icon) => icon?.index > 1) : []
        subject.icons = [{ signal: { name: chosenIcon }, index: 1 }, ...other]
      }
      if (row.fresh) {
        selected = store.write(store.newId(), doc)
        entries.push(selected)
        editing = null
        if (editor.open(selected.id)) return dialog.close()
      } else {
        write(entryOf(row), doc, { rename: row.book ? null : row.at ?? 0 })
        if (!entryOf(row).name.toLowerCase().includes(search.value.trim().toLowerCase())) search.value = ''
      }
    } else selected = previous
    editing = null
    render()
    reveal()
  }
  function duplicate(row) {
    if (row.parent) return changePages(row, 'duplicate')
    const doc = current(row)
    const item = doc.root.blueprint_book || doc.root.blueprint
    item.label = row.name + ' copy'
    doc.page = 0
    selected = store.write(store.newId(), doc)
    entries.push(selected)
    render()
    reveal()
  }

  function changePages(row, action, to) {
    const book = entryOf(row)
    const doc = current(book)
    const { index, order } = editPages(doc, action, row.at, to)
    const updated = editor.write(book.id, doc, { order })
    Object.assign(book, updated)
    if (action === 'move') {
      const live = livePages(book)
      let i = 0
      book.children = book.children.map((child) => deleted.has(child) ? child : live[order[i++]])
    } else {
      const position = action === 'add' ? book.children.length : book.children.indexOf(row) + 1
      book.children.splice(position, 0, { parent: book })
    }
    summarize(book, doc)
    selected = livePages(book)[index]
    render()
    reveal()
  }
  function remove(row) {
    const book = row.parent
    if (book && (book.nested || book.pages === 1)) return
    const siblings = book ? livePages(book) : visible.filter((it) => !it.parent && !deleted.has(it))
    const i = siblings.indexOf(row)
    let saved, doc
    if (book) {
      doc = current(book)
      const { removed, order } = editPages(doc, 'delete', row.at)
      Object.assign(book, editor.write(book.id, doc, { order }))
      saved = removed
    } else {
      saved = editor.remove(row.id)
    }
    function restore() {
      if (book) {
        const currentDoc = current(book)
        const at = book.children.slice(0, book.children.indexOf(row)).filter((it) => !deleted.has(it)).length
        const { order } = editPages(currentDoc, 'restore', saved, at)
        Object.assign(book, editor.write(book.id, currentDoc, { order }))
        deleted.delete(row)
        summarize(book, currentDoc)
        book.expanded = true
      } else {
        store.restore(saved)
        Object.assign(row, saved.entry, { unsaved: false })
        deleted.delete(row)
      }
      if (editing) previous = row
      else selected = row
      if (!entryOf(row).name.toLowerCase().includes(search.value.trim().toLowerCase())) search.value = ''
      render()
      reveal()
    }
    function expire() {
      deleted.delete(row)
      const siblings = book ? book.children : entries
      siblings.splice(siblings.indexOf(row), 1)
      for (const child of row.children || []) {
        deleted.get(child)?.cancel()
        deleted.delete(child)
      }
      // Leave any active rename, selection or keyboard focus untouched.
      elements.get(row)?.remove()
      elements.delete(row)
      visible = visible.filter((it) => it !== row)
      if (!visible.length) render()
    }
    deleted.set(row, undoRow(row.name, restore, expire))
    if (book) summarize(book, doc)
    selected = siblings[i + 1] || siblings[i - 1]
    render()
    reveal()
  }

  function act(action, target) {
    const row = rowAt(target) || selected
    if (editing && !['save', 'cancel', 'icon', 'close'].includes(action)) return
    switch (action) {
      case 'close': return dialog.close()
      case 'import': return editor.import()
      case 'target':
        dialog.close()
        return editor.target()
      case 'seed':
        store.seed(true)
        entries = store.list()
        selected = entries[0]
        search.value = ''
        render()
        return reveal()
      case 'blueprint': return create(false)
      case 'book': return create(true)
      case 'expand': return expand(row)
      case 'open': return open(row)
      case 'copy':
        return editor.copy(row.parent ? { blueprint: row.sheet } : current(row).root, status)
      case 'export': return editor.export(current(row).root, status)
      case 'duplicate': return duplicate(row)
      case 'delete': return remove(row)
      case 'add': return changePages(row, 'add')
      case 'rename': return beginEdit(row)
      case 'save': return finishEdit(true)
      case 'cancel': return finishEdit(false)
      case 'icon':
        return editor.chooseItem(target, chosenIcon || iconOf(editing), (name) => {
          chosenIcon = name
          target.innerHTML = img(name, 23)
          $('.entry-edit input').focus()
        })
    }
  }
  function click(event) {
    if (event.target.closest('#itemPicker, .deleted')) return
    const button = event.target.closest('button')
    if (button?.dataset.sort) {
      const key = button.dataset.sort
      sort = sort === key ? '-' + key : sort === '-' + key ? key : key === 'time' ? '-time' : key
      try {
        store.set('sort', sort)
      } catch {}
      render()
      return
    }
    if (button) return act(button.dataset.action, button)
    const row = rowAt(event.target)
    if (!row || editing || !event.target.closest('tr[aria-selected]')) return
    if (event.detail === 2 && event.target.closest('.entry-name')) beginEdit(row)
    else select(row)
  }
  function keydown(event) {
    const { key, target } = event
    if (event.isComposing || target.closest('#itemPicker, #newMenu')) return
    if (editing) {
      if (key === 'Escape' || (key === 'Enter' && target.matches('input'))) {
        event.preventDefault()
        finishEdit(key === 'Enter')
      }
      return
    }
    if (target === search && !['ArrowDown', 'ArrowUp', 'Enter'].includes(key)) return
    if ((event.metaKey || event.ctrlKey) && key.toLowerCase() === 'z') {
      event.preventDefault()
      const latest = [...deleted.keys()].reverse().find((row) => !deleted.has(row.parent))
      return deleted.get(latest)?.undo()
    }
    if (!selected) return
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      event.preventDefault()
      const step = key === 'ArrowDown' ? 1 : -1
      if (event.altKey) {
        if (!selected.parent || selected.parent.nested) return
        const next = selected.at + step
        if (next >= 0 && next < selected.parent.pages) changePages(selected, 'move', next)
      } else {
        const rows = visible.filter((row) => !deleted.has(row))
        select(rows[rows.indexOf(selected) + step] || selected)
      }
    } else if (key === 'ArrowRight' && selected.book && !selected.expanded) expand(selected)
    else if (key === 'ArrowLeft' && (selected.parent || selected.expanded)) expand(entryOf(selected))
    else if (key === 'Enter' && !target.closest('button')) {
      event.preventDefault()
      open(selected)
    } else if (key === 'F2') {
      event.preventDefault()
      beginEdit(selected)
    } else if (key === 'Delete' || key === 'Backspace') {
      event.preventDefault()
      remove(selected)
    }
  }

  tbody.onpointerdown = (event) => {
    const handle = event.target.closest('[data-action="move"]:enabled')
    if (!handle || event.button !== 0) return
    const row = rowAt(handle)
    handle.setPointerCapture(event.pointerId)
    let destination, scrollFrame
    function clear() {
      cancelAnimationFrame(scrollFrame)
      elements.get(destination)?.classList.remove('drop-before', 'drop-after')
      destination = null
    }
    const bounds = list.getBoundingClientRect()
    const top = bounds.top + $('thead').offsetHeight
    function drag(e) {
      clear()
      if (!handle.isConnected || !dialog.open) return
      // Continue through long books without releasing the grip.
      const y = Math.max(top + 2, Math.min(bounds.bottom - 3, e.clientY))
      const direction = y < top + 18 ? -1 : y > bounds.bottom - 18 ? 1 : 0
      if (direction) {
        const before = list.scrollTop
        list.scrollTop += direction * 6
        if (list.scrollTop !== before) scrollFrame = requestAnimationFrame(() => drag(e))
      }
      const over = rowAt(document.elementFromPoint(e.clientX, y))
      if (over === row || over?.parent !== row.parent || deleted.has(over)) return
      destination = over
      elements.get(over).classList.add(over.at < row.at ? 'drop-before' : 'drop-after')
    }
    handle.onpointermove = drag
    handle.onlostpointercapture = () => {
      clear()
      handle.onpointermove = handle.onpointerup = null
    }
    handle.onpointerup = () => {
      cancelAnimationFrame(scrollFrame)
      if (destination) guard(() => changePages(row, 'move', destination.at))
    }
  }
  menu.onbeforetoggle = (event) => {
    if (event.newState !== 'open') return
    const anchor = $('#libraryNew').getBoundingClientRect()
    menu.style.left = Math.max(8, anchor.right - 250) + 'px'
    menu.style.top = anchor.bottom + 5 + 'px'
  }
  menu.querySelector('[data-action="blueprint"] i').innerHTML = img('blueprint', 22)
  menu.querySelector('[data-action="book"] i').innerHTML = img('blueprint-book', 22)
  search.value = ''
  search.oninput = () => {
    render()
    elements.get(selected)?.scrollIntoView({ block: 'nearest' })
  }
  dialog.onclick = (event) => guard(() => click(event))
  dialog.onkeydown = (event) => guard(() => keydown(event))
  dialog.oncancel = (event) => {
    if (editing) {
      event.preventDefault()
      finishEdit(false)
    }
  }
  const layout = $('.library-body')
  const resize = new ResizeObserver(() => {
    if (!dialog.open) return
    const small = layout.clientWidth < 641
    if (small === compact) return drawMap()
    compact = small
    render()
  })
  dialog.onclose = () => {
    clearTimeout(statusTimer)
    for (const item of deleted.values()) item.cancel()
    deleted.clear()
    resize.disconnect()
    miniMaps.disconnect()
    tbody.replaceChildren()
    preview.replaceChildren()
    dialog.onclick = dialog.onkeydown = dialog.oncancel = dialog.onclose = null
    menu.onbeforetoggle = search.oninput = tbody.onpointerdown = null
    editor.closed()
  }
  $('#libraryStatus').hidden = true
  entries = []
  sort = '-time'
  try {
    entries = store.list(true)
    const saved = store.get('sort')
    if (['-time', 'time', 'name', '-name'].includes(saved)) sort = saved
  } catch {
    unavailable = true
  }
  for (const button of menu.querySelectorAll('[data-action=blueprint], [data-action=book]'))
    button.disabled = unavailable
  const active = entries.find((row) => row.id === editor.currentId)
  if (active && editor.unsaved) Object.assign(active, store.describe(current(active)), { unsaved: true })
  selected = active || entries[0]
  if (editor.home) {
    editor.home.append(dialog)
    dialog.show()
  } else {
    document.body.append(dialog)
    dialog.showModal()
  }
  compact = layout.clientWidth < 641
  render()
  resize.observe(layout)
  reveal()
  if (editor.message) status(editor.message)
}

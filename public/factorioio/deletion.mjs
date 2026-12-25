import { glyph } from './icons.mjs'

// A delete has already been saved. Only this window holds the data needed to undo it.
export function undoRow(name, restore, expire) {
  const row = document.createElement('tr')
  row.innerHTML = `<td colspan="4"><div class="deleted" role="status">
    ${glyph('trash', 16)}<span class="truncate"></span>
    <button class="outline">${glyph('undo', 15)}Undo</button><i></i>
  </div></td>`
  const strip = row.querySelector('.deleted')
  const text = strip.querySelector('span')
  text.textContent = 'Deleted “' + name + '”'
  const button = strip.querySelector('button')
  const remaining = strip.querySelector('i').animate(
    [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }],
    { duration: 8000, fill: 'forwards' },
  )
  remaining.onfinish = expire
  let hover = false, failed = false
  function sync() {
    if (failed || hover || document.activeElement === button) remaining.pause()
    else remaining.play()
  }
  function cancel() {
    remaining.onfinish = null
    remaining.cancel()
  }
  function undo() {
    try {
      restore()
      cancel()
    } catch {
      failed = true
      sync()
      text.className = 'danger'
      text.textContent = 'Could not restore. Local storage is full.'
    }
  }
  strip.onpointerenter = (event) => {
    hover = event.pointerType !== 'touch'
    sync()
  }
  strip.onpointerleave = () => {
    hover = false
    sync()
  }
  button.onfocus = button.onblur = sync
  button.onclick = undo
  return { row, undo, cancel }
}

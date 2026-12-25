import { imageURL, buildingURL } from './inventory.mjs'

export const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )

// Icons stay on their original host. Share one decoded image between all matching canvas tiles.
const images = new Map()
export const armColor = (n) =>
  ({
    'fast-inserter': '#50b7fc',
    'long-handed-inserter': '#ff655f',
    'bulk-inserter': '#75de80',
  })[n] || '#ffb343'
export const tier = (n) =>
  n.startsWith('fast-')
    ? '#ff655f'
    : n.startsWith('express-')
      ? '#50b7fc'
      : n.startsWith('turbo-')
        ? '#75de80'
        : '#ffb343'

export const shortName = (name) =>
  String(name || '')
    .replace(/[^a-z0-9-]/gi, '')
    .split('-')
    .map((s) => s[0])
    .join('')
    .slice(0, 3)
    .toUpperCase()
export function itemIcon(name, size = 26) {
  const url = imageURL(name)
  const fallback = '<span class="item initials" aria-hidden="true">' + shortName(name) + '</span>'
  if (!url) return fallback
  return (
    '<img class="item" draggable="false" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="' +
    size +
    '" height="' +
    size +
    '" data-short="' +
    shortName(name) +
    '" src="' +
    url +
    '">'
  )
}

document.addEventListener(
  'error',
  (e) => {
    const img = e.target
    if (img.tagName !== 'IMG' || !img.hasAttribute('data-short')) return
    const text = document.createElement('span')
    text.className = 'item initials'
    text.setAttribute('aria-hidden', 'true')
    text.textContent = img.dataset.short
    img.replaceWith(text)
  },
  true,
)

export function artwork(name, ready, building = false) {
  const url = building ? buildingURL(name) : imageURL(name)
  if (!url) return null
  let img = images.get(url)
  if (!img) {
    img = new Image()
    images.set(url, img)
    img.referrerPolicy = 'no-referrer'
    img.decoding = 'async'
    img.onload = ready
    img.onerror = ready
    img.src = url
  }
  return img.complete && img.naturalWidth ? img : null
}

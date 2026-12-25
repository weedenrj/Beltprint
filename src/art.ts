import { buildingURL, imageURL } from '../shared/catalog'

export const armColor = (name: string) =>
  ({
    'fast-inserter': '#50b7fc',
    'long-handed-inserter': '#ff655f',
    'bulk-inserter': '#75de80',
  })[name] || '#ffb343'
export const tierColor = (name: string) =>
  name.startsWith('fast-')
    ? '#ff655f'
    : name.startsWith('express-')
      ? '#50b7fc'
      : name.startsWith('turbo-')
        ? '#75de80'
        : '#ffb343'

// Stands in for an icon that is missing or still loading.
export const initials = (name = '') =>
  name
    .replace(/[^a-z0-9-]/gi, '')
    .split('-')
    .map((s) => s[0])
    .join('')
    .slice(0, 3)
    .toUpperCase()

// Factorio's icons stay on the official wiki. All canvases share one decoded image of each.
const images = new Map<string, HTMLImageElement>()
const waiting = new Set<() => void>()
export function onArtwork(ready: () => void) {
  waiting.add(ready)
  return () => void waiting.delete(ready)
}
export function artwork(name: string, building = false) {
  const url = building ? buildingURL(name) : imageURL(name)
  if (!url) return null
  let img = images.get(url)
  if (!img) {
    img = new Image()
    images.set(url, img)
    img.referrerPolicy = 'no-referrer'
    img.decoding = 'async'
    img.onload = img.onerror = () => waiting.forEach((ready) => ready())
    img.src = url
  }
  return img.complete && img.naturalWidth ? img : null
}

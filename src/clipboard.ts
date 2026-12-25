import { encode, pages } from '../shared/blueprint'
import type { Root } from '../shared/types'
import { notify } from './ui'

// Safari only allows a copy that starts inside the click, so hand it the text as a promise.
export async function copyText(text: string | Promise<string>) {
  if (navigator.clipboard?.write && window.ClipboardItem) {
    const blob = Promise.resolve(text).then((value) => new Blob([value], { type: 'text/plain' }))
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })])
  } else await navigator.clipboard.writeText(await text)
}

export async function copyDesign(root: Root, blocked: () => void) {
  try {
    await copyText(encode(root))
    const count = pages(root).length
    const what = root.blueprint_book
      ? `Book copied · ${count} page${count === 1 ? '' : 's'}`
      : 'Blueprint copied'
    notify(what + '. Paste it into Import string in Factorio.')
    return true
  } catch {
    blocked()
    return false
  }
}

export function download(name: string, text: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
  link.download = name.replace(/[^a-zA-Z0-9_-]+/g, '-') + '.txt'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 5000)
}

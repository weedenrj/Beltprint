// Keeps a design in step with the server, including edits an agent makes while it is open.
import type { Change, Design, Entry, Saved } from '../../shared/api'
import { decode, encode } from '../../shared/blueprint'
import type { Preferences, Root } from '../../shared/types'
import { api, ApiError } from '../api'

export type SaveState = 'new' | 'saved' | 'saving' | 'failed' | 'conflict' | 'deleted'

export class Saving {
  entry: Entry | null
  state: SaveState
  problem = ''
  #waiting = false
  #timer?: ReturnType<typeof setTimeout>
  #busy: Promise<void> | null = null
  #newest = 0
  #read: () => { root: Root; preferences: Preferences }
  #changed: (copied: boolean) => void
  #adopt: (root: Root, preferences: Preferences) => void

  constructor(
    entry: Entry | null,
    read: () => { root: Root; preferences: Preferences },
    changed: (copied: boolean) => void,
    adopt: (root: Root, preferences: Preferences) => void,
  ) {
    this.entry = entry
    this.state = entry ? 'saved' : 'new'
    this.#read = read
    this.#changed = changed
    this.#adopt = adopt
  }

  get unsaved() {
    return this.#waiting || !!this.#busy
  }
  touch() {
    this.#waiting = true
    if (this.state === 'conflict' || this.state === 'deleted') return
    this.#show('saving')
    this.#later(350)
  }
  // True once everything is stored.
  async flush() {
    clearTimeout(this.#timer)
    do await (this.#busy ?? this.#send())
    while (this.unsaved && this.state === 'saving')
    return !this.unsaved
  }
  // Share settings travel on their own, after any pending edit.
  async share(shared: boolean) {
    if (!(await this.flush()) || !this.entry) return false
    await this.#run(Promise.resolve({ shared }))
    return this.state === 'saved'
  }

  #later(delay: number) {
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => void this.#send(), delay)
  }
  #show(state: SaveState, problem = '', copied = false) {
    this.state = state
    this.problem = problem
    this.#changed(copied)
  }
  #send() {
    if (this.#busy) return this.#busy
    if (!this.#waiting || this.state === 'conflict' || this.state === 'deleted') return null
    this.#waiting = false
    // Copy both before anything waits, so later edits go into the next save.
    const { root, preferences } = this.#read()
    const copy = structuredClone(preferences)
    return this.#run(encode(root).then((string) => ({ string, preferences: copy })))
  }
  #run(content: Promise<Partial<Saved>>) {
    this.#busy = content
      .then((content) => this.#store(content))
      .finally(() => {
        this.#busy = null
        if (this.#waiting && this.state === 'saving') this.#later(350)
        else if (!this.#waiting) this.#catchUp()
      })
    return this.#busy
  }
  async #store(content: Partial<Saved>) {
    const { entry } = this
    try {
      // Changing someone else's design starts your own copy.
      this.entry = entry?.mine
        ? await api.save(entry.id, { ...content, revision: entry.revision })
        : await api.create(content as Saved)
      this.#show(this.#waiting ? 'saving' : 'saved', '', !!entry && !entry.mine)
    } catch (error) {
      const { status, message } = error as ApiError
      if (content.string) this.#waiting = true
      if (status === 409 && entry?.mine) return this.#show('conflict')
      if (status === 404) return this.#show('deleted')
      this.#show('failed', message)
      // A dropped connection fixes itself. A refused design does not.
      if (!status || status === 429 || status >= 500) this.#later(5000)
    }
  }

  // Follow this design until the editor closes.
  watch() {
    let source: EventSource | undefined
    const connect = (id?: string) => {
      source?.close()
      source = undefined
      if (!id) return
      source = new EventSource('/api/events?design=' + id)
      source.onmessage = ({ data }) => {
        const change = JSON.parse(data) as Change
        if (change.id !== this.entry?.id) return
        if (change.deleted) return this.#show('deleted')
        this.#newest = Math.max(this.#newest, change.revision)
        this.#catchUp()
      }
      // Anything may have changed while the connection was down.
      source.onopen = () => void this.#check()
    }
    let id = this.entry?.id
    connect(id)
    return {
      refresh: () => {
        if (this.entry?.id !== id) connect((id = this.entry?.id))
      },
      stop: () => source?.close(),
    }
  }
  #latest = (): Promise<Design | null> => api.read(this.entry!.id).catch(() => null)
  async #check() {
    if (!this.entry || this.unsaved) return
    const design = await this.#latest()
    if (design) this.#newest = Math.max(this.#newest, design.revision)
    this.#catchUp()
  }
  #catchUp() {
    if (!this.entry || this.unsaved || this.#newest <= this.entry.revision) return
    void this.takeTheirs()
  }

  async takeTheirs() {
    const design = await this.#latest()
    if (!design || design.revision === this.entry!.revision) return
    // Read it completely first. Then nothing can change between the check and the swap.
    const root = await decode(design.string)
    if (this.unsaved && this.state !== 'conflict') return
    this.#waiting = false
    this.entry = design
    this.#adopt(root, design.preferences)
    this.#show(this.#waiting ? 'saving' : 'saved')
  }
  async keepMine() {
    if (this.state === 'deleted') this.entry = null
    else {
      const design = await this.#latest()
      if (!design) return
      this.entry = design
    }
    this.#waiting = true
    this.#show('saving')
    await this.flush()
  }
}

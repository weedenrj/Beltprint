// What the server sends to the page.
import type { Summary } from './describe'
import type { Preferences } from './types'

export type Entry = Summary & {
  id: string
  mine: boolean
  shared: boolean
  revision: number
  updated: number
}
export type Design = Entry & { string: string; preferences: Preferences }
export type Listing = { yours: Entry[]; shared: Entry[] }
export type Saved = {
  string: string
  preferences?: Preferences
  shared?: boolean
  revision?: number
}
export type Change = { id: string; revision: number; deleted?: boolean }
export type Access = { mcp: string; link: string }
export type ToolInfo = {
  name: string
  title: string
  description: string
  inputSchema: object
  readOnly: boolean
}

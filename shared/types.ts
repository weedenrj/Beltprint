// Factorio's own blueprint format. Unknown fields are kept so imports survive a round trip.
export type Point = { x: number; y: number }
export type Rect = Point & { w: number; h: number }
export type Amounts = Record<string, number>

export type Entity = {
  entity_number: number
  name: string
  position: Point
  direction?: number
  orientation?: number
  recipe?: string
  type?: string
  mirror?: boolean
  use_filters?: boolean
  filter_mode?: string
  filters?: { index: number; name: string }[]
  [key: string]: unknown
}
export type Tile = { name: string; position: Point }
export type Icon = { index: number; signal: { type?: string; name: string } }
export type Blueprint = {
  item?: string
  label?: string
  description?: string
  version?: number
  icons?: Icon[]
  entities?: Entity[]
  tiles?: Tile[]
  // [first entity, connector, second entity, connector]
  wires?: number[][]
  [key: string]: unknown
}
export type BookEntry = {
  index?: number
  blueprint?: Blueprint
  blueprint_book?: Book
  [key: string]: unknown
}
export type Book = {
  item?: string
  label?: string
  description?: string
  version?: number
  icons?: Icon[]
  active_index?: number
  blueprints: BookEntry[]
  [key: string]: unknown
}
export type Root = { blueprint?: Blueprint; blueprint_book?: Book; [key: string]: unknown }

// Targets and assumed supplies. They stay in Beltprint and never enter the game string.
export type PageSettings = {
  smelting?: string
  resource?: string
  fieldYield?: number
  miningLevel?: number
  crude?: boolean
  oilMode?: string
  [slot: string]: unknown
}
export type Preferences = {
  goals?: Record<number, string>
  patch?: boolean
  [page: string]: unknown
}
export type Document = { root: Root; page: number; preferences: Preferences }

// Game data
export type Port = {
  x: number
  y: number
  direction: number
  flow: string
  slot?: number
  fluid?: string
  underground?: number
}
export type Part = {
  kind: string
  group: string
  size: number[]
  mirror?: boolean
  item?: string
  count?: number
  grid?: number
  directions?: number
  vehicle?: boolean
  trainSpacing?: number
  wireReach?: number
  power?: number
  speed?: number
  categories?: string[]
  fixed?: string
  requiresFluidRecipe?: boolean
  slots?: number
  mining?: number
  resources?: string[]
  lab?: number
  boiler?: { inputs: Amounts; outputs: Amounts; temperature: number }
  usage?: number
  volume?: number
  fuelCycle?: { seconds: number; inputs: Amounts; outputs: Amounts }
  rocketParts?: number
  throughput?: number
  pumping?: number
  ports?: Port[]
}
export type Recipe = {
  category: string
  seconds: number
  inputs: Amounts
  outputs: Amounts
  inlets?: (string | null)[]
  outlets?: (string | null)[]
  average?: boolean
  unlock?: string
}

// Enough of an entity to know which tiles it covers.
export type Placed = Pick<Entity, 'name' | 'position' | 'direction' | 'orientation'>
// Material labels drawn beside the edge of a layout.
export type Badge = Point & {
  id?: string | string[]
  dx: number
  dy: number
  output: boolean
  scale: number
  port?: boolean
}

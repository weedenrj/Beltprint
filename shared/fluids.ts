import { parts, recipes } from './data'
import type { Badge, Entity, Point } from './types'

export type FluidPort = Point & {
  dx: number
  dy: number
  id?: string
  output: boolean
  direction: number
  flow: string
  underground?: number
}
type Node = { e: Entity; id?: string; links: Node[]; paired?: boolean; seen?: boolean }

const directions = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
]

// Pipe connections are offsets from the machine's center in its north orientation.
// Mirror first, then rotate both the tile and its outward normal.
export function fluidPorts(
  e: Pick<Entity, 'name' | 'position'> & {
    recipe?: string | null
    direction?: number
    mirror?: boolean
  },
) {
  const part = parts.get(e.name)
  const ports = part?.ports
  if (!ports) return []
  const r = recipes.get(e.recipe ?? '')
  const turns = Math.floor((e.direction || 0) / 4)
  const result: FluidPort[] = []
  for (const p of ports) {
    const output = p.flow === 'output'
    let id = p.fluid
    if (p.slot != null && r) {
      const slots = output ? r.outlets : r.inlets
      // A single unconstrained fluid can use either side of a chemical plant.
      // A recipe with an explicit fluidbox_index has gaps for its disabled ports.
      id = slots?.[slots.length === 1 ? 0 : p.slot] ?? undefined
      if (!id) continue
    }
    if (p.slot != null && !r && part.requiresFluidRecipe) continue
    let x = e.mirror ? -p.x : p.x,
      y = p.y
    for (let t = 0; t < turns; t++) [x, y] = [-y, x]
    const q = (((e.mirror ? -1 : 1) * p.direction) / 4 + turns + 4) % 4
    const [dx, dy] = directions[q]
    result.push({
      x: e.position.x + x,
      y: e.position.y + y,
      dx,
      dy,
      id,
      output,
      direction: q * 4,
      flow: p.flow,
      underground: p.underground,
    })
  }
  return result
}

// Walk connected fluid boxes, keeping separate inputs and outputs on the
// same machine independent. An open end can be an intentional external feed.
export function fluidNetwork(entities?: Entity[]) {
  const labels: Badge[] = [],
    tunnels: [FluidPort, FluidPort][] = [],
    nodes: Node[] = []
  const exposed = new Map<string, Node>(),
    underground = new Map<string, { node: Node; p: FluidPort }>()
  const fluidOf = new Map<Entity, string>(),
    mixed = new Set<string>(),
    conflicts = new Set<Entity>()
  const key = (p: FluidPort, distance = 0) =>
    [
      p.x + p.dx * distance,
      p.y + p.dy * distance,
      distance ? (p.direction + 8) % 16 : p.direction,
    ].join(',')
  const link = (a: Node, b: Node) => {
    a.links.push(b)
    b.links.push(a)
  }
  for (const e of entities || []) {
    if (!parts.get(e.name)?.ports) continue
    const boxes = new Map<string | FluidPort, Node>()
    for (const p of fluidPorts(e)) {
      if (p.id && p.flow !== 'input-output') labels.push({ ...p, port: true, scale: 0.55 })
      const box = p.id ? p.flow + p.id : p.flow === 'input-output' || e.name === 'pump' ? 'pipe' : p
      let node = boxes.get(box)
      if (!node) {
        node = { e, id: p.id, links: [] }
        boxes.set(box, node)
        nodes.push(node)
      }
      if (p.underground) underground.set(key(p), { node, p })
      else {
        const neighbor = exposed.get(key(p, 1))
        if (neighbor) link(node, neighbor)
        exposed.set(key(p), node)
      }
    }
  }
  for (const { node, p } of underground.values()) {
    if (node.paired) continue
    for (let d = 1; d <= p.underground! + 1; d++) {
      const other = underground.get(key(p, d))
      if (!other) continue
      if (!other.node.paired) {
        node.paired = other.node.paired = true
        link(node, other.node)
        tunnels.push([p, other.p])
      }
      break
    }
  }
  for (const node of nodes) {
    if (node.seen) continue
    const group = new Set([node]),
      ids = new Set<string>()
    for (const n of group) {
      n.seen = true
      if (n.id) ids.add(n.id)
      for (const other of n.links) group.add(other)
    }
    if (ids.size > 1) {
      for (const id of ids) mixed.add(id)
      for (const n of group) conflicts.add(n.e)
    } else if (ids.size) {
      const [id] = ids
      for (const n of group) if (!n.id) fluidOf.set(n.e, id)
    }
  }
  return { labels, tunnels, mixed, conflicts, fluidOf }
}

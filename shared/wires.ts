// Power poles join the nearest pole of every network they can reach.
import { parts } from './data'
import type { Blueprint, Entity } from './types'

export const wireReach = (name: string) => parts.get(name)?.wireReach || 0
const distance = (a: Entity, b: Entity) =>
  Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y)

// Groups poles by the copper wires between them.
export function networks(bp: Blueprint) {
  const parent = new Map<number, number>()
  for (const e of bp.entities || [])
    if (wireReach(e.name)) parent.set(e.entity_number, e.entity_number)
  const find = (id: number): number => {
    const up = parent.get(id)
    if (up == null || up === id) return id
    const top = find(up)
    parent.set(id, top)
    return top
  }
  const join = (a: number, b: number) => parent.set(find(a), find(b))
  for (const [a, from, b, to] of bp.wires || [])
    if (from === 5 && to === 5 && parent.has(a) && parent.has(b)) join(a, b)
  return { find, join, count: () => new Set([...parent.keys()].map(find)).size }
}

export function wirePole(bp: Blueprint, pole: Entity) {
  const reach = wireReach(pole.name)
  if (!reach) return
  const { find, join } = networks(bp)
  const near = (bp.entities || [])
    .filter((e) => e !== pole && distance(e, pole) <= Math.min(wireReach(e.name), reach))
    .sort((a, b) => distance(a, pole) - distance(b, pole))
  for (const other of near) {
    if (find(other.entity_number) === find(pole.entity_number)) continue
    ;(bp.wires ??= []).push([other.entity_number, 5, pole.entity_number, 5])
    join(other.entity_number, pole.entity_number)
  }
}

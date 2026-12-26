// Power poles join the nearest pole of every network they can reach.
import { parts } from './data'
import type { Blueprint, Entity, Point } from './types'

export const wireReach = (name: string) => parts.get(name)?.wireReach || 0

// Groups poles by the copper wires between them.
export function networks(bp: Blueprint) {
  const parent = new Map<number, number>()
  for (const e of bp.entities || [])
    if (wireReach(e.name)) parent.set(e.entity_number, e.entity_number)
  const find = (id: number) => {
    for (let up = parent.get(id); up != null && up !== id; up = parent.get(id)) {
      parent.set(id, parent.get(up) ?? up)
      id = up
    }
    return id
  }
  const join = (a: number, b: number) => parent.set(find(a), find(b))
  for (const [a, from, b, to] of bp.wires || [])
    if (from === 5 && to === 5 && parent.has(a) && parent.has(b)) join(a, b)
  return { find, join, count: () => new Set([...parent.keys()].map(find)).size }
}

// Finds the poles around a spot without looking at every one on the page.
export function poleMap(entities: Entity[] = []) {
  const bins = new Map<string, Entity[]>()
  const bin = (n: number) => Math.floor(n / 8)
  function add(e: Entity) {
    if (!wireReach(e.name)) return
    const key = bin(e.position.x) + ',' + bin(e.position.y)
    const here = bins.get(key)
    if (!here) bins.set(key, [e])
    // No more than 64 fit side by side. A fake blueprint can pile up thousands.
    else if (here.length < 64) here.push(e)
  }
  entities.forEach(add)
  function near({ x, y }: Point, reach: number) {
    const found: Entity[] = []
    for (let i = bin(x - reach); i <= bin(x + reach); i++)
      for (let j = bin(y - reach); j <= bin(y + reach); j++)
        found.push(...(bins.get(i + ',' + j) ?? []))
    return found
  }
  return { add, near }
}

// Wires poles one at a time to the ones already there.
export function wiring(bp: Blueprint) {
  const { find, join } = networks(bp)
  const poles = poleMap(bp.entities)
  return (pole: Entity) => {
    const { name, position, entity_number: id } = pole
    const reach = wireReach(name)
    const nearest = new Map<number, { to: number; away: number }>()
    for (const other of poles.near(position, reach)) {
      const away = Math.hypot(other.position.x - position.x, other.position.y - position.y)
      if (away > Math.min(wireReach(other.name), reach)) continue
      const network = find(other.entity_number)
      if (away < (nearest.get(network)?.away ?? Infinity))
        nearest.set(network, { to: other.entity_number, away })
    }
    nearest.delete(find(id))
    for (const { to } of [...nearest.values()].sort((a, b) => a.away - b.away)) {
      ;(bp.wires ??= []).push([to, 5, id, 5])
      join(to, id)
    }
    poles.add(pole)
  }
}
export function wirePole(bp: Blueprint, pole: Entity) {
  if (wireReach(pole.name)) wiring(bp)(pole)
}

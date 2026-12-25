// Crafting, mining and steam have the same planner interface. The blueprint only
// stores a recipe for machines that let the player select one in the game.
import { launches, parts, recipes, resources } from './data'
import type { Amounts, Blueprint, Entity, PageSettings } from './types'

type Definition = {
  category?: string
  seconds: number
  inputs: Amounts
  outputs: Amounts
  inlets?: (string | null)[]
  outlets?: (string | null)[]
  average?: boolean
  unlock?: string
  payload?: string
}
export type Process = Definition & {
  id: string
  // Recycled catalysts a fresh line needs before it can run.
  seed: Amounts
  // Crafting speed by machine name
  machines: Map<string, number>
  machine: string
  recipe: string | null
}
export type Stage = { process: Process; speed: number; count: number }
export type Target = { item?: string; via?: string }

export const processes = new Map<string, Process>()
export const sources = new Map<string, string[]>()
const preferred = new Map([
  ['petroleum-gas', 'basic-oil-processing'],
  ['light-oil', 'advanced-oil-processing'],
  ['heavy-oil', 'advanced-oil-processing'],
  ['solid-fuel', 'solid-fuel-from-light-oil'],
  ['uranium-235', 'uranium-processing'],
  ['uranium-238', 'uranium-processing'],
  ['steam', 'steam-from-boiler'],
])

function register(id: string, data: Definition, machines: Map<string, number>) {
  // Count recycled catalysts once. A fresh line still needs the starting charge.
  const inputs = { ...data.inputs },
    outputs = { ...data.outputs },
    seed: Amounts = {}
  for (const item of Object.keys(inputs)) {
    const returned = Math.min(inputs[item], outputs[item] || 0)
    if (!returned) continue
    seed[item] = returned
    if (!(inputs[item] -= returned)) delete inputs[item]
    if (!(outputs[item] -= returned)) delete outputs[item]
  }
  const machine =
    ['assembling-machine-2', 'electric-furnace', 'electric-mining-drill'].find((name) =>
      machines.has(name),
    ) || machines.keys().next().value
  if (!machine) throw Error('Missing machine for ' + id)
  const recipe = parts.get(machine)!.kind === 'assembling-machine' ? id : null
  processes.set(id, { ...data, id, inputs, outputs, seed, machines, machine, recipe })
  for (const item of Object.keys(outputs)) {
    if (!sources.has(item)) sources.set(item, [])
    const ids = sources.get(item)!
    if ((preferred.get(item) || item) === id) ids.unshift(id)
    else ids.push(id)
  }
}

for (const [id, data] of recipes) {
  const machines = new Map<string, number>()
  for (const [name, p] of parts)
    if (p.categories?.includes(data.category) && (!p.fixed || p.fixed === id))
      machines.set(name, p.speed!)
  register(id, data, machines)
}
for (const [id, data] of resources) {
  const machines = new Map<string, number>()
  for (const [name, p] of parts)
    if (p.resources?.includes(data.category) && (!Object.keys(data.inputs).length || p.ports))
      machines.set(name, p.mining!)
  register(id, data, machines)
}
const automatic = new Map<string, string>()
for (const [name, p] of parts) {
  if (p.fixed) automatic.set(name, p.fixed)
  if (p.fuelCycle) {
    const [id] = Object.keys(p.fuelCycle.outputs)
    register(id, p.fuelCycle, new Map([[name, 1]]))
    automatic.set(name, id)
  }
  if (p.rocketParts) {
    const part = recipes.get(p.fixed!)!
    // In the base game the next rocket can start while the previous one is launching.
    for (const [payload, outputs] of launches) {
      const inputs: Amounts = { [payload]: 1 }
      for (const [item, n] of Object.entries(part.inputs)) inputs[item] = n * p.rocketParts
      register(
        'launch-' + payload,
        {
          seconds: part.seconds * p.rocketParts,
          inputs,
          outputs,
          payload,
          unlock: recipes.get(payload)?.unlock,
        },
        new Map([[name, p.speed!]]),
      )
    }
  }
  if (p.resources?.includes('basic-fluid')) automatic.set(name, 'crude-oil')
  if (p.boiler || p.kind === 'offshore-pump') {
    const id = p.boiler ? 'steam-from-' + name : 'water'
    const rates = p.boiler || { inputs: {}, outputs: { water: p.pumping! } }
    register(id, { ...rates, seconds: 1 }, new Map([[name, 1]]))
    automatic.set(name, id)
  }
}

export function running(
  entity: Pick<Entity, 'name' | 'recipe'>,
  target?: Target | null,
  settings: PageSettings = {},
) {
  const { name, recipe } = entity
  const goal = processes.get(target?.via || sources.get(target?.item ?? '')?.[0] || '')
  // Furnaces and drills pick a material on site. A target or an explicit
  // page setting supplies this information without altering the game string.
  const selected = parts.get(name)?.kind === 'furnace' ? settings.smelting : settings.resource
  const id =
    goal?.payload && goal.machines.has(name)
      ? goal.id
      : recipe || automatic.get(name) || (goal?.machines.has(name) ? goal.id : selected)
  const p = processes.get(id ?? '')
  return p?.machines.has(name) && (!p.recipe || p.recipe === recipe) ? p : null
}

// Work in crafts/s, then balance shared materials. Assumes the player routes
// intermediate products between machines, with external feed only for imports.
export function stagesFor(bp: Blueprint, target?: Target | null, settings?: PageSettings) {
  const stages = new Map<string, Stage>()
  for (const e of bp.entities || []) {
    const p = running(e, target, settings)
    if (!p) continue
    const stage = stages.get(p.id) || { process: p, speed: 0, count: 0 }
    stage.count++
    stage.speed += p.machines.get(e.name)! / p.seconds
    stages.set(p.id, stage)
  }
  return stages
}

export function balance(
  stages: Pick<Stage, 'process' | 'speed'>[],
  supply = new Map<string, number>(),
) {
  const rates = stages.map((s) => s.speed)
  const limits = new Set<string>()
  const totals = (side: 'inputs' | 'outputs') => {
    const sums = new Map<string, number>()
    stages.forEach(({ process }, i) => {
      for (const [id, n] of Object.entries(process[side]))
        sums.set(id, (sums.get(id) || 0) + n * rates[i])
    })
    return sums
  }
  // Reduce the most constrained consumers first. Sharing a scarce input
  // proportionally makes the result independent of entity order.
  for (let pass = 0; pass <= stages.length * 2; pass++) {
    const made = totals('outputs'),
      used = totals('inputs')
    const factors = new Map<string, number>()
    for (const [id, demand] of used) {
      const available = made.get(id) ?? supply.get(id) ?? Infinity
      if (demand > available + 1e-9) factors.set(id, available / demand)
    }
    if (!factors.size) return { made, used, rates, limits }
    const ratio = Math.min(...factors.values())
    const short = new Set([...factors.keys()].filter((id) => factors.get(id)! <= ratio + 1e-10))
    for (const id of short) limits.add(id)
    stages.forEach(({ process }, i) => {
      if (Object.keys(process.inputs).some((id) => short.has(id))) rates[i] *= ratio
    })
  }
  // A closed loop without an external source cannot sustain a net loss.
  return { made: totals('outputs'), used: totals('inputs'), rates, limits }
}

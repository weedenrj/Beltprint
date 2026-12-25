import { fluids, parts, recipes } from './data'
import { fluidPorts } from './fluids'
import { processes, running, sources } from './processes'
import type { Amounts, Badge, Blueprint, Entity, Icon } from './types'

export type Goal = { item: string; amount: number; unit: 's' | 'min'; via?: string }
export type Flow = { item: string; rate: number }
export type Plan = Goal & {
  inputs: Flow[]
  outputs: Flow[]
  seed: Amounts
  average?: boolean
  unlock?: string
  payload?: string
  machine: string
  recipe: string | null
  via: string
  // What the placed machines make, and what one more would add
  capacity: number
  each: number
  placed: number
  needed: number
  extra: number
  // Whether a line can be laid out, and whether plain belts can feed it
  inline: boolean
  belted: boolean
}
type Put = (name: string, x: number, y: number, direction?: number, settings?: object) => number

export const minRate = 0.000001
const basic = 'assembling-machine-2'
const favorites = [
  'advanced-circuit',
  'electronic-circuit',
  'processing-unit',
  'chemical-science-pack',
  'plastic-bar',
  'copper-cable',
  'iron-gear-wheel',
  'engine-unit',
  'sulfur',
  'sulfuric-acid',
  ...fluids.keys(),
]
export const goalItems = [
  ...new Set([...favorites.filter((id) => sources.has(id)), ...[...sources.keys()].sort()]),
]

const alias: Record<string, string[]> = {
  'advanced-circuit': ['red chip', 'red circuit', 'advanced chip'],
  'electronic-circuit': ['green chip', 'green circuit', 'chip'],
  'processing-unit': ['blue chip', 'blue circuit'],
  'chemical-science-pack': ['blue science', 'blue science pack', 'chemical science'],
  'logistic-science-pack': ['green science', 'green science pack', 'logistic science'],
  'automation-science-pack': ['red science', 'red science pack', 'automation science'],
  'military-science-pack': ['military science', 'black science', 'gray science'],
  'production-science-pack': ['purple science', 'production science'],
  'utility-science-pack': ['yellow science', 'utility science'],
  'engine-unit': ['engine'],
  'electric-engine-unit': ['electric engine'],
  'copper-cable': ['cable', 'copper wire', 'wire'],
  'plastic-bar': ['plastic'],
  'iron-gear-wheel': ['gear', 'iron gear', 'gear wheel'],
  'petroleum-gas': ['gas', 'petroleum'],
  sulfur: ['sulphur'],
  'sulfuric-acid': ['acid', 'sulphuric acid'],
  'fast-transport-belt': ['red belt', 'fast belt'],
  'transport-belt': ['yellow belt', 'belt'],
  'express-transport-belt': ['blue belt', 'express belt'],
  'steel-plate': ['steel'],
  'iron-plate': ['iron'],
  'copper-plate': ['copper'],
  'assembling-machine-1': ['assembler 1'],
  'assembling-machine-2': ['assembler 2'],
  'assembling-machine-3': ['assembler 3'],
  'electric-mining-drill': ['drill', 'electric drill'],
  'stone-brick': ['brick'],
}
const names = new Map<string, string>()
for (const id of goalItems) {
  for (const word of [id.replaceAll('-', ' '), ...(alias[id] || [])]) {
    names.set(word, id)
    if (!word.endsWith('s')) names.set(word + 's', id)
  }
}
const parse = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/(?<=[a-z])[-_]/g, ' ')
    .replace(/\s+/g, ' ')
    .match(
      /^((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)\s*([a-z][a-z0-9 ]*?)(?:\s*(?:\/|\bper\b)\s*(m|min|mins|minutes?|s|sec|secs|seconds?))?$/,
    )
export function parseGoal(text: string): Goal | null {
  const [rate, via, extra] = text
    .trim()
    .toLowerCase()
    .split(/\s+via\s+/)
  if (extra != null) return null
  const match = parse(rate)
  if (!match) return null
  const item = names.get(match[2].trim()),
    amount = Number(match[1].replaceAll(',', ''))
  if (!item || amount < minRate || amount > 1e6) return null
  const goal: Goal = { item, amount, unit: match[3]?.startsWith('s') ? 's' : 'min' }
  if (via) {
    goal.via = via.replaceAll(' ', '-')
    if (!sources.get(item)!.includes(goal.via)) return null
  }
  return goal
}
export function goalText(goal?: Goal | null) {
  if (!goal || !sources.has(goal.item)) return ''
  const words = alias[goal.item]?.[0] || goal.item.replaceAll('-', ' ')
  const plural =
    goal.amount !== 1 &&
    /(?:chip|gear|engine|circuit|pack|belt|drill|pipe|plate|brick|inserter|furnace|robot|module)$/.test(
      words,
    )
  const via = goal.via && sources.get(goal.item)![0] !== goal.via ? ' via ' + goal.via : ''
  return goal.amount + ' ' + words + (plural ? 's' : '') + '/' + goal.unit + via
}
export const craftingSpeed = (name: string) => parts.get(name)?.speed || 0
export function recipeFor(id: string): [number, number, Amounts] | undefined {
  const r = recipes.get(id)
  return r?.outputs[id] ? [r.seconds, r.outputs[id], r.inputs] : undefined
}
export function planGoal(goal?: Goal | null, bp: Blueprint = {}): Plan | null {
  if (!goal || !sources.has(goal.item)) return null
  const { item, amount, unit, via = sources.get(goal.item)![0] } = goal
  const process = processes.get(via)
  if (!process || !Object.hasOwn(process.outputs, item)) return null
  const { machine, recipe, seconds: time, inputs: costs, seed, average, unlock } = process
  const seconds = unit === 's' ? 1 : 60
  const yieldCount = process.outputs[item]
  const rates = (quantities: Amounts) =>
    Object.entries(quantities).map(([id, qty]) => ({
      item: id,
      rate: (amount * qty) / yieldCount,
    }))
  const inputs = rates(costs)
  const outputs = rates(process.outputs)
  const perSpeed = (seconds * yieldCount) / time
  const speed = process.machines.get(machine)!
  const each = speed * perSpeed
  let placed = 0,
    totalSpeed = 0
  for (const e of bp.entities || []) {
    if (running(e, { via }) !== process) continue
    placed++
    totalSpeed += process.machines.get(e.name)!
  }
  const capacity = totalSpeed * perSpeed
  const needed = Math.ceil(amount / each - 1e-10)
  const extra = Math.max(0, Math.ceil((amount - capacity) / each - 1e-10))
  // One red belt per ingredient and one output lane. Leave swing-time headroom at stack size one.
  const belted =
    machine === basic &&
    !process.inlets &&
    !process.outlets &&
    inputs.length <= 3 &&
    needed <= 24 &&
    each / seconds <= (inputs.length === 3 ? 1.3 : 2) &&
    (needed * each) / seconds <= 15 &&
    Object.entries(costs).every(([id, n], i) => {
      const rate = (n * speed) / time
      return (
        !fluids.has(id) && rate <= (i === 0 && inputs.length > 1 ? 1.3 : 2) && rate * needed <= 30
      )
    })
  return {
    item,
    amount,
    unit,
    inputs,
    outputs,
    seed,
    average,
    unlock,
    payload: process.payload,
    machine,
    recipe,
    via,
    capacity,
    each,
    placed,
    needed,
    extra,
    inline: needed <= 24 && recipes.has(via),
    belted,
  }
}

// Each row has its own input belt. The output on the south edge runs east.
// A pair of medium poles powers two neighboring assemblers and both inserter rows.
export function buildLine(goal: Goal) {
  const plan = planGoal(goal)
  if (!plan?.inline) throw Error('Use manual placement for this target.')
  const { item, machine, recipe, inputs, needed } = plan
  const entities: Entity[] = [],
    wires: number[][] = []
  const put: Put = (name, x, y, direction = 0, settings = {}) => {
    const entity_number = entities.length + 1
    entities.push({
      entity_number,
      name,
      position: { x: x + 0.5, y: y + 0.5 },
      direction,
      ...settings,
    })
    return entity_number
  }
  if (!plan.belted) {
    const description = buildCells(plan, put, wires)
    const type = fluids.has(item) ? 'fluid' : 'item'
    const icons: Icon[] = [{ index: 1, signal: { type, name: item } }]
    return { entities, wires, description, icons }
  }
  const width = needed * 3 + 2
  const top = inputs.length === 1 ? 1 : 2
  const bottom = top + 4
  const bottomFeed = inputs.length === 3
  for (let x = 0; x < width; x++) {
    for (const y of [0, ...(top === 2 ? [1] : []), bottom + 1, ...(bottomFeed ? [bottom + 2] : [])])
      put('fast-transport-belt', x, y, 4)
  }
  let previous = 0
  for (let i = 0; i < needed; i++) {
    const x = 2 + i * 3
    put(machine, x, top + 2, 0, { recipe })
    put('fast-inserter', x, top)
    if (top === 2) put('long-handed-inserter', x - 1, top)
    if (bottomFeed) put('fast-inserter', x - 1, bottom, 8)
    put(bottomFeed ? 'long-handed-inserter' : 'fast-inserter', x, bottom)
    if (i % 2 === 0) {
      const a = put('medium-electric-pole', x + 1, top)
      const b = put('medium-electric-pole', x + 1, bottom)
      wires.push([a, 5, b, 5])
      if (previous) wires.push([previous, 5, a, 5])
      previous = a
    }
  }
  const description =
    'West inputs, top to bottom · ' +
    inputs.map((r) => r.item.replaceAll('-', ' ')).join(', ') +
    '. East output · ' +
    item.replaceAll('-', ' ') +
    '.'
  const icons: Icon[] = [{ index: 1, signal: { type: 'item', name: item } }]
  return { entities, wires, description, icons }
}

// Dedicated chests keep ingredients separate when they outrun a single belt
// lane or when the recipe also needs pipes. Inserters point at the pickup tile.
function buildCells({ machine, recipe, via, needed }: Plan, put: Put, wires: number[][]) {
  const r = recipes.get(via)!
  const part = parts.get(machine)!
  const width = part.size[0],
    edge = (width + 1) / 2
  const solids = (amounts: Amounts) =>
    Object.entries(amounts).flatMap(([id, n]) => {
      if (fluids.has(id)) return []
      const rate = (n * part.speed!) / r.seconds
      const arms = Math.ceil(rate / 30) // Max researched bulk transfer between chests.
      return Array.from({ length: arms }, () => ({ id, rate: rate / arms }))
    })
  const inputs = solids(r.inputs)
  const outputs = part.fixed ? [] : solids(r.outputs)
  const pitch = width + (inputs.length || outputs.length ? 4 : 1)
  const ports = fluidPorts({ name: machine, recipe, position: { x: 0, y: 0 } })
  let previous = 0
  function wire(pole: number) {
    if (previous) wires.push([previous, 5, pole, 5])
    previous = pole
  }
  for (let i = 0; i < needed; i++) {
    const x = i * pitch
    put(machine, x, 0, 0, recipe ? { recipe } : {})
    const connected = new Set<string>()
    for (const p of ports) {
      const key = p.flow + p.id
      if (connected.has(key)) continue
      connected.add(key)
      for (const length of [1, 2]) put('pipe', x + p.x + p.dx * length, p.y + p.dy * length)
    }
    function chests(
      items: { id: string; rate: number }[],
      dx: number,
      dy: number,
      direction: number,
    ) {
      items.forEach(({ id, rate }, j) => {
        const offset = items.length === 2 ? j * 2 - 1 : j - Math.floor(items.length / 2)
        const a = x + dx * edge + Math.abs(dy) * offset
        const b = dy * edge + Math.abs(dx) * offset
        put(rate > 2.5 ? 'bulk-inserter' : 'fast-inserter', a, b, direction, {
          use_filters: true,
          filter_mode: 'whitelist',
          filters: [{ index: 1, name: id }],
        })
        put('steel-chest', a + dx, b + dy)
      })
    }
    chests(inputs.slice(0, 3), -1, 0, 12)
    chests(inputs.slice(3, 6), 0, -1, 0)
    chests(inputs.slice(6), 0, 1, 8)
    chests(outputs, 1, 0, 12)
    if (width > 5) wire(put('substation', x - edge - 0.5, -2.5))
    else if (inputs.length > 3) {
      wire(put('medium-electric-pole', x - edge, -edge))
      wire(put('medium-electric-pole', x + edge, edge))
    } else {
      const y = ports.some((p) => p.x === 0 && p.dy === 1) ? -edge : edge
      wire(put('medium-electric-pole', x, y))
    }
  }
  return [
    ports.length &&
      'Connect each machine separately. Blue arrows take fluids in. Gold arrows send fluids out.',
    inputs.length && 'Supply the marked chests. Each inserter filters one ingredient.',
    outputs.length && 'Collect products from the east chests.',
    [...inputs, ...outputs].some((a) => a.rate > 5) &&
      'High volumes require inserter capacity research.',
  ]
    .filter(Boolean)
    .join(' ')
}

// Derive port badges from the original line. Never add planner metadata to a game string.
export function linePorts(bp: Blueprint) {
  if (!bp.description?.startsWith?.('West inputs, top to bottom · ')) return []
  // The library icon can be changed independently of the product.
  const item =
    bp.entities?.find((e) => e.name === basic && e.recipe)?.recipe ?? bp.icons?.[0]?.signal?.name
  const plan = item && planGoal({ item, amount: 1, unit: 'min' })
  if (!plan || plan.machine !== basic || plan.inputs.length > 3) return []
  const feeds = plan.inputs.map((r) => r.item)
  const bottom = feeds.length === 1 ? 6 : feeds.length === 2 ? 7 : 8
  const belts = (bp.entities || []).filter(
    (e) => e.name === 'fast-transport-belt' && e.direction === 4,
  )
  const result: Badge[] = []
  function badge(row: number, id: string, output: boolean) {
    const edge = belts
      .filter((e) => e.position.y === row + 0.5)
      .reduce(
        (x, e) => (output ? Math.max(x, e.position.x) : Math.min(x, e.position.x)),
        output ? -Infinity : Infinity,
      )
    if (!Number.isFinite(edge)) return
    const dx = output ? 1 : -1
    result.push({ x: edge + dx * 1.36, y: row + 0.5, id, dx, dy: 0, output, scale: 0.8 })
  }
  feeds.forEach((id, i) => badge(i === 2 ? 7 : i, id, false))
  badge(bottom, item, true)
  return result
}

// bun scripts/factorio-data.ts /path/to/script-output/data-raw-dump.json
// Generate from Factorio --dump-data with only base enabled. No game assets are copied.
import { join } from 'node:path'

const input = Bun.argv[2]
if (!input) throw Error('Supply the path to a base-only data-raw-dump.json')
const raw = await Bun.file(input).json()
if (!raw.recipe?.['advanced-oil-processing'] || raw.recipe.foundry || raw.recipe.recycler)
  throw Error('Expected a base-only Factorio 2.1 dump')
type Prototype = Record<string, any>
const all: Prototype[] = Object.values(raw).flatMap((group) => Object.values(group as object))
const visible = (p: Prototype) => !p.hidden && !p.parameter
const table = (name: string, type: string, entries: Map<string, unknown>) =>
  'export const ' +
  name +
  ' = new Map<string, ' +
  type +
  '>([\n' +
  [...entries].map((pair) => '  ' + JSON.stringify(pair) + ',').join('\n') +
  '\n])\n'
const configs = new Map()
const terrain = new Map()
const recipes = new Map()
const resources = new Map()
const fluids = new Map()
const unlocks = new Map()
const bonuses = new Map()
for (const t of all.filter((p) => p.type === 'technology')) {
  for (const e of Object.values<Prototype>(t.effects || {})) {
    if (e.type === 'unlock-recipe' && !unlocks.has(e.recipe)) unlocks.set(e.recipe, t.name)
    if (
      ![
        'laboratory-speed',
        'mining-drill-productivity-bonus',
        'bulk-inserter-capacity-bonus',
        'inserter-stack-size-bonus',
      ].includes(e.type)
    )
      continue
    if (!bonuses.has(t.name)) bonuses.set(t.name, {})
    bonuses.get(t.name)[e.type] = e.modifier
  }
}

function amounts(products: Prototype[]) {
  return Object.fromEntries(
    products.map(({ name, amount, probability, shared_probability: range }) => {
      if (!Number.isFinite(amount)) throw Error('Unknown amount for ' + name)
      const p = range ? range.max - range.min : (probability ?? 1)
      return [name, Number((amount * p).toPrecision(12))]
    }),
  )
}
function fluidSlots(products: Prototype[]) {
  const slots: string[] = []
  for (const p of products)
    if (p.type === 'fluid') slots[(p.fluidbox_index ?? slots.length + 1) - 1] = p.name
  return slots.length ? slots : undefined
}
for (const r of all.filter(visible)) {
  if (r.type === 'fluid') fluids.set(r.name, r.base_color)
  if (r.place_as_tile) terrain.set(r.place_as_tile.result, r.name)
  if (r.type === 'tile' && r.placeable_by?.item) terrain.set(r.name, r.placeable_by.item)
  if (r.type === 'resource') {
    const m = r.minable
    resources.set(r.name, {
      category: r.category || 'basic-solid',
      seconds: m.mining_time,
      inputs: m.required_fluid ? { [m.required_fluid]: m.fluid_amount / 10 } : {},
      outputs: m.results ? amounts(m.results) : { [m.result]: m.count || 1 },
    })
  }
  if (r.type !== 'recipe') continue
  recipes.set(r.name, {
    category: r.categories?.[0] || 'crafting',
    seconds: r.energy_required ?? 0.5,
    inputs: amounts(r.ingredients),
    outputs: amounts(r.results),
    inlets: fluidSlots(r.ingredients),
    outlets: fluidSlots(r.results),
    average: r.results.some((p: Prototype) => p.probability || p.shared_probability) || undefined,
    unlock: r.enabled === false ? unlocks.get(r.name) : undefined,
  })
}

function connectors(e: Prototype) {
  const boxes =
    e.fluid_boxes || [e.fluid_box, e.input_fluid_box, e.output_fluid_box].filter(Boolean)
  const index = new Map<string, number>()
  const ports = []
  for (const box of boxes) {
    const kind = box.production_type
    const slot = index.get(kind) || 0
    index.set(kind, slot + 1)
    for (const p of box.pipe_connections || []) {
      const [x, y] = p.position || p.positions[0]
      ports.push({
        x,
        y,
        direction: p.direction,
        flow: p.flow_direction || 'input-output',
        slot: e.fluid_boxes ? slot : undefined,
        fluid:
          box.filter ||
          (e.type === 'offshore-pump'
            ? 'water'
            : e.resource_categories?.includes('basic-fluid')
              ? 'crude-oil'
              : undefined),
        underground: p.max_underground_distance,
      })
    }
  }
  return ports.length ? ports : undefined
}

const scales: Record<string, number> = { k: 1e3, M: 1e6, G: 1e9 }
function energy(value: string) {
  return parseFloat(value) * (scales[value.at(-2)!] ?? 1)
}

// Boilers use the difference between water and steam heat capacities.
function boiling(e: Prototype) {
  if (e.type !== 'boiler') return
  const water = raw.fluid[e.fluid_box.filter],
    steam = raw.fluid[e.output_fluid_box.filter]
  const heat = energy(e.energy_consumption) / (e.target_temperature - water.default_temperature)
  return {
    inputs: { [water.name]: heat / energy(water.heat_capacity) },
    outputs: { [steam.name]: heat / energy(steam.heat_capacity) },
    temperature: e.target_temperature,
  }
}

function fuelCycle(e: Prototype) {
  if (e.type !== 'reactor') return
  const fuel = all.find(
    (p) =>
      p.burnt_result &&
      p.fuel_categories?.some((id: string) => e.energy_source.fuel_categories.includes(id)),
  )
  if (!fuel) return
  return {
    seconds: energy(fuel.fuel_value) / energy(e.consumption),
    inputs: { [fuel.name]: 1 },
    outputs: { [fuel.burnt_result]: 1 },
  }
}

const entities = new Map(all.filter((p) => p.collision_box).map((p) => [p.name, p]))
for (const item of all.filter((p) => visible(p) && p.place_result)) {
  const ids =
    item.name === 'rail'
      ? ['straight-rail', 'half-diagonal-rail', 'curved-rail-a', 'curved-rail-b']
      : [item.place_result]
  for (const id of ids) {
    const e = entities.get(id)
    if (!e) throw Error('Unknown entity ' + id)
    const [a, b] = e.collision_box
    const width = e.tile_width ?? Math.ceil(b[0] - a[0])
    const height = e.tile_height ?? Math.ceil(b[1] - a[1])
    // Curved track uses two collision boxes. These dimensions are from LuaEntityPrototype.
    const size = id === 'curved-rail-a' ? [2, 4] : id === 'curved-rail-b' ? [2, 2] : [width, height]
    if (e.type === 'construction-robot' || e.type === 'logistic-robot') continue
    if (!width || !height) throw Error('Missing size for ' + id)
    const directions = e.flags?.find((f: string) => f.startsWith('building-direction-'))
    configs.set(id, {
      kind: e.type,
      group: item.subgroup,
      size,
      mirror: e.use_mirroring,
      item: item.name === id ? undefined : item.name,
      count: e.placeable_by?.count,
      grid: e.build_grid_size ?? (item.name === 'rail' || e.type === 'train-stop' ? 2 : undefined),
      directions: directions ? parseInt(directions.split('-')[2]) : undefined,
      vehicle: item.subgroup === 'transport' || !!e.joint_distance || undefined,
      trainSpacing: e.joint_distance && e.joint_distance + e.connection_distance,
      wireReach: e.type === 'electric-pole' ? e.maximum_wire_distance : undefined,
      power: e.energy_usage ? energy(e.energy_usage) : undefined,
      speed: e.crafting_speed,
      categories: e.crafting_categories,
      fixed: e.fixed_recipe,
      requiresFluidRecipe: e.fluid_boxes_off_when_no_fluid_recipe,
      slots: e.module_slots,
      mining: e.mining_speed,
      resources: e.resource_categories,
      lab: e.researching_speed,
      boiler: boiling(e),
      usage: e.fluid_usage_per_tick && e.fluid_usage_per_tick * 60,
      volume:
        e.type === 'storage-tank'
          ? e.fluid_box.volume
          : e.type === 'fluid-wagon'
            ? e.capacity
            : undefined,
      fuelCycle: fuelCycle(e),
      rocketParts: e.rocket_parts_required,
      throughput: ['transport-belt', 'splitter', 'underground-belt'].includes(e.type)
        ? e.speed * 480
        : undefined,
      pumping: e.pumping_speed && e.pumping_speed * 60,
      ports: connectors(e),
    })
  }
}
const header = `// Factorio 2.1.28 base game. Generated with scripts/factorio-data.ts.
import type { Amounts, Part, Recipe } from './types'

`
const output =
  header +
  table('parts', 'Part', configs) +
  table('recipes', 'Recipe', recipes) +
  table('resources', 'Recipe', resources) +
  table('fluids', 'number[]', fluids) +
  table('terrain', 'string', terrain) +
  table(
    'launches',
    'Amounts',
    new Map(
      all
        .filter((p) => p.rocket_launch_products && visible(p))
        .map((p) => [p.name, amounts(p.rocket_launch_products)]),
    ),
  ) +
  table('bonuses', 'Amounts', bonuses) +
  table(
    'modules',
    'Amounts',
    new Map(all.filter((p) => p.type === 'module' && visible(p)).map((p) => [p.name, p.effect])),
  )
await Bun.write(join(import.meta.dir, '../shared/data.ts'), output)
console.log({
  parts: configs.size,
  recipes: recipes.size,
  resources: resources.size,
  fluids: fluids.size,
  terrain: terrain.size,
})

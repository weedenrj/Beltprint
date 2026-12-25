// Unmoduled recipe limits for saved layouts. No simulation of inserter or lane timing.
import { isBrickFloor, label, pages, placementItem } from './blueprint'
import { bonuses, modules, parts, recipes } from './data'
import { craftingSpeed, parseGoal, planGoal, recipeFor } from './goals'
import type { Plan } from './goals'
import { balance, running, stagesFor } from './processes'
import type { Process, Stage, Target } from './processes'
import type { Blueprint, Entity, PageSettings, Preferences, Root } from './types'

export type Detail = [name: string, value: number | null, unit: string]
export type Field = [name: string, supply: number]
type Input = [name: string, cost: number, supply?: number]
export type Result = {
  rate: number
  capacity: number
  bottlenecks: string[]
  details: Detail[]
  // Ore mined before the exit belts limit it
  raw?: number
  consumption?: number[]
  limitingItems?: string[]
}
type Extra = {
  labs?: number
  burners?: number
  drills?: number
  exits?: number
  mode?: string
  scope?: string | null
  switchOil?: boolean
  crude?: boolean
  process?: Process
  inputItems?: string[]
  note?: string
  level?: number
  wells?: number
  yield?: number
}
export type Model = Extra & {
  key: string
  item: string
  icon: string
  cap?: number
  fields: Field[]
  // Units of each input per unit of output, in field order
  costs?: number[]
  calculate: (values: number[]) => Result
}
export type Summary = { out: string; icon: string; item: string }

const green = 'electronic-circuit'
const red = 'advanced-circuit'
const blue = 'chemical-science-pack'
const cable = 'copper-cable'
const oil = 'basic-oil-processing'
const plastic = 'plastic-bar'
const drill = 'electric-mining-drill'
function levels(base: number, category: string, property: string) {
  const values = [base]
  for (let i = 1; bonuses.has(category + '-' + i); i++) {
    const effect = bonuses.get(category + '-' + i)![property] || 0
    values.push(values.at(-1)! + effect)
  }
  return values
}
export const labBonuses = levels(0, 'research-speed', 'laboratory-speed').map((v) =>
  Math.round(v * 100),
)
export const miningBonus =
  bonuses.get('mining-productivity-1')!['mining-drill-productivity-bonus'] * 100

// Keep the displayed supply at or just above the exact demand, including
// slow flows such as satellites and enriched uranium.
function supplyRate(n: number) {
  const precision = n < 0.1 ? 1e7 : 1e4
  return Math.ceil(n * precision - 1e-7) / precision
}

// Compare like-for-like output/s. A balanced line at full load needs no warning.
function constrained(capacity: number, limits: Record<string, number>) {
  const rate = Math.min(capacity, ...Object.values(limits))
  const bottlenecks =
    rate + 1e-8 < capacity ? Object.keys(limits).filter((name) => limits[name] <= rate + 1e-8) : []
  return { rate, bottlenecks }
}

function machines(prints: Blueprint[]) {
  const total = new Map<string, number>()
  for (const p of prints)
    for (const e of p.entities || []) {
      const key = e.name === drill ? drill : e.recipe
      if (key) total.set(key, (total.get(key) || 0) + (key === drill ? 1 : craftingSpeed(e.name)))
    }
  return (key: string) => total.get(key) || 0
}
export function isMine(bp: Blueprint) {
  return ['Coal | West | Two outputs', 'Coal | West | One red belt'].includes(bp.label ?? '')
}
export function production(
  root: Root,
  bp: Blueprint,
  settings: PageSettings = {},
  target?: Target | null,
): Model | null {
  const stages = stagesFor(bp, target, settings)
  const count = machines([bp])
  const field = (label: string, cost: number): Input => [label, cost]
  const min = Math.min
  const labs = bp.entities?.filter((e) => e.name === 'lab').length || 0
  const lab = parts.get('lab')!
  if ((labs && !stages.size) || bp.label === 'Research | 165 labs') {
    const factory = bp.label === 'Research | 165 labs'
    const laneLimit = factory ? 15 : Infinity
    return {
      key: 'research',
      item: labs + ' labs',
      icon: 'lab',
      labs,
      fields: [
        ['Seconds per unit', 30],
        ['Lab speed bonus %', 0],
        ['Slowest pack', factory ? 15 : labs / 30],
      ],
      calculate: ([seconds, speed, supply]) => {
        const capacity = (labs * lab.lab! * (1 + speed / 100)) / Math.max(1, seconds)
        return {
          ...constrained(
            capacity,
            supply < laneLimit ? { 'Slowest pack': supply } : { 'Belt lane': laneLimit },
          ),
          capacity,
          details: [
            ['Lab capacity', capacity, '/s'],
            ['Labs at full load', (labs * lab.power!) / 1e6, 'MW'],
          ],
        }
      },
    }
  }
  const electric = count(drill)
  const burners = bp.entities?.filter((e) => e.name === 'burner-mining-drill').length || 0
  const resource = [...stages.values()].find((s) => s.process.category === 'basic-solid')
  const simpleOre = resource && !Object.keys(resource.process.inputs).length
  if (isMine(bp) || ((electric || burners) && (!stages.size || (stages.size === 1 && simpleOre)))) {
    const exits = isMine(bp) ? (bp.label!.includes('Two') ? 2 : 1) : 0
    const drills = electric + burners
    const yieldAt = (n: number) =>
      min(electric, n) * parts.get(drill)!.mining! +
      Math.max(0, n - electric) * parts.get('burner-mining-drill')!.mining!
    const cap = yieldAt(drills)
    const icon = isMine(bp) ? 'coal' : resource?.process.id || drill
    return {
      key: 'mine',
      item: icon === drill ? 'Ore' : itemTitle(icon),
      icon,
      burners,
      cap,
      drills,
      exits,
      fields: [
        ['Active drills', drills],
        ['Productivity %', 0],
      ],
      calculate: ([active, bonus]) => {
        const powered = min(Math.floor(active), drills)
        const raw = yieldAt(powered) * (1 + bonus / 100)
        const capacity = cap * (1 + bonus / 100)
        const result = constrained(capacity, {
          'Active drills': raw,
          'Red belt': exits ? parts.get('fast-transport-belt')!.throughput! : Infinity,
        })
        return {
          ...result,
          capacity,
          raw,
          details: [
            ['Electric load', (min(electric, powered) * parts.get(drill)!.power!) / 1e6, 'MW'],
            ['Raw mining', raw, '/s'],
            ...(exits
              ? [[exits === 2 ? 'Per exit' : 'West belt', result.rate / exits, '/s'] as Detail]
              : []),
          ],
        }
      },
    }
  }
  const book = pages(root)
  const twins = book.length === 3 && book.some((p) => p.label === 'PAIR | green to red')
  const sciencePair = bp.label === '06  Exterior | science pair' && book.length >= 6
  const m = twins ? machines(book) : sciencePair ? machines(book.slice(3, 5)) : count
  // Derive input requirements for a unit of final output from the recipe chain.
  function model(
    key: string,
    item: string,
    icon: string,
    capacity: number,
    inputs: Input[],
    {
      stages = {},
      details,
      ...extra
    }: Extra & {
      stages?: Record<string, number>
      details?: (rate: number) => Detail[]
    } = {},
  ): Model {
    const line = constrained(capacity, stages)
    const cap = line.rate
    const fields = inputs.map(([name, cost, supplied]): Field => [
      name,
      supplied ?? supplyRate(cap * cost),
    ])
    return {
      key,
      item,
      icon,
      cap,
      fields,
      costs: inputs.map(([, cost]) => cost),
      ...extra,
      calculate: (values) => {
        const limits = Object.fromEntries(inputs.map(([name, cost], i) => [name, values[i] / cost]))
        const { rate, bottlenecks } = constrained(cap, limits)
        return {
          rate,
          capacity,
          bottlenecks: bottlenecks.length ? bottlenecks : line.bottlenecks,
          details: [
            ['Machine capacity', capacity, '/s'],
            ['Utilization', capacity ? (100 * rate) / capacity : 0, '%'],
            ...(details?.(rate) || []),
          ],
        }
      },
    }
  }
  const steelPerSet = 1.25
  const bricksPerSet = 5
  const brickFloor =
    bp.label === 'Site | Stone to brick' ? book.find(isBrickFloor) : isBrickFloor(bp) ? bp : null
  if (brickFloor || bp.label === 'Steel | Small factory') {
    const electric = brickFloor?.label === 'Brick | Electric furnaces'
    const machine = electric ? 'electric-furnace' : 'steel-furnace'
    const furnaces = (brickFloor || bp).entities?.filter((e) => e.name === machine).length || 0
    // Both furnace types run at speed 2. Steel furnaces burn 90 kW at 4 MJ per coal.
    const recipe = recipes.get(brickFloor ? 'stone-brick' : 'steel-plate')!
    const seconds = recipe.seconds / craftingSpeed(machine)
    const [cost] = Object.values(recipe.inputs)
    // Both mine exits share one upstream red belt.
    return model(
      brickFloor ? 'brick' : 'steel',
      brickFloor ? 'Stone bricks' : 'Steel plates',
      brickFloor ? 'stone-brick' : 'steel-plate',
      furnaces / seconds,
      [
        field(brickFloor ? 'Stone (both belts)' : 'Iron plates', cost),
        ...(electric ? [] : [field('Coal', (seconds * parts.get(machine)!.power!) / 4e6)]),
      ],
      {
        stages: { 'Red belt': 30 / cost },
        details: (rate) => {
          const spare = rate - 1.5 * (brickFloor ? bricksPerSet : steelPerSet)
          return [
            [electric ? 'Electric furnaces' : 'Steel furnaces', furnaces, ''],
            // 180 kW per active furnace plus a constant 6 kW each, excluding inserters.
            ...(electric
              ? ([
                  [
                    'Furnace power',
                    (rate * seconds * parts.get(machine)!.power! + furnaces * 6000) / 1e6,
                    'MW',
                  ],
                ] as Detail[])
              : []),
            [spare < 0 ? 'Science shortfall' : 'After twin science', Math.abs(spare), '/s'],
          ]
        },
      },
    )
  }
  if (book.length === 3 && book.some((p) => p.label === 'Site | Twin science')) {
    // One matched set is one of each color. The engine belt is internal.
    const all = machines(book)
    const capacity = min(
      all('automation-science-pack') / 5,
      all('logistic-science-pack') / 6,
      all(blue) / 12,
      all('military-science-pack') / 5,
    )
    const inputs = [
      field('Steel plates', steelPerSet),
      field('Copper plates', 1.5),
      field('Iron plates', 15),
      field('Coal', 5),
      field('Stone bricks', bricksPerSet),
      field('Red chips', 1.5),
      field('Sulfur', 0.5),
      field('Green chips', 1),
    ]
    const mode = ['basic', 'cracking'].includes(settings.oilMode ?? '') ? settings.oilMode : 'bus'
    // 3 plastic and half a sulfur per blue cost 37.5 petroleum in total.
    const crude = 37.5 / (mode === 'basic' ? 0.45 : 0.975)
    if (mode !== 'bus') inputs.push(['Crude oil', crude, 37.8])
    const plan: Model = model('four', 'Four science packs', blue, capacity, inputs, {
      mode,
      stages: {
        Engines: all('engine-unit') / 10,
        Pipes: all('pipe'),
        Gears: all('iron-gear-wheel') / 1.75,
        Inserters: all('inserter') * 2,
        Belts: all('transport-belt') * 4,
        Grenades: all('grenade') / 4,
        Walls: all('stone-wall') * 2,
        'Firearm magazines': all('firearm-magazine') * 2,
        'Piercing magazines': all('piercing-rounds-magazine') / 1.5,
        'Iron belt': 30 / 15,
      },
      details: (r) => [
        ['Balanced total', r * 4, '/s'],
        ...(mode === 'bus' ? [] : [['Crude for full speed', plan.cap! * crude, '/s'] as Detail]),
      ],
    })
    return plan
  }
  // Keep the shared belts, remote floors and fixed well feeds on the original layouts.
  // A custom mix of machines uses its actual recipes instead of inheriting those assumptions.
  const preset =
    twins ||
    sciencePair ||
    (m(red) &&
      [...stages.keys()].every((id) => [red, green, cable, plastic, oil, 'sulfur'].includes(id))) ||
    (m(green) &&
      (stages.has(cable) || bp.label === 'Green circuits') &&
      [...stages.keys()].every((id) => [green, cable].includes(id))) ||
    (m(blue) &&
      stages.size > 1 &&
      [...stages.keys()].every((id) =>
        [blue, 'iron-gear-wheel', 'pipe', 'engine-unit'].includes(id),
      )) ||
    (['Plastic | Three wells', 'First oil | Plastic + sulfur'].includes(bp.label ?? '') &&
      [...stages.keys()].every((id) => [oil, plastic, 'sulfur'].includes(id)))
  if (stages.size && !preset) {
    const wells = stages.get('crude-oil')
    const mining: Pick<Model, 'level' | 'wells' | 'yield'> = {}
    if (wells || resource) {
      const percent = (n: number | undefined, fallback: number) =>
        Number.isFinite(n) && n! >= 0 ? Math.min(n!, 1e9) : fallback
      mining.level = Math.floor(percent(settings.miningLevel, 0))
      if (wells) {
        mining.wells = wells.count
        mining.yield = percent(settings.fieldYield, wells.count * 100)
        wells.speed *= mining.yield / (wells.count * 100)
      }
      for (const stage of [wells, resource]) {
        if (!stage) continue
        const p = stage.process
        const n = p.outputs[p.id] * (1 + (mining.level * miningBonus) / 100)
        stage.process = { ...p, outputs: { [p.id]: n } }
      }
    }
    if (stages.size > 1) return { ...chain([...stages.values()], target), ...mining }
    const [{ process, speed }] = stages.values()
    const products = Object.keys(process.outputs)
    const item = products.includes(target?.item ?? '') ? target!.item! : primary(products)
    const quantity = process.outputs[item]
    const inputs = Object.entries(process.inputs).map(([id, n]) =>
      field(itemTitle(id), n / quantity),
    )
    return model('line', itemTitle(item), item, speed * quantity, inputs, {
      process,
      ...mining,
      inputItems: Object.keys(process.inputs),
      details: (rate) =>
        products
          .filter((id) => id !== item)
          .map((id): Detail => [itemTitle(id), (rate * process.outputs[id]) / quantity, '/s']),
    })
  }
  if (m(blue) || sciencePair) {
    const capacity = m(blue) / 12
    const stages = {
      Engines: m('engine-unit') / 10,
      Gears: m('iron-gear-wheel') * 2,
      Pipes: m('pipe'),
    }
    const metals = [field('Iron plates', 4), field('Steel plates', 1)]
    if (!sciencePair)
      return model(
        'science',
        'Blue science',
        blue,
        capacity,
        [field('Red circuits', 1.5), field('Sulfur', 0.5), ...metals],
        { stages },
      )
    return model(
      'science-pair',
      'Blue science',
      blue,
      capacity,
      [
        field('Copper plates', 3),
        field('Green circuits', 3),
        field('Crude oil', 37.5 / 0.45),
        field('Coal', 1.5),
        field('Water', 7.5),
        ...metals,
      ],
      {
        scope: 'Science pair',
        stages: {
          ...stages,
          'Red circuit production': m(red) / 9,
          'Cable production': m(cable) / 1.5,
          Refineries: (m(oil) * 9) / 37.5,
          'Plastic production': (m(plastic) * 2) / 3,
          'Sulfur production': m('sulfur') * 4,
        },
      },
    )
  }
  if (m(red) || twins) {
    const integrated = twins || m(green) > 0
    const onSite = m(oil) > 0 && m(plastic) > 0
    const useOil = onSite || settings.crude === true
    const inputs = integrated
      ? [field('Copper plates', 5), field('Iron plates', 2)]
      : [field('Copper plates', 2), field('Green circuits', 2)]
    const madeHere = integrated || m(cable) > 0
    if (!madeHere) inputs.splice(0, 1, field('Copper cable', 4))
    const sulfur = onSite && m('sulfur') > 0
    const gas = 20 + (sulfur ? 3.75 : 0)
    inputs.push(useOil ? field('Crude oil', gas / 0.45) : field('Plastic bars', 2))
    if (onSite) inputs.push(field('Coal', 1))
    if (sulfur) inputs.push(field('Water', 3.75))
    return model('red', 'Red circuits', red, m(red) / 6, inputs, {
      stages: {
        'Green circuit production': integrated ? m(green) : Infinity,
        'Cable production': madeHere ? (m(cable) * 4) / (integrated ? 10 : 4) : Infinity,
        Refineries: onSite ? (m(oil) * 9) / gas : Infinity,
        'Plastic production': onSite ? m(plastic) : Infinity,
        'Sulfur production': sulfur ? m('sulfur') * 8 : Infinity,
      },
      scope: twins ? 'Twin factories' : null,
      switchOil: !onSite,
      crude: useOil,
      details: (r) => [
        ...(integrated ? [['Green circuits', 2 * r, '/s'] as Detail] : []),
        ['Plastic used', 2 * r, '/s'],
        ...(sulfur ? [['Sulfur', r * 0.25, '/s'] as Detail] : []),
      ],
    })
  }
  if (m(green)) {
    return model(
      'green',
      'Green circuits',
      green,
      m(green) * 2,
      [field('Copper plates', 1.5), field('Iron plates', 1)],
      { stages: { 'Cable production': (m(cable) * 4) / 3 } },
    )
  }
  if (m(oil) && m(plastic) && !m('sulfur')) {
    return model(
      'plastic',
      'Plastic bars',
      plastic,
      m(plastic) * 2,
      [['Crude oil', 10 / 0.45, 37.8], field('Coal', 0.5)],
      {
        stages: { Refineries: m(oil) * 0.9 },
        details: (r) => [
          ['Petroleum used', 10 * r, '/s'],
          ['Coal used', r / 2, '/s'],
        ],
      },
    )
  }
  if (m(oil) && m(plastic)) {
    const cap = min(m(oil) * 0.9, m(plastic) * 2)
    return {
      key: 'oil',
      item: 'Plastic bars',
      icon: plastic,
      cap,
      fields: [
        ['Crude oil', 37.8],
        ['Coal', cap / 2],
        ['Water', 0],
      ],
      calculate: ([crude, coal, water]) => {
        const gas = min(crude * 0.45, m(oil) * 9)
        const sulfur = min(m('sulfur') * 2, water / 15, gas / 15)
        const fuel = sulfur
          ? 'Gas after sulfur'
          : crude * 0.45 < m(oil) * 9
            ? 'Crude oil'
            : 'Refineries'
        const capacity = m(plastic) * 2
        return {
          ...constrained(capacity, { Coal: coal * 2, [fuel]: Math.max(0, gas - 15 * sulfur) / 10 }),
          capacity,
          details: [
            ['Petroleum', gas, '/s'],
            ['Sulfur', sulfur, '/s'],
            ['Plastic ceiling', cap, '/s'],
          ],
        }
      },
    }
  }
  return null
}

const primary = (ids: string[]) => (ids.includes('petroleum-gas') ? 'petroleum-gas' : ids[0])

function chain(stages: Stage[], target?: Target | null): Model {
  const full = balance(stages)
  // Apply outside limits to the balanced line. Otherwise a chemical plant with
  // spare capacity could appear starved of coal when it already uses all the gas.
  const available = stages.map((s, i) => ({ ...s, speed: full.rates[i] }))
  const imports = [...full.used.keys()].filter((id) => !full.made.has(id)).sort()
  const products = [...full.made.keys()]
  const ends = products.filter((id) => !full.used.has(id))
  const icon = products.includes(target?.item ?? '')
    ? target!.item!
    : primary(ends.length ? ends : products)
  const fields = imports.map((id): Field => [itemTitle(id), supplyRate(full.used.get(id)!)])
  const cap = full.made.get(icon)!
  const capacity = stages.reduce((total, s) => total + s.speed * (s.process.outputs[icon] || 0), 0)
  return {
    key: 'chain',
    icon,
    item: itemTitle(icon),
    cap,
    fields,
    inputItems: imports,
    note: 'Shared feeds at base speed. Output includes material used on this page. Surplus is available to export.',
    calculate(values) {
      const supply = new Map(imports.map((id, i) => [id, values[i]]))
      const { made, used, limits } = balance(available, supply)
      const rate = made.get(icon)!
      const low = imports.filter((id) => limits.has(id))
      const details: Detail[] = []
      for (const id of products) {
        if (id !== icon) details.push([itemTitle(id), made.get(id)!, '/s'])
        if (used.has(id)) {
          const surplus = Math.max(0, made.get(id)! - used.get(id)!)
          if (id === icon || surplus > 1e-8)
            details.push([itemTitle(id) + ' surplus', surplus, '/s'])
        }
      }
      return {
        rate,
        capacity,
        details,
        consumption: imports.map((id) => used.get(id)!),
        bottlenecks: (low.length ? low : [...full.limits]).map(itemTitle),
        limitingItems: low.length ? low : [...full.limits],
      }
    },
  }
}

export function evaluate(model: Model, values: (number | undefined)[] = []) {
  return model.calculate(
    model.fields.map(([, fallback], i) => {
      const value = Number(values[i] ?? fallback)
      return Number.isFinite(value) ? Math.max(0, Math.min(1e9, value)) : fallback
    }),
  )
}

const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 })
export const formatRate = (n: number) =>
  n > 0 && n < 0.01 ? String(Number(n.toPrecision(3))) : number.format(n)

const friendly = new Map(
  Object.entries({
    'advanced-circuit': 'Red chips',
    'electronic-circuit': 'Green chips',
    'processing-unit': 'Blue chips',
    'plastic-bar': 'Plastic bars',
    'assembling-machine-2': 'Assembler 2',
    'engine-unit': 'Engines',
    'chemical-science-pack': 'Blue science',
    'iron-gear-wheel': 'Iron gears',
    'copper-plate': 'Copper plates',
    'iron-plate': 'Iron plates',
  }),
)
export const itemTitle = (id: string) => friendly.get(id) || label(id)

// Preserve build times on existing imports outside the base-game palette.
const timings = new Map<string, [number, number]>()
const imports: [seconds: number, items: string, count?: number][] = [
  [0.5, 'turbo-transport-belt stack-inserter rail-ramp rail-support'],
  [2, 'turbo-splitter'],
  [2, 'turbo-underground-belt', 2],
  [3, 'recycler'],
  [5, 'lightning-rod lightning-collector'],
  [
    10,
    'cargo-bay landing-pad-unloading-bay asteroid-collector crusher thruster foundry railgun-turret agricultural-tower biolab captive-biter-spawner rocket-turret heating-tower electromagnetic-plant cryogenic-plant',
  ],
  [20, 'biochamber'],
  [30, 'big-mining-drill tesla-turret fusion-generator factory-1'],
  [45, 'factory-2'],
  [60, 'fusion-reactor factory-3'],
]
for (const [seconds, items, count = 1] of imports)
  for (const id of items.split(' ')) timings.set(id, [seconds, count])

export const craftBatch = (name: string) => recipeFor(placementItem(name)) || timings.get(name)
// Measured ticks for two half turns between chests.
const armTicks = new Map([
  ['burner-inserter', 76],
  ['inserter', 70],
  ['long-handed-inserter', 48],
  ['fast-inserter', 24],
  ['bulk-inserter', 24],
])

// The recipe for building the part and the recipe it runs are distinct.
export function partRates(
  entity: Pick<Entity, 'name' | 'recipe'>,
  target?: Target | null,
  settings?: PageSettings,
) {
  const { name } = entity
  const part = parts.get(name)
  const rows: Detail[] = [],
    upgrades: Detail[] = []
  const batch = craftBatch(name)
  if (batch) {
    const [seconds, count] = batch
    rows.push(['Base craft · ' + count + ' in ' + seconds + ' s', count / seconds, '/s'])
  }
  const process = running(entity, target, settings)
  if (process) {
    const speed = process.machines.get(name)! / process.seconds
    const average = process.average ? 'Avg. ' : ''
    for (const [id, qty] of Object.entries(process.inputs))
      rows.push(['In · ' + itemTitle(id), speed * qty, '/s'])
    for (const [id, qty] of Object.entries(process.outputs))
      rows.push([average + 'Out · ' + itemTitle(id), speed * qty, '/s'])
    if (part?.slots) {
      const products = Object.entries(process.outputs)
      for (const [id, effect] of modules)
        if (effect.speed > 0)
          upgrades.push([
            label(id),
            speed * (1 + effect.speed) * (products.length === 1 ? products[0][1] : 1),
            products.length === 1 ? '/s' : 'cycles/s',
          ])
    }
  }
  const beltRate =
    part?.throughput || (/^turbo-(transport-belt|underground-belt|splitter)$/.test(name) ? 60 : 0)
  if (beltRate)
    rows.push([name.endsWith('splitter') ? 'Per input' : 'Both lanes', beltRate, 'items/s'])
  // Normal-quality chest transfers. Belt pickup and drop timing can differ.
  const ticks = armTicks.get(name)
  if (ticks) {
    const bulk = name === 'bulk-inserter'
    const effect = bulk ? 'bulk-inserter-capacity-bonus' : 'inserter-stack-size-bonus'
    const hands = levels(1 + (bonuses.get(name)?.[effect] || 0), 'inserter-capacity-bonus', effect)
    rows.push(['Chest to chest ≈', (60 * hands[0]) / ticks, 'items/s'])
    hands.forEach((n, i) => {
      if (i && n !== hands[i - 1])
        upgrades.push(['Capacity bonus ' + i, (60 * n) / ticks, 'items/s'])
    })
  }
  if (part?.mining && !process) rows.push(['Standard ore', part.mining, '/s'])
  if (part?.lab) rows.push(['Base · 30 s research', part.lab / 30, 'units/s'])
  if (part?.pumping && !process) rows.push(['Max flow', part.pumping, '/s'])
  if (part?.usage) rows.push(['Steam at full load', part.usage, '/s'])
  if (part?.volume) rows.push(['Storage', part.volume, 'units'])
  if (part?.wireReach) rows.push(['Wire reach', part.wireReach, 'tiles'])
  if (part?.speed && !process) rows.push(['Crafting speed', part.speed, '×'])
  if (name === 'pipe' || name === 'pipe-to-ground')
    rows.push(['Flow depends on the network', null, ''])
  return { rows, upgrades, process, unlock: recipes.get(placementItem(name))?.unlock }
}

const sciencePacks = new Set([
  'automation-science-pack',
  'logistic-science-pack',
  blue,
  'military-science-pack',
])
function measuresTarget(model: Model | null, target: Plan) {
  if (!model || model.key === 'research') return false
  if (model.key === 'four') return sciencePacks.has(target.item)
  if (model.key === 'mine' && model.icon === drill)
    return target.machine === drill && target.placed > 0
  return model.icon === target.item
}

export type PageProduction = {
  summary: Summary
  target?: Plan | null
  // Where this page keeps its settings, and the list of supplies inside them
  key?: string
  slot?: string
} & (
  | { model?: undefined }
  | ({
      model: Model
      key: string
      slot: string
      each: string
      // Lab supply is typed per minute and calculated per second.
      scale: (input: number) => number
      values: number[]
      value: number
      calculate: (
        values: number[],
      ) => Result & { value: number; values: number[]; summary: Summary }
    } & Result)
)

// The library and the live panel share the same goals, saved supply and units.
// Keep this read-only so previewing a page never creates or changes preferences.
export function pageProduction(
  root: Root,
  bp: Blueprint,
  page: number,
  preferences: Preferences = {},
): PageProduction {
  const target = planGoal(parseGoal(preferences.goals?.[page] || ''), bp)
  const entries = root.blueprint_book?.blueprints
  const four =
    entries?.length === 3 && entries.some((p) => p.blueprint?.label === 'Site | Twin science')
  const twins = entries?.some((p) => p.blueprint?.label === 'PAIR | green to red')
  const brick = bp.label === 'Site | Stone to brick' || isBrickFloor(bp)
  const key = four ? 'four' : twins ? 'pair' : brick ? 'brick' : 'page' + page
  const prefs = preferences[key] as PageSettings | undefined
  const model = production(root, bp, prefs, target)
  if (target && !measuresTarget(model, target)) {
    const out = formatRate(target.capacity) + '/' + target.unit
    return { target, summary: { out, icon: target.item, item: itemTitle(target.item) } }
  }
  if (!model) return { key, summary: { out: '', icon: '', item: '' } }

  const each = model.key === 'research' || (four && !target) ? ' each' : ''
  const specific = target && (model.key === 'four' || model.key === 'mine')
  const icon = specific ? target.item : model.icon
  const item = specific ? itemTitle(icon) : model.item
  const unit = target?.unit || 's'
  const calculate = (values: number[]) => {
    const result = evaluate(model, values)
    const value = result.rate * (unit === 's' ? 1 : 60)
    const out = formatRate(value) + '/' + unit + each
    return { ...result, value, values, summary: { out, icon, item } }
  }
  // Existing drafts store lab pack supply per minute. Keep the saved format compatible.
  const scale = (i: number) => (model.key === 'research' && i === 2 ? 60 : 1)
  // Changing a standalone recipe must not reassign its input limits to another item.
  const slot =
    model.key === 'line'
      ? 'line-' + (model.process!.id === oil ? 'petroleum-gas' : model.process!.id)
      : model.key === 'chain'
        ? 'feeds-' + model.inputItems!.join(',')
        : 'values'
  const values = model.fields.map(([, initial], i) => {
    const value = (prefs?.[slot] as number[] | undefined)?.[i]
    return Number.isFinite(value) ? value! / scale(i) : initial
  })
  return { key, model, target, each, slot, scale, calculate, ...calculate(values) }
}

export function productionSummary(root: Root, page = 0, preferences: Preferences = {}) {
  return pageProduction(root, pages(root)[page], page, preferences).summary
}

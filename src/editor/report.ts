// Turns a page's production into the words and numbers the panel shows.
import { isMine, formatRate as fmt, itemTitle } from '../../shared/rates'
import type { Detail, Model, PageProduction } from '../../shared/rates'
import type { Plan } from '../../shared/goals'
import { label } from '../../shared/blueprint'
import { resources } from '../../shared/data'
import type { Process } from '../../shared/processes'
import type { Blueprint } from '../../shared/types'

export type Status = { tone: 'ok' | 'short'; title: string; note?: string }
export type Feed = {
  label: string
  item?: string
  value: number
  // The value that lets everything run at full speed
  full: number
  min: number
  max?: number
  perSecond: boolean
  tight: boolean
  need?: { share: number; low: boolean; text: string }
}
export type Report = {
  icon: string
  item: string
  headline: { value: string; unit: string; perSecond?: string }
  progress?: { max: number; value: number; met: boolean; name: string }
  status?: Status
  // For the button that stays visible while the panel is closed
  brief: { value: string; text: string; tone: Status['tone']; alert: string }
  feeds: Feed[]
  details: Detail[]
  notes: string
  // Items to mark on the grid
  limits: string[]
}

const fieldItems: Record<string, string> = {
  Stone: 'stone',
  Coal: 'coal',
  'Iron plates': 'iron-plate',
  'Copper plates': 'copper-plate',
  'Steel plates': 'steel-plate',
  'Stone bricks': 'stone-brick',
  'Green chips': 'electronic-circuit',
  'Green circuits': 'electronic-circuit',
  'Red chips': 'advanced-circuit',
  'Red circuits': 'advanced-circuit',
  'Copper cable': 'copper-cable',
  'Plastic bars': 'plastic-bar',
  Sulfur: 'sulfur',
  'Crude oil': 'crude-oil',
  Water: 'water',
}
const plain = (name: string) => name.replace(/ \(.*\)$/, '')
const eps = 1e-6
const join = (parts: unknown[]) => parts.filter(Boolean).join(' · ')

export function method(source: Plan | Process) {
  const { seed, unlock, average, machine, payload } = source
  const via = 'via' in source ? source.via : undefined
  const recipe = via ?? (source as Process).id
  const charge = Object.entries(seed).map(([id, n]) => n + ' ' + label(id).toLowerCase())
  return [
    via && via !== (source as Plan).item && label(via),
    unlock && (!via || unlock !== recipe) && 'Unlock · ' + label(unlock),
    average && 'Average yield over many crafts.',
    charge.length && 'Recycle ' + charge.join(' and ') + ' per cycle. Rates show net output.',
    machine === 'pumpjack' && 'Assumes 100% yield.',
    payload && 'Average with automatic launches. Requires a cargo landing pad.',
    machine === 'rocket-silo' &&
      !payload &&
      'Rocket parts only. Target space science for launches.',
  ]
    .filter(Boolean)
    .join(' ')
}

function notesFor(model: Model) {
  const { key, mode, burners, exits, scope, crude, fields } = model
  const notes: Record<string, string> = {
    four:
      mode === 'bus'
        ? 'One set uses all four colors. Allow 16 MW for both buildings.'
        : 'Oil estimate for red chips and sulfur. Assumes all gas goes to science.',
    research: 'Lab research speed increases pack use. Assumes one of each required pack per unit.',
    brick: 'Two stone per brick. Mine exits share 30 stone/s. Twin science uses 7.5 bricks/s.',
    steel: 'Each plate uses 5 iron and 0.18 coal. Twin science takes 1.875 steel/s.',
    plastic: 'Basic oil. All gas goes to plastic.',
    mine: burners
      ? 'Burner drills yield 0.25/s. Electric drills count first when only some are active.'
      : '0.5/s per drill at 90 kW. Mining productivity adds 0.05/s per level. ' +
        (exits === 2
          ? 'Both exits share one red belt. A single open exit can carry 30/s.'
          : exits
            ? 'One red belt carries 30/s.'
            : 'Assumes standard ore.'),
    oil: 'Basic oil yields 0.45 gas per crude. Sulfur gets first use of gas here. Leave water at zero for plastic only.',
    green: '1 iron and 1.5 copper plates per green circuit.',
    science: 'Each pack needs 1.5 red circuits, 0.5 sulfur and one engine.',
    'science-pair': 'Combined feed for the red circuit and blue science floors. Uses basic oil.',
    red:
      (scope ? '5 copper, 2 iron and 2 plastic per red. ' : '') +
      (crude
        ? 'Basic oil, all gas to plastic. Assumes enough refineries, plants and coal.'
        : fields.some(([name]) => name === 'Water')
          ? 'Reserves gas for 1 sulfur per 4 red circuits.'
          : ''),
  }
  return (
    model.note ||
    (model.wells
      ? 'Use the sum of all well percentages.'
      : model.process && method(model.process)) ||
    notes[key]
  )
}

export const extracting = (plan: Plan) => resources.has(plan.via)
const headlineFor = ({ amount, unit }: Plan, value: number): Report['headline'] => ({
  value: fmt(value),
  unit: ` of ${fmt(amount)} / ${unit}`,
  ...(unit === 'min' && { perSecond: fmt(value / 60) + '/s' }),
})
const progressFor = ({ amount }: Plan, value: number, mixed: boolean) => ({
  max: amount,
  value: Math.min(amount, value),
  met: value + 1e-9 >= amount && !mixed,
  name: 'Target progress',
})
const labelFor = ({ amount, unit }: Plan, value: number) =>
  `${fmt(value)} of ${fmt(amount)}/${unit}`

// Mixed fluids make every rate an estimate.
export function reportFor(output: PageProduction, bp: Blueprint, mixed: boolean): Report | null {
  const { target, model, summary } = output
  const report = model
    ? supplied(output, bp, mixed)
    : target
      ? planned(target, summary.item, bp, mixed)
      : null
  if (report && mixed) {
    report.brief = {
      ...report.brief,
      tone: 'short',
      alert: 'Mixed fluids',
      value: report.brief.value + ' est.',
    }
  }
  return report
}

// A target on its own compares the placed machines with what it needs.
function planned(plan: Plan, item: string, bp: Blueprint, mixed: boolean): Report {
  const { amount, unit, capacity, placed, extra, machine } = plan
  const met = capacity + 1e-9 >= amount
  const missing = `${extra} × ${itemTitle(machine)}`
  const assumption =
    machine === 'electric-mining-drill'
      ? 'Counts all drills on this ore.'
      : machine === 'electric-furnace'
        ? 'Counts all furnaces on this recipe.'
        : 'Base speed with full supply.'
  return {
    icon: plan.item,
    item,
    headline: headlineFor(plan, capacity),
    progress: progressFor(plan, capacity, mixed),
    status: met
      ? mixed
        ? undefined
        : { tone: 'ok', title: 'Target met at full supply' }
      : {
          tone: 'short',
          title: (placed ? 'Add ' : 'Needs ') + missing,
          note: placed ? `to reach ${fmt(amount)}/${unit}` : '',
        },
    brief: {
      value: labelFor(plan, capacity),
      text: met ? 'Target met at full supply' : 'Needs ' + missing,
      tone: met ? 'ok' : 'short',
      alert: !met && bp.entities?.length ? 'Needs ' + missing : '',
    },
    feeds: [],
    details: [],
    notes: [method(plan), assumption + ' No modules.'].filter(Boolean).join('\n'),
    limits: [],
  }
}

// A layout with supplies shows what they allow and which one runs out first.
function supplied(
  output: PageProduction & { model: Model },
  bp: Blueprint,
  mixed: boolean,
): Report {
  const {
    model,
    target,
    summary,
    rate,
    value,
    values,
    capacity,
    raw,
    bottlenecks,
    consumption,
    limitingItems,
    each,
  } = output
  const { fields, scope, costs, key } = model
  const research = key === 'research'
  const item = (i: number) => model.inputItems?.[i] ?? fieldItems[plain(fields[i][0])]
  const met = !!target && value + 1e-9 >= target.amount
  const required = target ? target.amount / (target.unit === 's' ? 1 : 60) : model.cap
  const goalRate = (target && !met ? required : model.cap) ?? 0
  const limited = bottlenecks.length > 0
  const tight = fields.map(
    ([name]) =>
      bottlenecks.includes(name) ||
      (name === 'Crude oil' && bottlenecks.includes('Gas after sulfur')),
  )
  const first = tight.indexOf(true)
  const short = (costs ?? []).filter((cost, i) => values[i] + eps < goalRate * cost).length
  const simple = target && !scope && key !== 'four' && !extracting(target)

  let note = ''
  if (first >= 0 && costs && short && goalRate <= (model.cap ?? 0) + eps) {
    const full = fmt(goalRate) + '/s'
    const more = fmt(goalRate * costs[first] - values[first])
    note =
      short > 1
        ? `${short} inputs are too low for ${full}`
        : `Add ${more} ${plain(fields[first][0]).toLowerCase()}/s to reach ${full}`
  } else if (raw! > rate + eps) {
    note = `Drills can supply ${fmt(raw!)}/s. The belt carries ${fmt(rate)}/s.`
  } else if (limited && rate + eps >= capacity) {
    note = 'Another machine on this page is waiting for input'
  } else if (limited && capacity) {
    note = `Output is ${fmt(rate)}/s of a possible ${fmt(capacity)}/s`
  } else if (target && !met && target.extra && simple) {
    note = `Add ${target.extra} × ${itemTitle(target.machine)}`
  } else if (target && !met && target.machine === 'pumpjack') {
    note = 'Check the total field yield and mining productivity.'
  }
  const idle = !capacity || model.cap === 0
  const dry = !!model.wells && !model.yield
  if (idle) note = dry ? 'Set the total field yield' : 'A machine in this recipe chain is missing'
  const cause =
    bottlenecks.map(plain).join(' + ') ||
    (idle ? (dry ? 'Oil field' : 'Missing machines') : target && !met ? 'Machine capacity' : '')
  const comparison =
    target && (met ? 'Target met' : `${fmt(target.amount - value)}/${target.unit} short`)
  const text = cause ? 'Bottleneck · ' + cause : 'At capacity'

  return {
    icon: summary.icon,
    item: summary.item,
    headline: target ? headlineFor(target, value) : { value: fmt(rate), unit: ` / s${each}` },
    progress: target
      ? progressFor(target, value, mixed)
      : capacity
        ? { max: capacity, value: rate, met: !limited && !mixed, name: 'Share of full speed' }
        : undefined,
    status:
      mixed && !cause
        ? undefined
        : {
            tone: cause ? 'short' : 'ok',
            title: cause ? text : (comparison ?? text),
            note: join([cause && !mixed && comparison, note]),
          },
    brief: {
      value: target ? labelFor(target, value) : summary.out,
      text: comparison || text,
      tone: cause ? 'short' : 'ok',
      alert: cause && bp.entities?.length ? text : '',
    },
    feeds: fields.map(([name, full], i): Feed => {
      const goal = consumption ? full : goalRate * (costs?.[i] ?? 0)
      const low = values[i] + eps < goal
      return {
        label: name,
        item: item(i),
        value: values[i],
        full,
        min: research && i === 0 ? 1 : 0,
        max: name === 'Active drills' ? full : undefined,
        perSecond: research ? i === 2 : model.drills == null,
        tight: tight[i],
        need:
          costs || consumption
            ? {
                share: goal ? Math.min(1, values[i] / goal) : 1,
                low,
                text: low
                  ? `${target && !met && !consumption ? 'Target' : 'Full speed'} needs ${fmt(goal)}/s`
                  : `Uses ${fmt(consumption ? consumption[i] : rate * costs![i])}/s`,
              }
            : undefined,
      }
    }),
    details: output.details.filter(([name]) => !(name === 'Lab capacity' && !limited)),
    notes: join([
      notesFor(model),
      !isMine(bp) && !research && key !== 'plastic' && 'Recipe limits, no modules.',
    ]),
    limits: limitingItems ?? tight.flatMap((on, i) => (on && item(i) ? [item(i)!] : [])),
  }
}

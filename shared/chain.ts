// Follow a target back to raw materials. Each step says what to build and what it eats.
import { parts, resources } from './data'
import type { Flow, Goal } from './goals'
import { processes, sources } from './processes'

export type Step = {
  item: string
  // Units per second
  rate: number
  via: string
  machine: string
  count: number
  inputs: Flow[]
}
const isRaw = (item: string) =>
  resources.has(item) || item === 'water' || !sources.has(item) || item === 'steam'

export function planChain(goal: Goal, supplied: string[] = []) {
  const order: string[] = []
  const state = new Map<string, 'open' | 'done'>()
  const supply = new Set(supplied)
  const processOf = (item: string) =>
    processes.get((item === goal.item && goal.via) || sources.get(item)![0])!
  const stop = (item: string) => item !== goal.item && (supply.has(item) || isRaw(item))
  function visit(item: string) {
    if (stop(item) || state.get(item) === 'done') return
    if (state.get(item) === 'open') {
      // A recipe loop needs a supply from outside, such as uranium for enrichment.
      supply.add(item)
      return
    }
    state.set(item, 'open')
    for (const input of Object.keys(processOf(item).inputs)) visit(input)
    state.set(item, 'done')
    order.unshift(item)
  }
  visit(goal.item)
  const needs = new Map([[goal.item, goal.unit === 's' ? goal.amount : goal.amount / 60]])
  const steps: Step[] = []
  for (const item of order) {
    const rate = needs.get(item)
    if (!rate) continue
    const process = processOf(item)
    const crafts = rate / process.outputs[item]
    const speed = process.machines.get(process.machine)! / process.seconds
    const inputs = Object.entries(process.inputs).map(([id, n]) => ({ item: id, rate: n * crafts }))
    for (const input of inputs) needs.set(input.item, (needs.get(input.item) ?? 0) + input.rate)
    steps.push({
      item,
      rate,
      via: process.id,
      machine: process.machine,
      count: Math.ceil(crafts / speed - 1e-9),
      inputs,
    })
  }
  const made = new Set(steps.map((step) => step.item))
  const raw = [...needs]
    .filter(([item]) => !made.has(item) || supply.has(item))
    .map(([item, rate]) => {
      const process = resources.has(item) ? processes.get(item) : undefined
      const each =
        process &&
        process.machines.get(process.machine)! * (process.outputs[item] / process.seconds)
      return {
        item,
        rate,
        ...(process && { machine: process.machine, count: Math.ceil(rate / each! - 1e-9) }),
      }
    })
  const shared = steps.some((step) => Object.keys(processes.get(step.via)!.outputs).length > 1)
  return { steps, raw, shared }
}
export const beltSpeed = (name: string) => parts.get(name)?.throughput || 0

// Things worth fixing before a layout goes into the game.
import { directionOf, hasRecipe, isArm, rect } from './blueprint'
import { parts } from './data'
import { fluidNetwork } from './fluids'
import { at } from './layout'
import { formatRate, pageProduction } from './rates'
import type { Blueprint, Entity, Preferences, Rect, Root } from './types'
import { networks, wireReach } from './wires'

// Tiles a pole powers in each direction from its center.
export const supplyReach: Record<string, number> = {
  'small-electric-pole': 2.5,
  'medium-electric-pole': 3.5,
  'big-electric-pole': 2,
  substation: 9,
}
const unpowered = /^(burner-|stone-furnace|steel-furnace|offshore-pump|boiler)/
const needsPower = (name: string) =>
  !unpowered.test(name) &&
  (isArm(name) || name === 'small-lamp' || name === 'laser-turret' || !!parts.get(name)?.power)

const some = (entities: Entity[]) =>
  entities.slice(0, 4).map(at).join('; ') +
  (entities.length > 4 ? `; and ${entities.length - 4} more` : '')

export function checkLayout(bp: Blueprint) {
  const entities = bp.entities || []
  const found: string[] = []
  const covered = entities.flatMap((e): Rect[] => {
    const d = supplyReach[e.name]
    return d ? [{ x: e.position.x - d, y: e.position.y - d, w: d * 2, h: d * 2 }] : []
  })
  const dark = entities.filter((e) => {
    if (!needsPower(e.name)) return false
    const r = rect(e)
    return !covered.some(
      (a) => r.x < a.x + a.w && r.x + r.w > a.x && r.y < a.y + a.h && r.y + r.h > a.y,
    )
  })
  if (dark.length)
    found.push(
      covered.length
        ? `Outside every pole's supply area: ${some(dark)}`
        : `No power poles. ${dark.length} parts need power, unless this goes inside a Factorissimo building`,
    )
  const separate = networks(bp).count()
  if (separate > 1) found.push(`The power poles form ${separate} separate networks`)

  const taken = new Set<string>()
  for (const e of entities) {
    if (isArm(e.name) || wireReach(e.name) || e.name.startsWith('pipe')) continue
    const r = rect(e)
    for (let x = Math.floor(r.x); x < r.x + r.w; x++)
      for (let y = Math.floor(r.y); y < r.y + r.h; y++) taken.add(x + ',' + y)
  }
  const idle = entities.filter((e) => {
    if (!isArm(e.name)) return false
    const reach = e.name === 'long-handed-inserter' ? 2 : 1
    const angle = (directionOf(e) * Math.PI) / 8
    return [reach, -reach].some((n) => {
      const x = Math.floor(e.position.x + Math.round(Math.sin(angle)) * n)
      const y = Math.floor(e.position.y - Math.round(Math.cos(angle)) * n)
      return !taken.has(x + ',' + y)
    })
  })
  if (idle.length) found.push(`Nothing to take from or drop onto: ${some(idle)}`)
  const blank = entities.filter((e) => hasRecipe(e.name) && !parts.get(e.name)?.fixed && !e.recipe)
  if (blank.length) found.push(`No recipe set: ${some(blank)}`)
  const { mixed, conflicts } = fluidNetwork(entities)
  if (mixed.size) found.push(`Pipes mix ${[...mixed].join(' and ')}: ${some([...conflicts])}`)
  return found
}

// What a page makes and what holds it back, in words an agent can pass on.
export function pageReport(root: Root, bp: Blueprint, page: number, preferences: Preferences) {
  const { target, ...result } = pageProduction(root, bp, page, preferences)
  const lines: string[] = []
  if (result.model) {
    const { model, values, summary } = result
    const settings = model.key === 'research' || model.drills != null
    const fields = model.fields.map(([name], i) =>
      settings ? `${name} ${formatRate(values[i])}` : `${formatRate(values[i])}/s ${name}`,
    )
    lines.push(`${model.key === 'research' ? 'Uses' : 'Makes'} ${summary.out} ${summary.item}`)
    if (fields.length) lines.push((settings ? 'Assumes ' : 'Fed ') + fields.join(', '))
    const details = result.details.flatMap(([name, value, unit]) =>
      value == null ? [] : [`${formatRate(value)}${unit} ${name}`],
    )
    // On a page of several products these are the others, with whatever is left over.
    if (details.length)
      lines.push((model.key === 'chain' ? 'Also makes ' : 'Details: ') + details.join(', '))
    if (result.bottlenecks.length) lines.push('Bottleneck: ' + result.bottlenecks.join(', '))
  }
  if (target) {
    const wanted = `${formatRate(target.amount)}/${target.unit} ${target.item}`
    lines.push(
      target.capacity + 1e-9 >= target.amount
        ? `Target met: ${wanted}`
        : `Target ${wanted}: the machines make ${formatRate(target.capacity)}/${target.unit}. ` +
            `Add ${target.extra} ${target.machine}`,
    )
  }
  return lines
}

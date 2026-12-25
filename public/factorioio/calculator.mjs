import { parts, recipes, resources } from './base.mjs'
import { label } from './core.mjs'
import { goalText } from './goals.mjs'
import { glyph } from './icons.mjs'
import {
  pageProduction,
  partRates,
  isMine,
  labBonuses,
  miningBonus,
  formatRate as fmt,
  itemTitle as title,
} from './rates.mjs'
import { itemIcon } from './art.mjs'

const panel = document.querySelector('#calculator')
const el = (selector) => panel.querySelector(selector)
const row = ([name, value, unit]) =>
  '<div class="rate-row"><span>' +
  name +
  '</span><b>' +
  (value == null ? '' : fmt(value)) +
  (unit.startsWith('/') || unit === '%' ? '' : ' ') +
  unit +
  '</b></div>'

export function partDetails(entity, target, settings) {
  const { rows, upgrades, process, unlock } = partRates(entity, target, settings)
  if (!rows.length) return ''
  const heading = entity.name.endsWith('inserter') ? 'Inserter research' : 'With one speed module'
  const note = process
    ? 'Full speed · ' + (method(process) || 'Base recipe')
    : unlock && 'Unlock · ' + label(unlock)
  return (
    '<div class="part-rates">' +
    rows.map(row).join('') +
    (note ? '<p>' + note + '</p>' : '') +
    (upgrades.length
      ? '<details><summary>' + heading + '</summary>' + upgrades.map(row).join('') + '</details>'
      : '') +
    '</div>'
  )
}

// Match calculator fields to game items for icons and the port highlight on the canvas.
const fieldItems = new Map(
  Object.entries({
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
  }),
)
const plain = (label) => label.replace(/ \(.*\)$/, '')
const status = (tone, title, note = '') =>
  '<div class="status" data-tone="' +
  tone +
  '">' +
  glyph(tone === 'short' ? 'alert' : 'check', 17) +
  '<div><b>' +
  title +
  '</b>' +
  (note ? '<small>' + note + '</small>' : '') +
  '</div></div>'

// Pointing at an input marks its ports. Otherwise the current bottleneck stays marked.
function watchPorts(spotlight, rest) {
  for (const line of panel.querySelectorAll('[data-item]')) {
    line.onpointerenter = line.onfocus = () => spotlight(line.dataset.item)
    line.onpointerleave = line.onblur = () => spotlight(rest())
    for (const input of line.querySelectorAll('input')) {
      input.onfocus = line.onfocus
      input.onblur = line.onblur
    }
  }
}

const changeTarget = `<button id="changeTarget" title="Edit target" aria-label="Edit target">${glyph('pen', 16)}</button>`

function comparison({ amount, unit }, value, mixed) {
  const complete = value + 1e-9 >= amount
  const text = complete ? 'Target met' : fmt(amount - value) + '/' + unit + ' short'
  const html = `<strong>${fmt(value)}</strong><span> of ${fmt(amount)} / ${unit}</span>
    ${unit === 'min' ? '<em>' + fmt(value / 60) + '/s</em>' : ''}
    <progress max="${amount}" value="${Math.min(amount, value)}" aria-label="Target progress" class="${complete && !mixed ? 'met' : ''}"></progress>`
  const label = fmt(value) + ' of ' + fmt(amount) + '/' + unit
  return { complete, text, html, label, tone: complete ? 'ok' : 'short' }
}

const extracting = (plan) => resources.has(plan.via)
function stamp(plan) {
  const { machine, item, placed, each, capacity, needed, extra } = plan
  const mixed = Math.abs(placed * each - capacity) > 1e-7
  const count =
    placed && extracting(plan)
      ? fmt(placed) + ' placed'
      : mixed
        ? '+' + fmt(extra)
        : fmt(placed) + ' / ' + fmt(needed)
  return `<h3>Machines</h3>
    <button id="stamp" class="rate-row" title="Place ${title(machine)} · ${title(item)}">
      ${itemIcon(machine, 26)}<span>${title(machine)}</span><b>${count}</b>${glyph('plus', 15)}
    </button>`
}

function placement({ machine, recipe }, place) {
  return () => place({ name: machine, direction: 0, ...(recipe ? { recipe } : {}) })
}

function method({ seed, via, id, unlock, average, machine, item, payload }) {
  const recipe = via || id
  const charge = Object.entries(seed).map(([key, n]) => n + ' ' + label(key).toLowerCase())
  return [
    via && via !== item && label(via),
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

function showGoal({ target: plan, summary }, bp, place, generate, report, spotlight, mixed) {
  const { machine, inputs, outputs, amount, unit, capacity, placed, item, extra } = plan
  const products = outputs.filter((o) => o.item !== item)
  const flows = (heading, rows) =>
    rows.length
      ? '<h3>' +
        heading +
        '<span>per second</span></h3>' +
        rows
          .map(
            ({ item, rate }) =>
              '<div class="rate-row" data-item="' +
              item +
              '">' +
              itemIcon(item, 24) +
              '<span>' +
              title(item) +
              '</span><b>' +
              fmt(rate / (unit === 's' ? 1 : 60)) +
              '/s</b></div>',
          )
          .join('')
      : ''
  const progress = comparison(plan, capacity, mixed)
  const canBuild =
    plan.inline && !bp.entities?.length && !bp.tiles?.length && !bp.description && !bp.wires?.length
  const machineLabel = title(machine)
  const assumption =
    machine === 'electric-mining-drill'
      ? 'Counts all drills on this ore.'
      : machine === 'electric-furnace'
        ? 'Counts all furnaces on this recipe.'
        : 'Base speed with full supply.'
  const missing = extra + ' × ' + machineLabel
  panel.innerHTML = `
    <div class="rate-title">${itemIcon(item, 30)}<b>${summary.item}</b>${changeTarget}</div>
    <output id="result">${progress.html}</output>
    ${progress.complete ? (mixed ? '' : status('ok', 'Target met at full supply')) : status('short', (placed ? 'Add ' : 'Needs ') + missing, placed ? 'to reach ' + fmt(amount) + '/' + unit : '')}
    ${stamp(plan)}
    ${canBuild ? '<button id="generate" class="outline wide">Build line</button>' : ''}
    ${flows('Inputs needed', inputs)}
    ${flows('Also produces', products)}
    ${method(plan) ? '<p>' + method(plan) + '</p>' : ''}
    <p>${assumption} No modules.</p>`
  const start = placement(plan, place)
  el('#stamp').onclick = start
  if (canBuild) el('#generate').onclick = generate
  watchPorts(spotlight, () => null)
  spotlight(null)
  report({
    item,
    value: progress.label,
    text: progress.complete ? 'Target met at full supply' : 'Needs ' + missing,
    alert: !progress.complete && bp.entities?.length ? 'Needs ' + missing : '',
    tone: progress.tone,
    goal: { text: goalText({ ...plan, via: undefined }), missing, machineLabel, start },
    build: canBuild ? generate : null,
  })
}

// Blueprints don't include resource patches or furnace recipes. Keep these
// assumptions on the page, separate from the entities exported to Factorio.
function siteControls(bp, { target, model }, prefs, change) {
  const host = el('#siteSettings')
  const machines = new Set(bp.entities?.map((e) => e.name))
  function control(text, key, value, options) {
    const row = document.createElement('label')
    row.className = 'presets'
    row.textContent = text
    const input = document.createElement(options ? 'select' : 'input')
    if (options) {
      input.add(new Option('Choose…', ''))
      for (const id of options) input.add(new Option(label(id), id))
    } else {
      input.type = 'number'
      input.min = 0
      input.max = 1e9
      input.step = key === 'fieldYield' ? 'any' : 1
    }
    input.value = value ?? ''
    input.onchange = () => {
      if (!input.value) delete prefs[key]
      else if (options) prefs[key] = input.value
      else prefs[key] = Math.max(0, Math.min(input.valueAsNumber, 1e9))
      change()
    }
    input.onkeydown = (e) => {
      if (e.key === 'Enter') input.blur()
    }
    row.append(input)
    host.append(row)
  }
  const here = [...machines].map((id) => parts.get(id))
  if (
    here.some((p) => p?.kind === 'furnace') &&
    target?.machine !== 'electric-furnace' &&
    !['brick', 'steel'].includes(model?.key)
  )
    control(
      'All furnaces',
      'smelting',
      prefs.smelting,
      [...recipes.keys()].filter((id) => recipes.get(id).category === 'smelting'),
    )
  if (
    here.some((p) => p?.resources?.includes('basic-solid')) &&
    !isMine(bp) &&
    target?.machine !== 'electric-mining-drill'
  )
    control(
      'Drill resource',
      'resource',
      prefs.resource,
      [...resources.keys()].filter((id) => {
        const r = resources.get(id)
        return (
          r.category === 'basic-solid' &&
          (!Object.keys(r.inputs).length || machines.has('electric-mining-drill'))
        )
      }),
    )
  if (model?.wells)
    control(
      'Total yield % · ' + model.wells + (model.wells === 1 ? ' well' : ' wells'),
      'fieldYield',
      model.yield,
    )
  if (model?.level != null) control('Mining productivity level', 'miningLevel', model.level)
}

// Only the local draft stores these inputs. The blueprint data is left untouched.
export function showRates({
  mixed,
  root,
  bp,
  page,
  preferences,
  save,
  togglePatch,
  place,
  generate,
  report,
  spotlight,
}) {
  const output = pageProduction(root, bp, page, preferences)
  const { model, key, target } = output
  if (target && !model) return showGoal(output, bp, place, generate, report, spotlight, mixed)
  const rerender = () =>
    showRates({
      mixed,
      root,
      bp,
      page,
      preferences,
      save,
      togglePatch,
      place,
      generate,
      report,
      spotlight,
    })
  const scroll = panel.scrollTop
  const prefs = (preferences[key] ??= {})
  const site = () =>
    siteControls(bp, output, prefs, () => {
      rerender()
      save()
    })
  if (!model) {
    panel.innerHTML =
      '<div id="siteSettings"></div><p>Choose Set target in the blueprint menu to plan a line. Set a machine recipe to see production rates.</p>'
    site()
    spotlight(null)
    report(null)
    return
  }
  const { fields, scope, crude } = model
  const fieldItem = (i) => model.inputItems?.[i] || fieldItems.get(plain(fields[i][0]))
  const { item, icon } = output.summary
  const twins = key === 'pair'
  const four = key === 'four'
  const brick = key === 'brick'
  const mine = isMine(bp)
  const research = model.key === 'research'
  const inputs = (prefs[output.slot] ??= [])
  const description =
    research && bp.label === 'Research | 165 labs'
      ? 'W5 · Blue + military (separate lanes)\nW6 · Green + red (separate lanes)'
      : mine
        ? 'Match the yellow tile to the bottom center of the top-left drill. Power the pole below the west exit.'
        : bp.description
  const selector = four
    ? '<div class="rate-switch">' +
      [
        ['bus', 'Bus'],
        ['basic', 'Basic oil'],
        ['cracking', 'Cracking'],
      ]
        .map(
          ([mode, name]) =>
            `<button data-oil="${mode}" aria-pressed="${mode === model.mode}">${name}</button>`,
        )
        .join('') +
      '</div>'
    : model.switchOil
      ? '<div class="rate-switch"><button id="plastic" aria-pressed="' +
        !crude +
        '">Plastic</button><button id="crude" aria-pressed="' +
        !!crude +
        '">Crude oil</button></div>'
      : ''
  const supportsField = model.switchOil && crude
  // Research and mining fields carry their own units.
  const perSecond = (i) => (research ? i === 2 : model.drills == null)
  const resetLabel =
    research ||
    (four && model.mode !== 'bus') ||
    model.key === 'plastic' ||
    model.key === 'oil' ||
    model.drills != null
      ? 'Reset'
      : 'Full supply'
  panel.innerHTML =
    '<div class="rate-title">' +
    itemIcon(icon, 30) +
    '<b>' +
    item +
    '</b>' +
    (target ? changeTarget : '') +
    (scope ? '<small>' + scope + ' combined</small>' : '') +
    '</div>' +
    '<output id="result" aria-live="polite"></output><div id="limit"></div><div id="siteSettings"></div>' +
    (target?.placed && !scope && !four ? stamp(target) : '') +
    (four && description ? '<p id="hookup"></p>' : '') +
    '<h3' +
    (fields.length ? '' : ' hidden') +
    '>' +
    (research ? 'Research' : model.drills != null ? 'Mining' : 'Inputs') +
    '<button id="resetRate">' +
    resetLabel +
    '</button></h3>' +
    selector +
    fields
      .map(([label, initial], i) => {
        const id = fieldItem(i)
        return (
          '<div class="feed"' +
          (id ? ' data-item="' + id + '"' : '') +
          '><label>' +
          (id ? itemIcon(id, 24) : '') +
          '<span>' +
          label +
          '</span><span class="amount"><input type="number" min="' +
          (research && i === 0 ? 1 : 0) +
          '" ' +
          (label === 'Active drills' ? 'max="' + initial + '" step="1"' : 'step="any"') +
          ' inputmode="decimal" value="' +
          output.values[i] +
          '">' +
          (perSecond(i) ? '<small>/s</small>' : '') +
          '</span></label><div class="need" hidden><progress max="1"></progress><small></small></div></div>'
        )
      })
      .join('') +
    (research || model.drills != null
      ? '<label class="presets">Research level<select id="researchLevel"></select></label>'
      : '') +
    (supportsField || brick
      ? '<div class="presets"><span>Try</span>' +
        (supportsField ? '<button id="field">37.8 crude/s</button>' : '') +
        (brick ? '<button id="quarry">32 drills</button>' : '') +
        '</div>'
      : '') +
    (mine
      ? '<button id="patch" class="outline wide" aria-pressed="' +
        (preferences.patch !== false) +
        '">Estimated patch</button>'
      : '') +
    (!four && description ? '<h3>Hookup</h3><p id="hookup"></p>' : '') +
    (twins ? '<div id="perSide"></div>' : '') +
    '<h3>Details</h3><div id="rateDetails"></div><p id="formula"></p>'
  site()
  if (el('#stamp')) el('#stamp').onclick = placement(target, place)
  if (description) el('#hookup').textContent = description
  if (mine)
    el('#patch').onclick = () => {
      preferences.patch = preferences.patch === false
      el('#patch').setAttribute('aria-pressed', String(preferences.patch))
      togglePatch()
      save()
    }
  for (const option of panel.querySelectorAll('[data-oil]')) {
    option.onclick = () => {
      prefs.oilMode = option.dataset.oil
      rerender()
      save()
    }
  }
  const notes = {
    four:
      model.mode === 'bus'
        ? 'One set uses all four colors. Allow 16 MW for both buildings.'
        : 'Oil estimate for red chips and sulfur. Assumes all gas goes to science.',
    research: 'Lab research speed increases pack use. Assumes one of each required pack per unit.',
    brick: 'Two stone per brick. Mine exits share 30 stone/s. Twin science uses 7.5 bricks/s.',
    steel: 'Each plate uses 5 iron and 0.18 coal. Twin science takes 1.875 steel/s.',
    plastic: 'Basic oil. All gas goes to plastic.',
    mine: model.burners
      ? 'Burner drills yield 0.25/s. Electric drills count first when only some are active.'
      : '0.5/s per drill at 90 kW. Mining productivity adds 0.05/s per level. ' +
        (model.exits === 2
          ? 'Both exits share one red belt. A single open exit can carry 30/s.'
          : model.exits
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
        : fields.some(([s]) => s === 'Water')
          ? 'Reserves gas for 1 sulfur per 4 red circuits.'
          : ''),
  }
  el('#formula').textContent = [
    model.note ||
      (model.wells
        ? 'Use the sum of all well percentages.'
        : model.process && method(model.process)) ||
      notes[model.key],
    !mine && !research && model.key !== 'plastic' && 'Recipe limits, no modules.',
  ]
    .filter(Boolean)
    .join(' · ')
  el('#formula').hidden = !el('#formula').textContent
  const controls = [...panel.querySelectorAll('.feed input')]
  const levels = el('#researchLevel')
  if (levels) {
    const bonuses = research ? labBonuses : Array.from({ length: 11 }, (_, i) => i * miningBonus)
    for (const [level, bonus] of bonuses.entries())
      levels.add(new Option(level + ' (+' + bonus + '%)', bonus))
    levels.add(new Option(research ? 'Custom %' : 'Other level…', 'custom'))
    levels.onchange = () => {
      if (levels.value === 'custom') return controls[1].select()
      controls[1].value = levels.value
      controls[1].oninput()
    }
  }
  const seconds = target?.unit === 's' ? 1 : 60
  const required = target ? target.amount / seconds : model.cap
  let bottleneck = null
  function refresh({
    rate,
    value,
    bottlenecks,
    capacity,
    raw,
    details,
    summary,
    values,
    consumption,
    limitingItems,
  }) {
    if (levels) {
      levels.value = String(Number(values[1]))
      if (levels.selectedIndex < 0) levels.value = 'custom'
    }
    const limited = bottlenecks.length > 0
    const tight = fields.map(
      ([name]) =>
        bottlenecks.includes(name) ||
        (name === 'Crude oil' && bottlenecks.includes('Gas after sulfur')),
    )
    const first = tight.indexOf(true)
    const eps = 1e-6
    const progress = target && comparison(target, value, mixed)
    const goalRate = progress?.complete ? model.cap : required
    const short = (model.costs || []).filter(
      (cost, i) => Number(values[i]) + eps < goalRate * cost,
    ).length
    el('#result').innerHTML = progress
      ? progress.html
      : `<strong>${fmt(rate)}</strong><span> / s${output.each}</span>` +
        (capacity
          ? `<progress max="${capacity}" value="${rate}" class="${limited || mixed ? '' : 'met'}" aria-label="Share of full speed"></progress>`
          : '')
    let note = ''
    if (first >= 0 && model.costs && short && goalRate <= model.cap + eps) {
      const full = fmt(goalRate) + '/s'
      const more = goalRate * model.costs[first] - Number(values[first])
      note =
        short > 1
          ? short + ' inputs are too low for ' + full
          : 'Add ' + fmt(more) + ' ' + plain(fields[first][0]).toLowerCase() + '/s to reach ' + full
    } else if (raw > rate + eps) {
      note = 'Drills can supply ' + fmt(raw) + '/s. The belt carries ' + fmt(rate) + '/s.'
    } else if (limited && rate + eps >= capacity) {
      note = 'Another machine on this page is waiting for input'
    } else if (limited && capacity) {
      note = 'Output is ' + fmt(rate) + '/s of a possible ' + fmt(capacity) + '/s'
    } else if (
      progress &&
      !progress.complete &&
      target.extra &&
      !scope &&
      !four &&
      !extracting(target)
    ) {
      note = 'Add ' + target.extra + ' × ' + title(target.machine)
    } else if (progress && !progress.complete && target.machine === 'pumpjack') {
      note = 'Check the total field yield and mining productivity.'
    }
    const idle = !capacity || model.cap === 0
    if (idle)
      note =
        model.wells && !model.yield
          ? 'Set the total field yield'
          : 'A machine in this recipe chain is missing'
    const cause =
      bottlenecks.map(plain).join(' + ') ||
      (idle
        ? model.wells && !model.yield
          ? 'Oil field'
          : 'Missing machines'
        : progress && !progress.complete
          ? 'Machine capacity'
          : '')
    const text = cause ? 'Bottleneck · ' + cause : 'At capacity'
    const tone = cause ? 'short' : 'ok'
    el('#limit').innerHTML =
      mixed && !cause
        ? ''
        : status(
            tone,
            cause ? text : progress?.text || text,
            [cause && !mixed && progress?.text, note].filter(Boolean).join(' · '),
          )
    panel.querySelectorAll('.feed').forEach((feed, i) => {
      feed.classList.toggle('tight', tight[i])
      const need = feed.querySelector('.need')
      need.hidden = !model.costs && !consumption
      if (need.hidden) return
      const goal = consumption ? fields[i][1] : goalRate * model.costs[i],
        value = Math.max(0, Number(values[i]) || 0)
      const low = value + eps < goal
      const bar = need.querySelector('progress')
      bar.value = goal ? Math.min(1, value / goal) : 1
      bar.className = low ? '' : 'met'
      bar.setAttribute('aria-label', fields[i][0] + ' supply')
      need.querySelector('small').textContent = low
        ? (target && !progress.complete && !consumption ? 'Target needs ' : 'Full speed needs ') +
          fmt(goal) +
          '/s'
        : 'Uses ' + fmt(consumption ? consumption[i] : rate * model.costs[i]) + '/s'
    })
    el('#resetRate').hidden = values.every((v, i) => Number(v) === fields[i][1])
    bottleneck =
      limitingItems || tight.flatMap((on, i) => (on && fieldItem(i) ? [fieldItem(i)] : []))
    el('#rateDetails').innerHTML = details
      .filter(([name]) => !(name === 'Lab capacity' && !limited))
      .map(row)
      .join('')
    if (twins)
      el('#perSide').innerHTML = [
        ['W1, W6 · copper', rate, '/s each'],
        ['W2, W5 · iron', rate, '/s each'],
        ['W3, W4 · copper', 1.5 * rate, '/s each'],
        ['N, S · plastic', rate, '/s each'],
      ]
        .map(row)
        .join('')
    const active = document.activeElement?.closest?.('#calculator [data-item]')
    spotlight(active?.dataset.item || bottleneck)
    report({
      item: icon,
      via: model.process?.id,
      value: progress?.label ?? summary.out,
      text: progress?.text ?? text,
      tone,
      alert: cause && bp.entities?.length ? text : '',
    })
  }
  watchPorts(spotlight, () => bottleneck)
  controls.forEach((c, i) => {
    c.oninput = () => {
      if (c.max !== '' && Number(c.value) > Number(c.max)) c.value = c.max
      inputs[i] = Math.max(Number(c.min), Number(c.value) || 0) * output.scale(i)
      refresh(output.calculate(controls.map((control) => control.value)))
      save()
    }
    c.onchange = () => {
      c.value = inputs[i] == null ? fields[i][1] : inputs[i] / output.scale(i)
    }
  })
  function reset(crudeMode, useField = false) {
    prefs.crude = crudeMode
    prefs[output.slot] =
      useField || crudeMode !== crude ? [inputs[0], inputs[1], crudeMode ? 37.8 : null] : []
    rerender()
    save()
  }
  el('#resetRate').onclick = () => reset(crude)
  if (brick)
    el('#quarry').onclick = () => {
      // 32 electric drills at base speed. Only older brick floors require coal.
      const stone = 32 * 0.5
      prefs.values = fields.length === 1 ? [stone] : [stone, (stone / 2) * 0.036]
      rerender()
      save()
    }
  if (model.switchOil) {
    el('#plastic').onclick = () => crude && reset(false)
    el('#crude').onclick = () => !crude && reset(true, true)
    if (el('#field')) el('#field').onclick = () => reset(true, true)
  }
  refresh(output)
  panel.scrollTop = scroll
}

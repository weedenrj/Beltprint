import { useState } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { label } from '../../shared/blueprint'
import { parts, recipes, resources } from '../../shared/data'
import { goalItems, goalText } from '../../shared/goals'
import type { Flow, Plan } from '../../shared/goals'
import { formatRate as fmt, isMine, itemTitle, labBonuses, miningBonus } from '../../shared/rates'
import type { Detail } from '../../shared/rates'
import type { PageSettings } from '../../shared/types'
import { Glyph } from '../glyphs'
import { TargetForm } from '../TargetForm'
import { Icon, IconButton } from '../ui'
import { useEditor } from './context'
import { RateRow } from './Inspector'
import { extracting } from './report'
import type { Feed, Report } from './report'

// The result and what limits it, even while the panel is closed.
export function RatesButton({ bar }: { bar?: boolean }) {
  const editor = useEditor()
  const { panel, report } = editor
  const brief = report?.brief
  const alert = brief?.alert
  const named = (panel && !alert) || (!bar && !brief)
  return (
    <button
      type="button"
      className={['summary', bar ? 'bottom' : 'top', alert && 'warning'].filter(Boolean).join(' ')}
      data-tone={brief?.tone}
      title="Production panel (I)"
      aria-expanded={panel}
      aria-controls="production"
      onClick={() => editor.showPanel()}
    >
      {!bar && !alert && <Glyph id="io" />}
      {named ? (
        <span className="name">Production</span>
      ) : (
        <>
          <span className="sr-only">Production panel.</span>
          {!brief && <span>No rate estimate</span>}
          {brief && !alert && <Icon name={report.icon} size={22} />}
          {alert && (
            <>
              <Glyph id="alert" size={19} />
              <span>{alert}</span>
            </>
          )}
          {brief && <b>{brief.value}</b>}
          {brief && !alert && <span>{brief.text}</span>}
        </>
      )}
      {bar && <Glyph id={panel ? 'down' : 'up'} />}
    </button>
  )
}

export function Panel() {
  const editor = useEditor()
  const { mixed } = editor.plumbing
  if (!editor.panel) return null
  return (
    <aside id="production" aria-label="Production">
      <div className="line">
        <h2>Production</h2>
        <IconButton
          glyph="close"
          label="Close panel"
          onClick={() => {
            editor.showPanel(false)
            editor.focus()
          }}
        />
      </div>
      {editor.targeting && <Target />}
      {mixed.size > 0 && (
        <div className="status" data-tone="short" role="alert">
          Separate the highlighted connections for {[...mixed].map(label).join(' and ')}. Rates
          assume separate pipes.
        </div>
      )}
      <div className="calculator scroll" key={editor.page}>
        {editor.report ? <Rates report={editor.report} /> : <NoRates />}
      </div>
    </aside>
  )
}

function Target() {
  const editor = useEditor()
  const { goal, report, production } = editor
  // Without a target yet, suggest what the page already makes.
  const made = report && goalItems.includes(report.icon)
  const start = goal ?? (made ? { item: report.icon, via: production.model?.process?.id } : null)
  const done = () => {
    editor.targeting = false
    editor.refresh()
    editor.focus()
  }
  return (
    <div className="goal">
      <h3>
        Target
        {goal && (
          <button type="button" onClick={() => editor.setGoal('')}>
            Remove
          </button>
        )}
        <button type="button" onClick={done}>
          Cancel
        </button>
      </h3>
      <TargetForm
        focus
        start={start}
        verb={goal ? 'Update' : 'Set target'}
        onSubmit={(goal) => {
          editor.setGoal(goalText(goal))
          editor.focus()
        }}
      />
    </div>
  )
}

function NoRates() {
  const editor = useEditor()
  return (
    <>
      <SiteSettings />
      <p>Set a target to plan a line, or give a machine a recipe to see its rates.</p>
      <button type="button" className="outline wide" onClick={editor.openTarget}>
        Set a target
      </button>
    </>
  )
}

function Rates({ report }: { report: Report }) {
  const editor = useEditor()
  const { bp } = editor
  const { target, model } = editor.production
  const { headline, progress, status } = report
  const canBuild =
    !model && target?.inline && editor.isEmpty && !bp.description && !bp.wires?.length
  return (
    <>
      <div className="rate-title">
        <Icon name={report.icon} size={30} />
        <b>{report.item}</b>
        {target && (
          <IconButton glyph="pen" size={16} label="Edit target" onClick={editor.openTarget} />
        )}
        {model?.scope && <small>{model.scope} combined</small>}
      </div>
      <output className="result">
        <strong>{headline.value}</strong>
        <span>{headline.unit}</span>
        {headline.perSecond && <em>{headline.perSecond}</em>}
        {progress && (
          <progress
            max={progress.max}
            value={progress.value}
            className={progress.met ? 'met' : undefined}
            aria-label={progress.name}
          />
        )}
      </output>
      {status && (
        <div className="status" data-tone={status.tone}>
          <Glyph id={status.tone === 'short' ? 'alert' : 'check'} size={17} />
          <div>
            <b>{status.title}</b>
            {status.note && <small>{status.note}</small>}
          </div>
        </div>
      )}
      {model && <SiteSettings />}
      {target && (!model || (target.placed > 0 && !model.scope && model.key !== 'four')) && (
        <Machines plan={target} />
      )}
      {canBuild && (
        <button type="button" className="outline wide build" onClick={editor.buildTarget}>
          Build line
        </button>
      )}
      {model ? (
        <Supplies report={report} />
      ) : (
        target && (
          <>
            <Flows title="Inputs needed" flows={target.inputs} unit={target.unit} />
            <Flows
              title="Also produces"
              flows={target.outputs.filter(({ item }) => item !== target.item)}
              unit={target.unit}
            />
          </>
        )
      )}
      {report.notes && <p className="notes">{report.notes}</p>}
    </>
  )
}

// Places one more of the machine this target needs.
function Machines({ plan }: { plan: Plan }) {
  const editor = useEditor()
  const { machine, item, placed, each, capacity, needed, extra } = plan
  const mixed = Math.abs(placed * each - capacity) > 1e-7
  const count =
    placed && extracting(plan)
      ? fmt(placed) + ' placed'
      : mixed
        ? '+' + fmt(extra)
        : fmt(placed) + ' / ' + fmt(needed)
  return (
    <>
      <h3>Machines</h3>
      <button
        type="button"
        className="stamp rate-row"
        title={`Place ${itemTitle(machine)} · ${itemTitle(item)}`}
        onClick={() => editor.placeMachine()}
      >
        <Icon name={machine} size={26} />
        <span>{itemTitle(machine)}</span>
        <b>{count}</b>
        <Glyph id="plus" size={15} />
      </button>
    </>
  )
}

function Flows({ title, flows, unit }: { title: string; flows: Flow[]; unit: 's' | 'min' }) {
  const editor = useEditor()
  if (!flows.length) return null
  return (
    <>
      <h3>
        {title}
        <span>per second</span>
      </h3>
      {flows.map(({ item, rate }) => (
        <div
          className="rate-row"
          key={item}
          onPointerEnter={() => editor.point(item)}
          onPointerLeave={() => editor.point(null)}
        >
          <Icon name={item} size={24} />
          <span>{itemTitle(item)}</span>
          <b>{fmt(rate / (unit === 's' ? 1 : 60))}/s</b>
        </div>
      ))}
    </>
  )
}

// What you say is available on site. These numbers stay in Beltprint.
function Supplies({ report }: { report: Report }) {
  const editor = useEditor()
  const { bp, preferences, production } = editor
  if (!production.model) return null
  const { model, slot, scale, values, rate } = production
  const { key, mode, fields, crude, switchOil, drills } = model
  const research = key === 'research'
  const four = key === 'four'
  const mine = isMine(bp)
  const supply = (edit: (values: (number | null)[]) => (number | null)[] | void) =>
    editor.change((settings) => {
      const list = (settings[slot] as (number | null)[] | undefined) ?? []
      settings[slot] = edit(list) ?? list
    })
  // Switching between plastic and crude keeps the metals and starts from a typical field.
  const useCrude = (on: boolean, field = on) =>
    editor.change((settings) => {
      const [a = null, b = null] = (settings[slot] as (number | null)[] | undefined) ?? []
      settings.crude = on
      settings[slot] = field || on !== crude ? [a, b, on ? 37.8 : null] : []
    })
  const reset = () =>
    editor.change((settings) => {
      settings[slot] = []
    })
  const hookup =
    research && bp.label === 'Research | 165 labs'
      ? 'W5 · Blue + military (separate lanes)\nW6 · Green + red (separate lanes)'
      : mine
        ? 'Match the yellow tile to the bottom center of the top-left drill. Power the pole below the west exit.'
        : bp.description
  const typical =
    research || (four && mode !== 'bus') || key === 'plastic' || key === 'oil' || drills != null
  const levels = research ? labBonuses : Array.from({ length: 11 }, (_, i) => i * miningBonus)
  return (
    <>
      {four && hookup && <p className="hookup">{hookup}</p>}
      {fields.length > 0 && (
        <h3>
          {research ? 'Research' : drills != null ? 'Mining' : 'Inputs'}
          {!values.every((value, i) => value === fields[i][1]) && (
            <button type="button" onClick={reset}>
              {typical ? 'Reset' : 'Full supply'}
            </button>
          )}
        </h3>
      )}
      {four && (
        <Switch
          label="Oil source"
          options={{ bus: 'Bus', basic: 'Basic oil', cracking: 'Cracking' }}
          value={mode!}
          onChange={(value) => editor.change((settings) => (settings.oilMode = value))}
        />
      )}
      {switchOil && (
        <Switch
          label="Plastic source"
          options={{ plastic: 'Plastic', crude: 'Crude oil' }}
          value={crude ? 'crude' : 'plastic'}
          onChange={(value) => useCrude(value === 'crude')}
        />
      )}
      {report.feeds.map((feed, i) => (
        <Supply
          key={feed.label}
          feed={feed}
          onChange={(value) => supply((list) => void (list[i] = value * scale(i)))}
        />
      ))}
      {(research || drills != null) && (
        <label className="presets">
          Research level
          <select
            value={levels.includes(values[1]) ? values[1] : 'custom'}
            onChange={({ target }) => {
              if (target.value !== 'custom') supply((list) => void (list[1] = Number(target.value)))
              else
                target
                  .closest('.calculator')!
                  .querySelectorAll<HTMLInputElement>('.feed input')[1]
                  .select()
            }}
          >
            {levels.map((bonus, level) => (
              <option key={level} value={bonus}>
                {level} (+{bonus}%)
              </option>
            ))}
            <option value="custom">{research ? 'Custom %' : 'Other level…'}</option>
          </select>
        </label>
      )}
      {((switchOil && crude) || key === 'brick') && (
        <div className="presets">
          <span>Try</span>
          {switchOil && (
            <button type="button" onClick={() => useCrude(true)}>
              37.8 crude/s
            </button>
          )}
          {key === 'brick' && (
            <button
              type="button"
              onClick={() =>
                // 32 electric drills at base speed. Only older brick floors require coal.
                supply(() => (fields.length === 1 ? [16] : [16, 8 * 0.036]))
              }
            >
              32 drills
            </button>
          )}
        </div>
      )}
      {mine && (
        <button
          type="button"
          className="outline wide patch"
          aria-pressed={preferences.patch !== false}
          onClick={() => {
            preferences.patch = preferences.patch === false
            editor.saving.touch()
            editor.refresh()
          }}
        >
          Estimated patch
        </button>
      )}
      {!four && hookup && (
        <>
          <h3>Hookup</h3>
          <p className="hookup">{hookup}</p>
        </>
      )}
      {key === 'red' &&
        model.scope === 'Twin factories' &&
        (
          [
            ['W1, W6 · copper', rate, '/s each'],
            ['W2, W5 · iron', rate, '/s each'],
            ['W3, W4 · copper', 1.5 * rate, '/s each'],
            ['N, S · plastic', rate, '/s each'],
          ] satisfies Detail[]
        ).map(RateRow)}
      <h3>Details</h3>
      {report.details.map(RateRow)}
    </>
  )
}

function Supply({ feed, onChange }: { feed: Feed; onChange: (value: number) => void }) {
  const editor = useEditor()
  const { item, need } = feed
  const mark = () => editor.point(item ?? null)
  const unmark = () => editor.point(null)
  return (
    <div
      className={feed.tight ? 'feed tight' : 'feed'}
      onPointerEnter={mark}
      onPointerLeave={unmark}
      onFocus={mark}
      onBlur={unmark}
    >
      <label>
        {item && <Icon name={item} size={24} />}
        <span>{feed.label}</span>
        <span className="amount">
          <NumberInput value={feed.value} min={feed.min} max={feed.max} onChange={onChange} />
          {feed.perSecond && <small>/s</small>}
        </span>
      </label>
      {need && (
        <div className="need">
          <progress
            max={1}
            value={need.share}
            className={need.low ? undefined : 'met'}
            aria-label={`${feed.label} supply`}
          />
          <small>{need.text}</small>
        </div>
      )}
    </div>
  )
}

// Keeps what is being typed and shows the stored number again afterward.
function NumberInput({
  value,
  min,
  max,
  onChange,
}: {
  value: number | undefined
  min: number
  max?: number
  onChange: (value: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      type="number"
      inputMode="decimal"
      step={max == null ? 'any' : 1}
      min={min}
      max={max}
      value={draft ?? value ?? ''}
      onChange={(event) => {
        setDraft(event.target.value)
        onChange(Math.min(max ?? 1e9, Math.max(min, event.target.valueAsNumber || 0)))
      }}
      onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
      onBlur={() => setDraft(null)}
    />
  )
}

function Switch({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: Record<string, string>
  value: string
  onChange: (value: string) => void
}) {
  return (
    <div className="rate-switch" role="group" aria-label={label}>
      {Object.entries(options).map(([id, text]) => (
        <button
          type="button"
          key={id}
          aria-pressed={id === value}
          onClick={() => id !== value && onChange(id)}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

const smelting = [...recipes.keys()].filter((id) => recipes.get(id)!.category === 'smelting')
// Blueprints don't include resource patches or furnace recipes. These assumptions stay on the page.
function SiteSettings() {
  const editor = useEditor()
  const { production, bp } = editor
  const { target, model, key = '' } = production
  const settings = (editor.preferences[key] ?? {}) as PageSettings
  const machines = new Set(bp.entities?.map((e) => e.name))
  const here = [...machines].map((name) => parts.get(name))
  const set = <K extends keyof PageSettings>(name: K, value: PageSettings[K] | null) =>
    editor.change((settings) => {
      if (value == null || value === '') delete settings[name]
      else settings[name] = value
    })
  const choice = (text: ReactNode, name: 'smelting' | 'resource', ids: string[]) => (
    <Setting text={text}>
      <select value={settings[name] ?? ''} onChange={(event) => set(name, event.target.value)}>
        <option value="">Choose…</option>
        {ids.map((id) => (
          <option key={id} value={id}>
            {label(id)}
          </option>
        ))}
      </select>
    </Setting>
  )
  return (
    <>
      {here.some((part) => part?.kind === 'furnace') &&
        target?.machine !== 'electric-furnace' &&
        !['brick', 'steel'].includes(model?.key ?? '') &&
        choice('All furnaces', 'smelting', smelting)}
      {here.some((part) => part?.resources?.includes('basic-solid')) &&
        !isMine(bp) &&
        target?.machine !== 'electric-mining-drill' &&
        choice(
          'Drill resource',
          'resource',
          [...resources].flatMap(([id, { category, inputs }]) =>
            category === 'basic-solid' &&
            (!Object.keys(inputs).length || machines.has('electric-mining-drill'))
              ? [id]
              : [],
          ),
        )}
      {model?.wells && (
        <Setting text={`Total yield % · ${model.wells} ${model.wells === 1 ? 'well' : 'wells'}`}>
          <NumberInput value={model.yield} min={0} onChange={(value) => set('fieldYield', value)} />
        </Setting>
      )}
      {model?.level != null && (
        <Setting text="Mining productivity level">
          <NumberInput
            value={model.level}
            min={0}
            onChange={(value) => set('miningLevel', value)}
          />
        </Setting>
      )}
    </>
  )
}
const Setting = ({ text, ...props }: { text: ReactNode } & ComponentProps<'label'>) => (
  <label className="presets">
    {text}
    {props.children}
  </label>
)

import { useState } from 'react'
import { label } from '../shared/blueprint'
import { goalItems, minRate } from '../shared/goals'
import type { Goal } from '../shared/goals'
import { sources } from '../shared/processes'
import { Chooser } from './Chooser'
import { Glyph } from './glyphs'
import { Icon } from './ui'

const first: Goal = { item: 'advanced-circuit', amount: 1, unit: 's' }

// A target is an item and a rate. Choose both instead of typing a phrase.
export function TargetForm({
  start,
  verb,
  focus,
  onSubmit,
}: {
  start?: Partial<Goal> | null
  verb: string
  // Start with the amount selected
  focus?: boolean
  onSubmit: (goal: Goal) => void
}) {
  const [goal, setGoal] = useState<Goal>({ ...first, ...start })
  const [amount, setAmount] = useState(String(goal.amount))
  const [choosing, setChoosing] = useState(false)
  const methods = sources.get(goal.item)!
  return (
    <>
      <form
        className="target"
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit({ ...goal, amount: Number(amount) })
        }}
      >
        <button
          type="button"
          className="pick outline"
          aria-label={`Make ${label(goal.item)}. Change item`}
          onClick={() => setChoosing(true)}
        >
          <Icon name={goal.item} size={30} />
          <span className="truncate">{label(goal.item)}</span>
          <Glyph id="down" size={14} />
        </button>
        {methods.length > 1 && (
          <select
            aria-label="Production method"
            value={goal.via ?? methods[0]}
            onChange={(event) => setGoal({ ...goal, via: event.target.value })}
          >
            {methods.map((id) => (
              <option key={id} value={id}>
                {label(id)}
              </option>
            ))}
          </select>
        )}
        <label className="amount">
          <input
            type="number"
            inputMode="decimal"
            aria-label={`How many ${goal.unit === 's' ? 'per second' : 'per minute'}`}
            min={minRate}
            max={1e6}
            step="any"
            required
            autoFocus={focus}
            onFocus={(event) => event.target.select()}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </label>
        <div className="rate-switch" role="group" aria-label="Rate">
          {(['min', 's'] as const).map((unit) => (
            <button
              key={unit}
              type="button"
              aria-pressed={goal.unit === unit}
              aria-label={unit === 's' ? '/s, per second' : '/min, per minute'}
              onClick={() => setGoal({ ...goal, unit })}
            >
              /{unit}
            </button>
          ))}
        </div>
        <button className="primary">{verb}</button>
      </form>
      {choosing && (
        <Chooser
          title="Items"
          ids={goalItems}
          current={goal.item}
          onChoose={(item) => item && setGoal({ item, amount: goal.amount, unit: goal.unit })}
          onClose={() => setChoosing(false)}
        />
      )}
    </>
  )
}

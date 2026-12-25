import { useState } from 'react'
import { iconNames } from '../../shared/catalog'
import { Chooser } from '../Chooser'
import { Dialog, Icon } from '../ui'

export function NameWindow({
  title,
  name,
  icon,
  onSave,
  onClose,
}: {
  title: string
  name: string
  icon: string
  onSave: (name: string, icon: string | null) => void
  onClose: () => void
}) {
  const [chosen, setChosen] = useState<string | null>(null)
  const [choosing, setChoosing] = useState(false)
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          const text = String(new FormData(event.currentTarget).get('name')).trim()
          onSave(text || 'Untitled', chosen)
          onClose()
        }}
      >
        <div className="naming">
          <button
            type="button"
            aria-label="Change icon"
            title="Change icon"
            onClick={() => setChoosing(true)}
          >
            <Icon name={chosen ?? icon} size={28} />
          </button>
          <input
            className="field"
            name="name"
            aria-label="Name"
            required
            maxLength={120}
            autoComplete="off"
            defaultValue={name}
            data-focus
            onFocus={(event) => event.target.select()}
          />
        </div>
        <div className="buttons">
          <button className="primary">Save</button>
        </div>
      </form>
      {choosing && (
        <Chooser
          title="Icons"
          ids={iconNames}
          current={chosen ?? icon}
          onChoose={setChosen}
          onClose={() => setChoosing(false)}
        />
      )}
    </Dialog>
  )
}

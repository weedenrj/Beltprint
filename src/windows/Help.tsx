import { Dialog, Key } from '../ui'

const onGrid: [string, ...string[]][] = [
  ['Move one tile', '← ↑ ↓ →'],
  ['Select, place or erase', 'Enter'],
  ['Open a selected machine’s recipe', 'Enter'],
  ['Add to the selection', 'Shift Enter'],
  ['Select an area, or draw with a part', 'Shift ← ↑ ↓ →'],
  ['Move the selection', 'Alt ← ↑ ↓ →'],
  ['Next or previous part', 'N', 'Shift N'],
  ['Quickbar parts', '1', '2', '3', '4'],
  ['Search parts', '/'],
  ['Pick the part under the cursor', 'Q'],
  ['Select, pan or erase', 'V', 'H', 'E'],
  ['Rotate', 'R'],
  ['Switch tunnel end', 'T'],
  ['Delete', 'Del'],
  ['Zoom', '+', '-'],
  ['Fit to screen', 'F'],
  ['Production panel', 'I'],
  ['Build list', 'B'],
  ['Grid lines', 'G'],
  ['Recipe icons', 'Alt'],
  ['Previous or next page', 'Page Up', 'Page Down'],
  ['Cancel', 'Esc'],
]
const anywhere: [string, ...string[]][] = [
  ['Undo', 'Ctrl Z'],
  ['Redo', 'Ctrl Y'],
  ['Select everything', 'Ctrl A'],
  ['Duplicate the selection', 'Ctrl D'],
  ['Import from the clipboard', 'Ctrl V'],
]
const mouse: [string, ...string[]][] = [
  ['Pan', 'Right drag', 'Space drag'],
  ['Zoom', 'Scroll', 'Pinch'],
  ['Set a recipe', 'Double click'],
]

const List = ({ title, rows }: { title: string; rows: typeof onGrid }) => (
  <>
    <h3>{title}</h3>
    <dl className="shortcuts">
      {rows.map(([what, ...keys]) => (
        <div key={what}>
          <dt>{what}</dt>
          <dd>
            {keys.map((key) => (
              <Key key={key}>{key}</Key>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  </>
)

export const HelpWindow = ({ onClose }: { onClose: () => void }) => (
  <Dialog title="Shortcuts" onClose={onClose}>
    <div className="scroll" tabIndex={0} role="group" aria-label="Shortcuts">
      <List title="While the grid has focus" rows={onGrid} />
      <List title="Anywhere" rows={anywhere} />
      <List title="Mouse and touch" rows={mouse} />
    </div>
  </Dialog>
)

export const CreditsWindow = ({ onClose }: { onClose: () => void }) => (
  <Dialog title="Artwork" onClose={onClose}>
    <div className="credits">
      <p>Factorio icons © Wube Software Ltd. All rights reserved. No redistribution.</p>
      <p>
        Icons load from the{' '}
        <a href="https://wiki.factorio.com/Factorio:Copyrights" target="_blank" rel="noopener">
          official Factorio Wiki
        </a>
        . The{' '}
        <a href="https://factorio.com/terms-of-service" target="_blank" rel="noopener">
          Factorio terms
        </a>{' '}
        apply.
      </p>
      <p>
        Factory buildings and icons from{' '}
        <a
          href="https://mods.factorio.com/mod/factorissimo-2-notnotmelon"
          target="_blank"
          rel="noopener"
        >
          Factorissimo 3
        </a>{' '}
        by MagmaMcFry, LambdaLemon, TheKingJo and contributors.{' '}
        <a href="/factorissimo/LICENSE" target="_blank" rel="noopener">
          MIT license
        </a>
      </p>
      <p>
        Beltprint is an independent, noncommercial fan tool. Wube does not sponsor or endorse it.
      </p>
    </div>
  </Dialog>
)

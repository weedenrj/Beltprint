# Beltprint

[Open the editor](https://www.robertjw.dev/beltprint)

A free, unofficial tile editor for Factorio 2.x blueprints and books. Start with an output like [1 red chip/s](https://www.robertjw.dev/beltprint?goal=1+red+chip%2Fs), a blank grid, an import, or a saved design. Use the crane logo or your browser’s Back button to go home. Forward reopens the draft. The blueprint name opens file and view options.

## Your library

Until you save a design, Beltprint opens **New factory**. Choose **Library** to try **Green circuits** or the **Starter book**. Once you create, import or edit a design, your library becomes your homepage. Refreshing an open draft keeps you on the same page.

Open **Library** from the start screen or the blueprint menu. Search by name or sort by **Name** or **Edited**. Select a row to preview the layout, open it or copy its Factorio string. The row buttons let you rename it, change its icon, duplicate it, export a file or delete it. Use **+** to start a blueprint or book, choose a production target or import a string.

Expand a book to open or copy individual pages. Drag the grip to reorder pages or press Alt+Up or Alt+Down. You can also duplicate a page or choose **Add page**. A book needs at least one page. For nested books, you can open, rename and copy pages, but rearranging them is disabled.

Up and Down select a row. Enter opens it, F2 renames it, and Delete or Backspace removes it immediately. Choose **Undo** or press Ctrl+Z or Cmd+Z within eight seconds to restore it. Hovering over the row or focusing Undo pauses the timer. Closing the library ends the undo period. If the library is empty, you can add the two starters again.

## Planning and editing

Choose **Set target** in the blueprint menu. Pick an item, a rate and, where available, a production method. New plans default to units per second. Older per-minute targets keep their units. **Production** compares the current page with its saved target. Use the pencil to edit or remove it.

Choose the machine row to place one machine. On an empty grid, **Build line** can lay out up to 24 machines for a base crafting recipe. It uses belts for simple lines, separate pipes for fluids and filtered inserters with chests where needed. Connect power, supply the inputs and collect each output. High-volume transfers may require inserter capacity research. Undo removes the whole line.

A **Bottleneck** warning stays visible when you close Production. Lower an input to see how it limits output. A highlighted port marks the affected feed where known. Restore **Full supply** to see the recipe limit. The build list (B) ranks parts by count and shows base crafting rates. Selecting a machine shows its build time and full-speed production separately.

### Oil and fluids

Try [11 petroleum gas/s from advanced oil processing](https://www.robertjw.dev/beltprint?goal=11+petroleum+gas%2Fs+via+advanced-oil-processing). Choose **Build line**. Follow the blue arrows for 10 water/s and 20 crude oil/s. Collect 5 heavy oil/s, 9 light oil/s and 11 petroleum gas/s from the gold arrows. Drain every product to keep the refinery running.

Search **Parts** for “oil” to find pumps, pipes, tanks, refineries and chemical plants. **Mirror ports** flips the connections on supported machines. Hover over a connected pipe to identify its fluid. **Mixed fluids** marks conflicting connections. Keep fluid networks separate.

For pumpjacks, enter the sum of your wells’ yield percentages and your mining productivity level. The starting assumption is 100% per well. Update the total as the field depletes. Set the resource for drills and the product for furnaces in Production. Those settings stay with the draft.

### Controls

Pick a part from the quickbar at the bottom, or press 1 to 4. Choose **Parts** for everything else. Right-drag to pan, scroll or pinch to zoom, and press F to fit. Press R to rotate, E to erase and Esc to finish. Double-click a machine to set its recipe. Press I for the Production panel and Page Up or Page Down to change pages. Use ? for shortcuts. On a touch screen, drag to pan and tap to select, then drag the selected part to move it.

Paint floors from **Parts → Terrain**. A tile can sit underneath a machine. Use Erase on an exposed tile to remove it. Straight track uses a two-tile grid. Place locomotives and wagons over a horizontal or vertical track to align them. Check curved rails, signals and moving stock in Factorio.

Import a string, drop a text file, or open a saved design in Library. The green **Copy book** button copies every page together for the Import string dialog in Factorio. To copy one page, open the arrow beside it and choose **This page only**. For a standalone blueprint, use **Copy**. Tabs under the title switch pages, and each page keeps its own undo history until you close the design. Unsupported entities may have approximate footprints. The grid uses item icons with direction markers, so the machine previews can differ from the full in-game sprites. Check connections, power and throughput in the game.

### Reading the estimates

The calculator assumes normal quality, full power, no modules or beacons, and working logistics. Choose a lab or mining research level to see its effect. The inspector also shows how inserter capacity research or one speed module changes a machine's theoretical rate.

On a custom page, machines share intermediate products. When several recipes need a scarce input, the calculator divides it in proportion to demand. Output includes what the page consumes. Surplus is available for export. Recycled ingredients count once, so supply the initial charge for coal liquefaction and Kovarex enrichment. Uranium processing and satellite launches show long-run averages. Space science needs automatic satellite launches and a cargo landing pad.

These estimates cover recipes and supplies. Check belt routing, power, pipe throughput, blocked outputs and circuit behavior in the game. Imported settings can be preserved even where the editor has no controls for them.

## Privacy

Edits stay in localStorage for this browser profile and site. Clearing site data removes drafts. Export a copy to move between devices or back up a design.

## Artwork

Factorio icons © Wube Software Ltd. All rights reserved. No redistribution. This independent, noncommercial tool displays icons from the [official Factorio Wiki](https://wiki.factorio.com/Factorio:Copyrights). The [Factorio terms](https://factorio.com/terms-of-service) apply. Requests use a fixed list of filenames and omit the page URL. Unknown mod items and unavailable icons use initials. No blueprint strings are sent to the wiki.

[Factorissimo 3](https://mods.factorio.com/mod/factorissimo-2-notnotmelon) 3.12.5 provides the factory icons and building artwork. Credit to MagmaMcFry, LambdaLemon, TheKingJo and contributors. See the [mod license](factorissimo/LICENSE).

The interface uses [Titillium Web](fonts/OFL.txt) under the SIL Open Font License.

## Development

From the repository root, run `bun dev` to start the editor. Open [the editor](http://127.0.0.1:8765/beltprint). If the port is busy, set a different port with `PORT=8766 bun dev`.

CSS updates in place. Saving the open blueprint file refreshes its preview on the current page. If you edited the design in the browser, reopen the link to see the disk version. JavaScript changes reload the editor. Run `bun start` to check production behavior on port 8080.

The editor ships with data from [Factorio 2.1.28](https://github.com/wube/factorio-data/tree/2.1.28) with only the base mod enabled. Normal development needs no game installation. To refresh the catalog, use Factorio’s [data dump](https://wiki.factorio.com/Command_line_parameters) and run the following from the repository root.

```sh
bun operations/factorio-data.ts /path/to/script-output/data-raw-dump.json
```

This regenerates `public/factorioio/base.mjs`. Keep raw dumps outside the repository. `processes.mjs` turns the data into machine choices and output methods. `goals.mjs` builds lines, `fluids.mjs` resolves connections and `rates.mjs` calculates estimates for the editor and library. Space Age data is excluded.

The [MIT license](LICENSE) covers this editor. Third-party assets retain their own terms.

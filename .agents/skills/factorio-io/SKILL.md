---
name: factorio-io
description: Start the local Beltprint editor, calculate factory designs and check blueprint exports.
---

Run `bun dev` from the repo root. Use the printed port (normally 8765). Keep the server running during iteration.

1. Open the requested design first. Use the user's screenshot, book or string to identify the page, orientation, footprint, available inputs and required exits. Check the editor guide in `public/factorioio/README.md` for controls. The original designs, hookup notes and measured rates are backed up in `~/Documents/Beltprint/Originals/` when available. Copy missing files into `designs/` before previewing them. Keep working edits separate from the originals.
   - For a local file `designs/Name.txt`, use `/beltprint?plan=Name&page=2`. Page numbers start at 1.
   - To import the entire local folder on request, use `/beltprint?import=designs`. It skips exact matches and keeps edited versions. Use the single-file link above for hot reload.
   - `/beltprint?goal=50+red+chips%2Fmin` opens a production target.
   - Use Import for a supplied string. Keep private inputs outside the public tree.
2. Work in items/s. For each recipe, multiply target output by ingredient quantity divided by output quantity. Divide target output by one machine's output/s and round machine count up. Check the installed capacity against supplied inputs, belt lanes, shared feeds, fluids, power and factory ports. State assumptions about machines, quality, modules and beacons. Separate theoretical capacity from measured throughput.
3. Work under `public/factorioio/`. Use `core.mjs` for decode, pages, bounds, ports and encode. Look in `goals.mjs` for target math, `rates.mjs` for production models and shared headlines and `calculator.mjs` for I/O. Editor behavior lives in `studio.mjs`, drawing in `render.mjs`. The browser library uses `library.mjs`, `storage.mjs` and `book.mjs`. Preserve page targets, settings, planner slots and active pages when editing books.
4. Keep design files in the ignored `designs/` directory outside `public/`. Use letters, digits, underscores and hyphens for names. Only `bun dev` serves these files. Saving one refreshes its clean preview. Browser edits stay in local storage. Preserve every book page and its connections. Never clear a shared browser profile to check first-run behavior.
5. Reopen the affected page, inspect I/O and check Copy book or Copy by decoding the export. Check an adjacent case, such as another page or a rate limited by an input. Report what was verified in the editor and whether the factory was tested in game.

The library belongs to the browser profile and origin, including the port. A fresh profile gets Green circuits and Starter book once. Reuse the same local URL to see earlier drafts. Export a string before switching profiles or ports. Never publish private designs in the site, sitemap or public guide.

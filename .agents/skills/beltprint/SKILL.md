---
name: beltprint
description: Design or fix a Factorio factory in Beltprint with its agent tools, check the rates and hand over an import string.
---

Use the `beltprint` MCP tools. If they are missing, ask the person for the address under "Connect an agent" on the site. While working on this repository, run `bun dev` and use `http://127.0.0.1:8787/mcp`.

1. Start from what exists. Search the library, or import the string or file you were given with `create_design`. Read the page before changing it: note its orientation, footprint, inputs and exits.
2. Work in items per second. `plan_production` gives machine counts back to raw materials. Say which machines you assume, and that no modules or beacons are included.
3. Build one product at a time with `build_line`, or place parts with `create_design` and `edit_design`. Bring raw materials in from the west edge unless the person wants something else. Leave room for the next page of the plan.
4. Fix everything under `problems`. Then compare `production` with the target, and check what the rates can't see: belt lanes shared by two items, power, and fluid mixing.
5. Give the person the link and say what comes in where. They press Copy and paste it into Import string. Say whether the factory was tested in the game or only calculated.

Edit a copy when a design isn't yours. Keep a book's other pages and targets as they were. Ask before deleting anything or listing a design publicly.

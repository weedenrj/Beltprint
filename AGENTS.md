# Beltprint

A React page and a Bun server in one process, with SQLite on disk. Run `bun install` once, then `bun dev`. The page is on http://127.0.0.1:5173 and the server on 8787. Set `PORT` and `API_PORT` to run a second checkout.

## Making a change

1. Branch from `main` as `feature/…` or `fix/…`. GitHub refuses other names, and refuses pushes to `main`.
2. Run `bun run typecheck`, `bun run test` and `bun run test:e2e`. The last one needs `bunx playwright install chromium` once.
3. Open a pull request. The `check` job has to pass. Merging deploys.

## Where things are

- `shared/` has the rules of the game and no browser or server code. `blueprint.ts` reads and writes the strings, `goals.ts` turns a target into a line, `rates.ts` finds what limits a page, `layout.ts` and `checks.ts` serve the agent tools.
- `server/` answers requests. `library.ts` owns the database, `tools.ts` is the one list of agent tools, `mcp.ts` offers them at `/mcp`, `app.ts` has the routes.
- `src/` is the page. `editor/editor.ts` holds the editor's state and actions. React draws the controls around it, and `editor/render.ts` paints the grid.
- `test/` starts the server and calls it. `e2e/` drives the built site in Chromium.

## Rules

- **Accessibility.** Everything works with a keyboard and says what happened through `announce` or `notify`. Dragging always has a button that does the same. Put windows in `Dialog` and menus in `Popup`. Add each new screen to the list in `e2e/accessibility.spec.ts`.
- **Agent tools.** Add them to `server/tools.ts` and both the MCP address and the page offer them. Keep names within 30 characters, descriptions within 500 and parameter descriptions within 150, as [Chrome recommends](https://developer.chrome.com/docs/ai/webmcp/secure-tools). Update `public/llms.txt` as well.
- **Database.** Add a step to the end of `schema` in `server/library.ts`. Never edit an old one. Raise `summaryVersion` in `shared/describe.ts` when a calculation or a default name changes, so stored rows are described again.
- **Limits.** Anyone can save here. `createApp` gives each address an allowance of changes, server time and disk space, and `library.ts` stops saving at 4 GB. Players should never meet these. Whatever reads a design runs in a turn, one job at a time. One request can bring 300,000 parts, so work on a page has to grow with the number of parts and never with its square. `test/limits.test.ts` sends the worst cases.
- **Preferences.** Targets and supplies live beside the string and never inside it. The game must be able to read every string.
- **Artwork.** Factorio icons load from the official wiki in the visitor's browser. Never commit, proxy or cache them. Wube's terms allow this for a free fan project, and selling Beltprint would need their consent.
- **Game data.** `shared/data.ts` is generated. Run Factorio with only the base mod and `--dump-data`, then `bun scripts/factorio-data.ts <data-raw-dump.json>`.
- **Private designs.** `designs/` and `data/` are ignored by Git. Never commit a personal design or a library key. The site ships only the two starters in `shared/describe.ts`.

To design a factory rather than change the code, use the [beltprint skill](.agents/skills/beltprint/SKILL.md).

## Hosting

Railway runs one copy of the server, because the database is a file on its volume. It builds `main` after `check` passes, keeps daily backups of the volume and asks `/healthz` before switching over. Deployments stop the old copy first, so the site is away for a few seconds.

`.railway/railway.ts` describes all of it. After changing that file, run `railway config plan` and then `railway config apply`. A new clone needs `railway link` first.

Chrome offers WebMCP to visitors only on sites with an [origin trial token](https://developer.chrome.com/origintrials/#/register_trial/4163014905550602241). The token is public. Set it as `WEBMCP_TRIAL` in `.railway/railway.ts`.

# Beltprint

Plan a Factorio factory, or let your agent build it.

![A factory schematic turning into an assembly line](public/social.jpg)

**[beltprint.up.railway.app](https://beltprint.up.railway.app)**

Beltprint is a blueprint editor for Factorio 2.x. Pick a product and a rate, and it works out the machines and inputs and can lay out the line. It shows what limits a design, and copies the result as a string you paste into the game.

Agents get the same tools. They can search the shared designs, build new ones in your library while you watch, and hand you the string.

There is no account. A design belongs to the browser that made it, or to anyone who opens the same library link. People can read a design when they have its link, and it shows up in the public list only if you choose that.

## Connect an agent

Press "Get your address" on the front page and give the address to your agent. In Claude Code that is one command:

```sh
claude mcp add --transport http beltprint https://beltprint.up.railway.app/mcp/<your key>
```

Without a key, `https://beltprint.up.railway.app/mcp` works too. The first save starts a new library and returns its key.

In browsers with [WebMCP](https://developer.chrome.com/docs/ai/webmcp), an agent on the page finds the tools by itself.

## Run it

You need [Bun](https://bun.sh).

```sh
bun install
bun dev
```

Open http://127.0.0.1:5173. Designs are stored in `data/beltprint.db`.

[AGENTS.md](AGENTS.md) explains the code, the tests and how a change goes live.

## Credits

The code is under the [MIT license](LICENSE). Factorio and its icons belong to Wube Software. The icons load from the [official wiki](https://wiki.factorio.com) and are not part of this repository. Factory buildings come from [Factorissimo 3](https://mods.factorio.com/mod/factorissimo-2-notnotmelon) under its own [MIT license](public/factorissimo/LICENSE), and the typeface is [Titillium Web](public/fonts/OFL.txt) under the Open Font License.

Beltprint is an unofficial fan project and is not endorsed by Wube.

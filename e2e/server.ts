import { createApp } from '../server/app'
import { Library } from '../server/library'
import { loadSite } from '../server/site'

const library = new Library(':memory:')
await library.refresh()
Bun.serve({
  port: Number(process.env.PORT),
  ...createApp({ library, site: await loadSite('dist') }),
})

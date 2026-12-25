import { existsSync } from 'node:fs'
import { createApp } from './app'
import { Library } from './library'
import { loadSite } from './site'

const {
  PORT,
  ORIGIN,
  RAILWAY_PUBLIC_DOMAIN,
  RAILWAY_ENVIRONMENT,
  RAILWAY_VOLUME_MOUNT_PATH,
  WEBMCP_TRIAL,
} = process.env
// Without a volume every deployment would start with an empty library.
if (RAILWAY_ENVIRONMENT && !RAILWAY_VOLUME_MOUNT_PATH)
  throw Error('Attach a volume for the database.')

const library = new Library((RAILWAY_VOLUME_MOUNT_PATH ?? 'data') + '/beltprint.db')
await library.refresh()
setInterval(() => library.refresh().catch(console.error), 24 * 60 * 60 * 1000)

const server = Bun.serve({
  port: Number(PORT) || 8787,
  ...createApp({
    library,
    site: existsSync('dist/index.html') ? await loadSite('dist') : null,
    origin: ORIGIN ?? (RAILWAY_PUBLIC_DOMAIN && 'https://' + RAILWAY_PUBLIC_DOMAIN),
    trial: WEBMCP_TRIAL,
  }),
})
console.log(`Beltprint is listening on ${server.url}`)

for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, async () => {
    await server.stop(true)
    library.close()
    process.exit()
  })

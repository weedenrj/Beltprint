import { createApp } from '../server/app'
import { Library } from '../server/library'

// A real server on a free port, with an empty database in memory.
export async function start(options: Partial<Parameters<typeof createApp>[0]> = {}) {
  const library = new Library(':memory:')
  await library.refresh()
  const server = Bun.serve({ port: 0, ...createApp({ library, ...options }) })
  const origin = server.url.origin
  // Behaves like one browser: keeps its cookie and calls from our own page.
  function visitor() {
    let cookie = ''
    return async (
      path: string,
      method = 'GET',
      body?: unknown,
      headers: Record<string, string> = {},
    ) => {
      const response = await fetch(origin + path, {
        method,
        redirect: 'manual',
        headers: { 'Sec-Fetch-Site': 'same-origin', ...(cookie && { Cookie: cookie }), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie
      return response
    }
  }
  return { library, origin, visitor, stop: () => server.stop(true) }
}

import type { BunRequest, Server } from 'bun'
import * as z from 'zod'
import type { Saved, ToolInfo } from '../shared/api'
import { decode, encode, pages } from '../shared/blueprint'
import { preview } from '../shared/describe'
import {
  isKey,
  largest,
  Library,
  megabyte,
  newKey,
  ownerOf,
  Problem,
  tooLarge,
} from './library'
import type { Keep } from './library'
import { mcpEndpoint } from './mcp'
import type { Turn } from './mcp'
import type { Site } from './site'
import { format, run, tools } from './tools'

type Request_ = BunRequest<string>
type Context = {
  request: Request_
  server: Server<undefined>
  origin: string
  // The library this request opens, if any
  key: string | null
  owner: string | null
  // The body, read before the request takes its turn
  sent: string
  keep: Keep
  // Starts a library for a first-time visitor and remembers it in a cookie
  start(): string
  use(key: string): void
}

const year = 400 * 24 * 60 * 60

// What one address may use. It refills over time, and the last use may go over it.
function allowance(size: number, perSecond: number, refusal: string) {
  const accounts = new Map<string, { left: number; at: number }>()
  return (who: string, cost: number) => {
    const now = Date.now()
    const { left, at } = accounts.get(who) ?? { left: size, at: now }
    const balance = Math.min(size, left + ((now - at) / 1000) * perSecond)
    if (balance <= 0) throw new Problem(429, refusal)
    // The newest goes last, so the one dropped is the one not seen for longest.
    accounts.delete(who)
    accounts.set(who, { left: balance - cost, at: now })
    if (accounts.size > 20_000) accounts.delete(accounts.keys().next().value!)
  }
}

const security = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "img-src 'self' data: https://wiki.factorio.com",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
}
// Agents and tools on other sites may call these. Cookies never count there.
const open = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Mcp-Method, Mcp-Name',
  'Access-Control-Max-Age': '86400',
}

export function createApp({
  library,
  site,
  origin: fixedOrigin,
  trial,
}: {
  library: Library
  site?: Site | null
  origin?: string
  // Chrome origin trial token for WebMCP
  trial?: string
}) {
  const mcp = mcpEndpoint(library)
  // Anyone can save here, so one address can't use up the disk or keep the server to itself.
  // People and agents at work stay far below all three.
  const changes = allowance(300, 2, 'Too many changes at once. Wait a minute and try again.')
  const milliseconds = allowance(5000, 200, 'Too much at once. Wait a few seconds and try again.')
  const bytes = allowance(
    20 * megabyte,
    (20 * megabyte) / 86_400,
    'You have saved a lot today. Copy this design to keep it, and try again in a few hours.',
  )

  const originOf = (request: Request) =>
    fixedOrigin ??
    (request.headers.get('x-forwarded-proto') ?? new URL(request.url).protocol.slice(0, -1)) +
      '://' +
      (request.headers.get('x-forwarded-host') ?? request.headers.get('host'))
  const addressOf = (request: Request, server: Server<undefined>) =>
    request.headers.get('x-real-ip') ?? server.requestIP(request)?.address ?? ''

  // Jobs in the same line run one after another.
  const lines = new Map<string, Promise<unknown>>()
  function wait<T>(line: string, job: () => T | Promise<T>) {
    const mine = Promise.resolve(lines.get(line)).then(job)
    const leave = () => void (lines.get(line) === done && lines.delete(line))
    const done = mine.then(leave, leave)
    lines.set(line, done)
    return mine
  }
  // A large design keeps the server busy for up to half a second, and that time counts against the
  // address that asked. Each address has one job at a time in the shared line, so a crowd of requests
  // from one holds up the others by a single job. Never take a turn inside a turn: both would wait.
  const turnOf =
    (who: string): Turn =>
    (job) =>
      wait('from ' + who, () => {
        milliseconds(who, 0)
        return wait('everyone', async () => {
          // Lets requests that came in meanwhile join the line.
          await new Promise((resolve) => setImmediate(resolve))
          const start = performance.now()
          try {
            return await job()
          } finally {
            milliseconds(who, performance.now() - start)
          }
        })
      })

  const always = trial ? { ...security, 'Origin-Trial': trial } : security
  function finish(response: Response, extra: Record<string, string> = {}) {
    for (const [name, value] of Object.entries({ ...always, ...extra }))
      if (!response.headers.has(name)) response.headers.set(name, value)
    return response
  }
  function failure(error: unknown) {
    if (!(error instanceof Problem)) console.error(error)
    const [status, message] =
      error instanceof Problem ? [error.status, error.message] : [500, 'Something went wrong here.']
    return Response.json({ error: message }, { status })
  }

  // Wraps a handler with the caller's library, the error format and the headers.
  function api(handler: (context: Context) => unknown) {
    return async (request: Request_, server: Server<undefined>) => {
      const bearer = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1]
      const from = request.headers.get('sec-fetch-site')
      const ours = !from || from === 'same-origin' || from === 'none'
      const found = bearer ?? (ours ? request.cookies.get('library') : null)
      const who = addressOf(request, server)
      const context: Context = {
        request,
        server,
        origin: originOf(request),
        key: isKey(found) ? found : null,
        sent: '',
        keep: (size) => bytes(who, size),
        get owner() {
          return this.key && ownerOf(this.key)
        },
        start() {
          if (!this.key && !ours) throw new Problem(403, 'Send a library key.')
          if (!this.key) this.use(newKey())
          return this.owner!
        },
        use(key) {
          this.key = key
          if (!bearer)
            request.cookies.set('library', key, {
              httpOnly: true,
              secure: this.origin.startsWith('https:'),
              sameSite: 'lax',
              path: '/',
              maxAge: year,
            })
        },
      }
      try {
        if (bearer && !context.key) throw new Problem(401, 'This library key is not complete.')
        if (request.method !== 'GET') {
          changes(who, 1)
          context.sent = await request.text().catch(() => {
            throw tooLarge()
          })
        }
        // A page that is refused its events never asks again, and they cost nothing.
        const result = await (handler === events
          ? events(context)
          : turnOf(who)(() => handler(context)))
        return finish(result instanceof Response ? result : Response.json(result ?? {}), {
          ...open,
          'Cache-Control': 'no-store',
        })
      } catch (error) {
        return finish(failure(error), open)
      }
    }
  }
  const body = <T>({ sent }: Context) => {
    try {
      return JSON.parse(sent) as T
    } catch {
      throw new Problem(400, 'Send JSON.')
    }
  }
  const idOf = ({ request }: Context) => (request.params as { id: string }).id
  const pageOf = ({ request }: Context) =>
    Number(new URL(request.url).searchParams.get('page')) || 0
  const signedIn = (context: Context) => {
    if (!context.owner) throw new Problem(403, 'Open your library first.')
    return context.owner
  }
  const access = ({ origin, key }: Context) => ({
    mcp: `${origin}/mcp/${key}`,
    link: `${origin}/#key=${key}`,
  })

  // One blueprint of a book, or the whole design when no page is given.
  async function stringOf(id: string, page: number, owner: string | null) {
    const design = library.read(id, owner)
    if (!page || !design.book) return design.string
    const blueprint = pages(await decode(design.string))[page - 1]
    if (!blueprint) throw new Problem(404, 'This book has no such page.')
    return encode({ blueprint })
  }

  function events({ request, server, owner }: Context) {
    server.timeout(request, 0)
    const watching = new URL(request.url).searchParams.get('design')
    let stop = () => {}
    const stream = new ReadableStream({
      start(controller) {
        // A reader who just left must not fail the save that is being announced.
        const send = (text: string) => {
          try {
            controller.enqueue(new TextEncoder().encode(text))
          } catch {
            stop()
          }
        }
        const unwatch = library.watch(({ owner: changed, ...change }) => {
          if (changed === owner || change.id === watching)
            send(`data: ${JSON.stringify(change)}\n\n`)
        })
        const beat = setInterval(() => send(': still here\n\n'), 25_000)
        stop = () => {
          unwatch()
          clearInterval(beat)
        }
        send('retry: 3000\n\n')
      },
      cancel: () => stop(),
    })
    request.signal.addEventListener('abort', () => stop())
    return new Response(stream, {
      headers: { 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' },
    })
  }

  const toolList: ToolInfo[] = tools.map(({ name, title, description, input, readOnly }) => {
    const { $schema: _, ...inputSchema } = z.toJSONSchema(input)
    return { name, title, description, inputSchema, readOnly: !!readOnly }
  })

  const agent = async (request: Request_, server: Server<undefined>) => {
    // Pages on other sites ask first.
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: open })
    const { key: fromPath } = request.params as { key?: string }
    const bearer = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1]
    const key = fromPath ?? bearer
    // A person who opens the address in a browser gets the page that explains it.
    if (request.method === 'GET' && request.headers.get('accept')?.includes('text/html'))
      return finish(Response.redirect(originOf(request) + '/?connect', 302))
    try {
      if (key != null && !isKey(key))
        throw new Problem(401, 'This library address is not complete.')
      const who = addressOf(request, server)
      changes(who, 1)
      return finish(
        await mcp(request, {
          origin: originOf(request),
          key: key ?? null,
          keep: (size) => bytes(who, size),
          turn: turnOf(who),
        }),
        open,
      )
    } catch (error) {
      return finish(failure(error), open)
    }
  }

  const html = (context: { request: Request; path: string; status?: number }, head = {}) =>
    site
      ? site.page(
          { path: context.path, status: context.status, ...head },
          originOf(context.request),
        )
      : new Response('The page runs on the Vite address while developing.', { status: 404 })

  return {
    // One design with its targets
    maxRequestBodySize: largest + megabyte / 2,
    routes: {
      '/healthz': () => {
        library.list(null, { shared: true, count: 1 })
        return new Response('ok')
      },
      '/api/library': {
        GET: api((context) => {
          const { key, owner, request } = context
          const query = new URL(request.url).searchParams.get('q') ?? ''
          // Every visit renews the cookie.
          if (key) context.use(key)
          return {
            yours: owner ? library.list(owner, { query }) : [],
            shared: library.list(owner, { shared: true, query, count: 200 }),
          }
        }),
      },
      '/api/designs': {
        POST: api((context) => {
          const { string, preferences, shared } = body<Saved>(context)
          return library.create(context.start(), { string, preferences, shared }, context.keep)
        }),
      },
      '/api/designs/:id': {
        GET: api((context) => library.read(idOf(context), context.owner)),
        PUT: api((context) => {
          const { string, preferences, shared, revision } = body<Partial<Saved>>(context)
          const content = { string, preferences, shared, revision }
          return library.update(idOf(context), signedIn(context), content, context.keep)
        }),
        DELETE: api((context) => ({ deleted: library.remove(idOf(context), signedIn(context)) })),
      },
      '/api/designs/:id/restore': {
        POST: api((context) => library.restore(idOf(context), signedIn(context))),
      },
      '/api/designs/:id/preview.svg': {
        GET: api(async (context) => {
          const { string, revision } = library.read(idOf(context), context.owner)
          const page = pageOf(context)
          const tag = `"${revision}-${page}"`
          const headers = {
            ETag: tag,
            'Cache-Control': 'private, no-cache',
            'Content-Type': 'image/svg+xml',
          }
          if (context.request.headers.get('if-none-match') === tag)
            return new Response(null, { status: 304, headers })
          const list = pages(await decode(string))
          return new Response(preview(list[page - 1] ?? list[0]), { headers })
        }),
      },
      '/api/events': { GET: api(events) },
      // The address an agent connects to, and the link that opens this library elsewhere
      '/api/key': {
        POST: api((context) => {
          context.start()
          return access(context)
        }),
        PUT: api((context) => {
          const { key } = body<{ key: string }>(context)
          if (!isKey(key)) throw new Problem(400, 'This library link is not complete.')
          const old = context.owner
          context.use(key)
          if (old && old !== context.owner) library.move(old, context.owner!)
          return access(context)
        }),
        DELETE: api((context) => {
          const old = signedIn(context)
          context.use(newKey())
          library.move(old, context.owner!)
          return access(context)
        }),
      },
      '/api/key/check': {
        POST: api((context) => {
          const { key } = body<{ key: string }>(context)
          if (!isKey(key)) throw new Problem(400, 'This library link is not complete.')
          const count = (owner: string | null) => (owner ? library.list(owner).length : 0)
          return {
            designs: count(ownerOf(key)),
            yours: count(context.owner),
            same: key === context.key,
          }
        }),
      },
      '/api/tools': { GET: api(() => toolList) },
      '/api/tools/:id': {
        POST: api(async (context) => {
          const { origin, key, keep } = context
          const caller = { library, origin, key, keep }
          try {
            const {
              library_key: _,
              next: _next,
              tell_the_person: _link,
              ...result
            } = await run(idOf(context), body(context), caller)
            if (caller.key && !key) context.use(caller.key)
            return { text: format(result), design: result.design ?? null }
          } catch (error) {
            // A tool explains its own mistakes. Pass the reason on.
            throw error instanceof Problem ? error : new Problem(400, (error as Error).message)
          }
        }),
      },
      '/mcp': agent,
      '/mcp/:key': agent,
      '/d/:id': api(async (context) => {
        const id = idOf(context)
        if (id.endsWith('.txt'))
          return new Response(await stringOf(id.slice(0, -4), pageOf(context), context.owner), {
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          })
        const at = { request: context.request, path: `/d/${id}` }
        try {
          const design = library.read(id, context.owner)
          const made = design.out.includes('/')
            ? `Makes ${design.out.replace('/', ` ${design.item}/`)}. `
            : ''
          return html(at, {
            title: `${design.name} · Beltprint`,
            description: `${made}A Factorio ${design.book ? 'blueprint book' : 'blueprint'} you can open, change and copy into the game.`,
            string: `/d/${id}.txt`,
            hidden: !design.shared,
          })
        } catch {
          return html({ ...at, status: 404 }, { title: 'Not found · Beltprint', hidden: true })
        }
      }),
    },
    fetch(request: Request) {
      const { pathname: path } = new URL(request.url)
      if (request.method === 'OPTIONS' && /^\/(api|mcp|d)\b/.test(path))
        return new Response(null, { status: 204, headers: open })
      if (path === '/' || path === '/new') return finish(html({ request, path }))
      if (path.startsWith('/api/'))
        return finish(Response.json({ error: 'No such address.' }, { status: 404 }), open)
      return finish(
        site?.file(request, path, originOf(request)) ??
          html(
            { request, path: '/', status: 404 },
            { title: 'Not found · Beltprint', hidden: true },
          ),
      )
    },
    error: (error: Error) => finish(failure(error)),
  }
}

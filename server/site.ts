// Serves the built page from memory and fills in the title a link preview needs.
import { join } from 'node:path'

const types: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
  txt: 'text/plain; charset=utf-8',
  xml: 'application/xml; charset=utf-8',
  json: 'application/json',
  png: 'image/png',
  jpg: 'image/jpeg',
  woff2: 'font/woff2',
}
type File = {
  type: string
  body: Uint8Array<ArrayBuffer>
  gzip?: Uint8Array<ArrayBuffer>
  text?: string
}
export type Head = {
  title?: string
  description?: string
  path: string
  // A design's import string, for readers without JavaScript
  string?: string
  hidden?: boolean
  status?: number
}
export type Site = Awaited<ReturnType<typeof loadSite>>

export async function loadSite(folder: string) {
  const files = new Map<string, File>()
  for await (const path of new Bun.Glob('**/*').scan(folder)) {
    const body = await Bun.file(join(folder, path)).bytes()
    const type = types[path.split('.').at(-1)!] ?? 'application/octet-stream'
    const isText = /text|xml|json/.test(type)
    const text = isText ? new TextDecoder().decode(body) : undefined
    files.set('/' + path, {
      type,
      body,
      gzip: isText ? Bun.gzipSync(body) : undefined,
      // These name the address the site runs on.
      text: text?.includes('__ORIGIN__') ? text : undefined,
    })
  }

  function send(
    request: Request,
    { type, body, gzip }: File,
    headers: Record<string, string>,
    status = 200,
  ) {
    const zipped = gzip && request.headers.get('accept-encoding')?.includes('gzip')
    return new Response(zipped ? gzip : body, {
      status,
      headers: {
        'Content-Type': type,
        ...headers,
        ...(gzip && { Vary: 'Accept-Encoding' }),
        ...(zipped && { 'Content-Encoding': 'gzip' }),
      },
    })
  }

  return {
    file(request: Request, path: string, origin: string) {
      const file = files.get(path)
      if (!file || path === '/index.html') return null
      if (file.text != null)
        return new Response(file.text.replaceAll('__ORIGIN__', origin), {
          headers: { 'Content-Type': file.type },
        })
      const hashed = path.startsWith('/assets/')
      return send(request, file, {
        'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
      })
    },
    page({ title, description, path, string, hidden, status = 200 }: Head, origin: string) {
      const html = files.get('/index.html')?.text
      if (!html) return new Response('Run `bun run build` first.', { status: 503 })
      const url = origin + path
      const content = (value: string) => ({
        element: (e: HTMLRewriterTypes.Element) => void e.setAttribute('content', value),
      })
      const rewriter = new HTMLRewriter()
        .on('link[rel=canonical]', { element: (e) => void e.setAttribute('href', url) })
        .on('meta[property="og:url"]', content(url))
      if (title)
        rewriter
          .on('title', { element: (e) => void e.setInnerContent(title) })
          .on('meta[property="og:title"]', content(title))
      if (description)
        rewriter.on('meta[name=description], meta[property="og:description"]', content(description))
      rewriter.on('head', {
        element(e) {
          if (hidden) e.append('<meta name="robots" content="noindex" />', { html: true })
          if (string)
            e.append(
              `<link rel="alternate" type="text/plain" title="Factorio import string" href="${string}" />`,
              { html: true },
            )
        },
      })
      return rewriter.transform(
        new Response(html.replaceAll('__ORIGIN__', origin), {
          status,
          headers: { 'Content-Type': types.html, 'Cache-Control': 'no-cache' },
        }),
      )
    },
  }
}

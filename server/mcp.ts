// The hosted MCP endpoint. Every request stands alone, so nothing is kept between calls.
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'
import * as z from 'zod'
import { isKey, largest, megabyte, Problem } from './library'
import type { Library } from './library'
import { format, instructions, run, tools } from './tools'
import type { Caller } from './tools'

// Runs a job once the server is done with the ones before it
export type Turn = <T>(job: () => T | Promise<T>) => Promise<T>
type Visit = Omit<Caller, 'library'> & { turn: Turn }

const keyInput = z
  .string()
  .optional()
  .describe('The library_key from your first save. Opens the same library again.')

export function mcpEndpoint(library: Library) {
  const handler = createMcpHandler(
    ({ authInfo }) => {
      const { turn, ...visit } = authInfo!.extra as Visit
      const { origin, key } = visit
      const server = new McpServer(
        {
          name: 'beltprint',
          title: 'Beltprint',
          version: '1.0.0',
          websiteUrl: origin,
          icons: [{ src: origin + '/mark.svg', mimeType: 'image/svg+xml', sizes: ['any'] }],
        },
        { instructions },
      )
      for (const tool of tools) {
        server.registerTool(
          tool.name,
          {
            title: tool.title,
            description: tool.description,
            // Someone who connects without a key gets one from the first save.
            inputSchema: key ? tool.input : tool.input.extend({ key: keyInput }),
            annotations: {
              readOnlyHint: !!tool.readOnly,
              destructiveHint: !!tool.destructive,
              openWorldHint: false,
            },
          },
          async (input: Record<string, unknown>) => {
            const { key: given, ...args } = input
            if (!key && given != null && !isKey(given))
              throw new Problem(400, 'That key is not complete. Leave it out to start a library.')
            const caller = { ...visit, library, key: key ?? (given as string | undefined) ?? null }
            const result = await turn(() => run(tool.name, args, caller))
            return { content: [{ type: 'text' as const, text: format(result) }] }
          },
        )
      }
      return server
    },
    { legacy: 'stateless', maxRequestBodySize: largest + megabyte / 2 },
  )
  return (request: Request, visit: Visit) =>
    handler.fetch(request, {
      authInfo: { token: visit.key ?? '', clientId: 'library', scopes: [], extra: visit },
    })
}

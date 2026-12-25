// The hosted MCP endpoint. Every request stands alone, so nothing is kept between calls.
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server'
import * as z from 'zod'
import { isKey, Problem } from './library'
import type { Library } from './library'
import { format, instructions, run, tools } from './tools'

const keyInput = z
  .string()
  .optional()
  .describe('The library_key from your first save. Opens the same library again.')

export function mcpEndpoint(library: Library) {
  const handler = createMcpHandler(
    ({ authInfo }) => {
      const { origin, key } = authInfo!.extra as { origin: string; key: string | null }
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
            const caller = { library, origin, key: key ?? (given as string | undefined) ?? null }
            const result = await run(tool.name, args, caller)
            return { content: [{ type: 'text' as const, text: format(result) }] }
          },
        )
      }
      return server
    },
    { legacy: 'stateless', maxRequestBodySize: 8 * 1024 * 1024 },
  )
  return (request: Request, origin: string, key: string | null) =>
    handler.fetch(request, {
      authInfo: { token: key ?? '', clientId: 'library', scopes: [], extra: { origin, key } },
    })
}

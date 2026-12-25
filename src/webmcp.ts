// Offers the same tools as the /mcp address to an agent in the browser, plus two for this page.
import { api } from './api'
import { openEditor } from './editor/open'
import { navigate } from './router'
import { announce } from './ui'

type Tool = {
  name: string
  title?: string
  description: string
  inputSchema?: object
  annotations?: { readOnlyHint?: boolean; untrustedContentHint?: boolean }
  execute: (input: Record<string, unknown>) => Promise<string>
}
declare global {
  interface Document {
    modelContext?: { registerTool: (tool: Tool) => Promise<void> | void }
  }
}

export async function registerTools() {
  const { modelContext } = document
  if (!modelContext) return
  const add = async (tool: Tool) => {
    try {
      await modelContext.registerTool(tool)
    } catch (error) {
      console.warn(`The browser refused the tool ${tool.name}.`, error)
    }
  }
  void add({
    name: 'get_open_design',
    title: 'Get the open design',
    description:
      'Say which design and page the person has open, and which parts they selected. Use the ID with the other tools.',
    annotations: { readOnlyHint: true, untrustedContentHint: true },
    async execute() {
      const editor = openEditor()
      if (!editor) return 'The person is looking at the library. No design is open.'
      await editor.saving.flush()
      const { entry } = editor.saving
      const selected = [...editor.selection].map(
        ({ name, recipe, position }) =>
          `${name}${recipe ? ` (${recipe})` : ''} at ${position.x}, ${position.y}`,
      )
      return [
        `design: ${entry?.id ?? 'not saved yet, it starts with the first change'}`,
        `name: ${editor.name}`,
        `page: ${editor.page + 1}`,
        selected.length && `selected parts, by center: ${selected.slice(0, 50).join('; ')}`,
      ]
        .filter(Boolean)
        .join('\n')
    },
  })
  void add({
    name: 'open_design',
    title: 'Open a design',
    description: 'Show a design to the person in the editor.',
    inputSchema: {
      type: 'object',
      properties: {
        design: { type: 'string', description: 'The design ID.' },
        page: { type: 'integer', minimum: 1, description: 'Page of a book.' },
      },
      required: ['design'],
    },
    async execute({ design, page }) {
      const { name } = await api.read(String(design))
      navigate(`/d/${design}` + (page ? `?page=${Number(page)}` : ''))
      announce(`An agent opened ${name}`)
      return `Opened ${name}.`
    },
  })
  const tools = await api.tools().catch(() => [])
  for (const { name, title, description, inputSchema, readOnly } of tools)
    void add({
      name,
      title,
      description,
      inputSchema,
      // Names and notes in designs come from other people.
      annotations: { readOnlyHint: readOnly, untrustedContentHint: true },
      async execute(input) {
        // Store what the person just drew, so the agent works on the same thing.
        await openEditor()?.saving.flush()
        const { text, design } = await api.tool(name, input)
        // Something new appears in front of the person right away.
        if (
          design &&
          /^(create_design|build_line)$/.test(name) &&
          openEditor()?.saving.entry?.id !== design
        )
          navigate('/d/' + design)
        return text
      },
    })
}

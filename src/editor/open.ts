import type { Editor } from './editor'

// The editor on screen, for the tools a browser agent calls.
let open: Editor | null = null
export const openEditor = () => open
export const setOpenEditor = (editor: Editor | null) => void (open = editor)

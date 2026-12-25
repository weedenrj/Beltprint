import { createContext, useContext, useSyncExternalStore } from 'react'
import type { Editor } from './editor'

const EditorContext = createContext<Editor | null>(null)
export const EditorProvider = EditorContext.Provider
// The open editor. The component draws again whenever it changes.
export function useEditor() {
  const editor = useContext(EditorContext)!
  useSyncExternalStore(editor.subscribe, editor.version)
  return editor
}

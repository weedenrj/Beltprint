import type { Access, Design, Entry, Listing, Saved, ToolInfo } from '../shared/api'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function call<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch('/api' + path, {
      method,
      ...(body !== undefined && {
        body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json' },
      }),
    })
  } catch {
    throw new ApiError(0, 'No connection to Beltprint.')
  }
  const data = await response.json().catch(() => null)
  if (response.ok && data) return data as T
  throw new ApiError(
    response.status,
    data?.error ??
      (response.status === 413
        ? 'This design is too large. One can take up to 3 MB.'
        : 'Beltprint did not answer. Try again in a moment.'),
  )
}

export const api = {
  library: (query = '') => call<Listing>('/library?q=' + encodeURIComponent(query)),
  read: (id: string) => call<Design>('/designs/' + id),
  create: (content: Saved) => call<Entry>('/designs', 'POST', content),
  save: (id: string, content: Partial<Saved>) => call<Entry>('/designs/' + id, 'PUT', content),
  remove: (id: string) => call('/designs/' + id, 'DELETE'),
  restore: (id: string) => call<Entry>(`/designs/${id}/restore`, 'POST'),
  access: () => call<Access>('/key', 'POST'),
  resetKey: () => call<Access>('/key', 'DELETE'),
  openLibrary: (key: string) => call<Access>('/key', 'PUT', { key }),
  checkKey: (key: string) =>
    call<{ designs: number; yours: number; same: boolean }>('/key/check', 'POST', { key }),
  tools: () => call<ToolInfo[]>('/tools'),
  tool: (name: string, args: unknown) =>
    call<{ text: string; design: string | null }>('/tools/' + name, 'POST', args),
}
// The import string of a design or of one page, exactly as the game reads it
export async function stringOf(id: string, page?: number) {
  const response = await fetch(`/d/${id}.txt` + (page ? '?page=' + page : ''))
  if (!response.ok) throw new ApiError(response.status, 'This design could not be read.')
  return response.text()
}
export const previewOf = ({ id, revision }: Entry, page?: number) =>
  `/api/designs/${id}/preview.svg?v=${revision}` + (page ? `&page=${page}` : '')

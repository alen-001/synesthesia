import type { Note } from '../player/types'
import type { JobEvent, NotesDoc, SearchResult, SongMeta } from './types'

export async function searchYoutube(query: string, n = 5): Promise<SearchResult[]> {
  const res = await fetch('/api/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, n }),
  })
  if (!res.ok) throw new Error(`Search failed (${res.status})`)
  return res.json()
}

export async function importUrl(url: string, mode?: string): Promise<{ jobId: string; songId: string }> {
  const form = new FormData()
  form.set('url', url)
  if (mode) form.set('mode', mode)
  const res = await fetch('/api/import', { method: 'POST', body: form })
  if (!res.ok) throw new Error(`Import failed (${res.status})`)
  return res.json()
}

export async function importFile(file: File, mode?: string): Promise<{ jobId: string; songId: string }> {
  const form = new FormData()
  form.set('file', file)
  if (mode) form.set('mode', mode)
  const res = await fetch('/api/import', { method: 'POST', body: form })
  if (!res.ok) throw new Error(`Import failed (${res.status})`)
  return res.json()
}

/** Streams job progress over SSE. Returns an unsubscribe function. */
export function watchJob(jobId: string, onEvent: (e: JobEvent) => void): () => void {
  const source = new EventSource(`/api/jobs/${jobId}/events`)
  source.onmessage = (ev) => {
    const data = JSON.parse(ev.data) as JobEvent
    onEvent(data)
    if (data.done) source.close()
  }
  source.onerror = () => {
    onEvent({ stage: 'error', percent: 0, done: true, error: 'Lost connection to the import job', song_id: null })
    source.close()
  }
  return () => source.close()
}

export async function listSongs(): Promise<SongMeta[]> {
  const res = await fetch('/api/songs')
  if (!res.ok) throw new Error(`Listing songs failed (${res.status})`)
  return res.json()
}

export async function getSong(songId: string): Promise<NotesDoc> {
  const res = await fetch(`/api/songs/${songId}`)
  if (!res.ok) throw new Error(`Loading song failed (${res.status})`)
  return res.json()
}

export async function deleteSong(songId: string): Promise<void> {
  const res = await fetch(`/api/songs/${songId}`, { method: 'DELETE' })
  if (!res.ok) throw new Error(`Delete failed (${res.status})`)
}

/** Persists edited notes (from the piano roll) back to a backend-imported song. */
export async function saveSongNotes(songId: string, notes: Note[]): Promise<void> {
  const res = await fetch(`/api/songs/${songId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      notes: notes.map((n) => ({ pitch: n.pitch, start: n.start, end: n.end, velocity: n.velocity, hand: n.hand })),
    }),
  })
  if (!res.ok) throw new Error(`Save failed (${res.status})`)
}

/** Maps the backend's notes.json shape onto the frontend's Note type,
 * assigning a stable id (the backend doesn't have one) and defaulting a
 * null hand to 'R' - the pipeline always runs hand-split before saving,
 * so this is a safety net rather than the expected path.
 */
export function notesDocToPlayerNotes(doc: NotesDoc): Note[] {
  return doc.notes.map((n, i) => ({
    id: i,
    pitch: n.pitch,
    start: n.start,
    end: n.end,
    velocity: n.velocity,
    hand: n.hand ?? 'R',
  }))
}

export function looksLikeUrl(text: string): boolean {
  return /^https?:\/\//i.test(text.trim())
}

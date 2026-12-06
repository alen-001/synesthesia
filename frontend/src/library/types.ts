export interface SearchResult {
  video_id: string
  title: string
  channel: string
  duration_sec: number
  thumbnail: string | null
  url: string
}

export interface SongMeta {
  songId: string
  title: string
  durationSec: number
  thumbnail: string | null
  model: string
  createdAt: string
  lastPracticed: string | null
}

export interface BackendNote {
  pitch: number
  start: number
  end: number
  velocity: number
  hand: 'L' | 'R' | null
}

export interface NotesDoc {
  version: number
  songId: string
  durationSec: number
  tempoBpm: number
  key: string
  beats: number[]
  downbeats: number[]
  pedal: { start: number; end: number }[]
  notes: BackendNote[]
  source: Record<string, unknown>
  transcription: Record<string, unknown>
  meta: SongMeta
}

export interface JobEvent {
  stage: string
  percent: number
  done: boolean
  error: string | null
  song_id: string | null
}

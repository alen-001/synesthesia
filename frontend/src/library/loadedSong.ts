import type { Note } from '../player/types'

/** Unified shape for a song ready to hand to the player, regardless of
 * whether it came from the backend library or a locally dropped .mid.
 */
export interface LoadedSong {
  notes: Note[]
  durationSec: number
  title: string
  songId?: string
  beats?: number[]
  downbeats?: number[]
  key?: string
  tempoBpm?: number
}

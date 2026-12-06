import type { Note } from './types'

export type ScoreResult = 'hit' | 'early' | 'late' | 'missed'

export interface PlayedEvent {
  pitch: number
  time: number // seconds, same domain as Note.start (song position)
}

export interface ScoredNote {
  note: Note
  result: ScoreResult
  deltaSec: number | null // played time - note.start; null when missed
}

const DEFAULT_TOLERANCE_SEC = 0.1
const DEFAULT_PERFECT_BAND_SEC = 0.04

/**
 * Matches played note-on events against expected notes by pitch and time
 * proximity, classifying each expected note as `hit` (within the perfect
 * band), `early`/`late` (within tolerance but outside it), or `missed` (no
 * matching event within tolerance). Each played event is claimed by at most
 * one note: the closest unclaimed expected note of the same pitch.
 *
 * `expected` and `played` must be in the same time domain (song position,
 * seconds). Results are returned in the same order as `expected`, so
 * callers can zip them back up positionally.
 */
export function scoreNotes(
  expected: Note[],
  played: PlayedEvent[],
  toleranceSec = DEFAULT_TOLERANCE_SEC,
  perfectBandSec = DEFAULT_PERFECT_BAND_SEC,
): ScoredNote[] {
  const byPitch = new Map<number, PlayedEvent[]>()
  for (const p of played) {
    const list = byPitch.get(p.pitch)
    if (list) list.push(p)
    else byPitch.set(p.pitch, [p])
  }
  for (const list of byPitch.values()) list.sort((a, b) => a.time - b.time)

  const used = new Set<PlayedEvent>()
  const results: ScoredNote[] = new Array(expected.length)

  // Resolve in start-time order so earlier notes get first claim on a
  // nearby played event, but write results back at their original index.
  const order = expected.map((_, i) => i).sort((a, b) => expected[a].start - expected[b].start)

  for (const index of order) {
    const note = expected[index]
    const candidates = byPitch.get(note.pitch) ?? []
    let best: PlayedEvent | null = null
    let bestDelta = Infinity
    for (const c of candidates) {
      if (used.has(c)) continue
      const delta = Math.abs(c.time - note.start)
      if (delta <= toleranceSec && delta < bestDelta) {
        best = c
        bestDelta = delta
      }
    }
    if (!best) {
      results[index] = { note, result: 'missed', deltaSec: null }
      continue
    }
    used.add(best)
    const deltaSec = best.time - note.start
    const result: ScoreResult = Math.abs(deltaSec) <= perfectBandSec ? 'hit' : deltaSec < 0 ? 'early' : 'late'
    results[index] = { note, result, deltaSec }
  }

  return results
}

/** Notes whose tolerance window has fully elapsed by `position`, safe to score as resolved/missed. */
export function resolvableNotes(notes: Note[], position: number, toleranceSec = DEFAULT_TOLERANCE_SEC): Note[] {
  return notes.filter((n) => n.start + toleranceSec <= position)
}

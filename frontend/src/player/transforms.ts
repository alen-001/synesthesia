import type { Hand, Note } from './types'

/** Transposes every note by `semitones`, clamping to the valid MIDI range. */
export function transposeNotes(notes: Note[], semitones: number): Note[] {
  if (semitones === 0) return notes
  return notes.map((n) => ({
    ...n,
    pitch: Math.max(0, Math.min(127, n.pitch + semitones)),
  }))
}

/**
 * Per-hand practice mode: `play` = computer sounds it, `mute` = neither
 * sounded nor required from the player, `you` = shown but not sounded by
 * the computer, and expected from the player (wait mode / scoring).
 */
export type HandMode = 'play' | 'mute' | 'you'

export interface HandModes {
  L: HandMode
  R: HandMode
}

/** Notes the computer should sound during normal playback. */
export function notesForComputer(notes: Note[], modes: HandModes): Note[] {
  return notes.filter((n) => modes[n.hand] === 'play')
}

/** Notes expected from the player (wait-mode checkpoints and scoring). */
export function notesForPlayer(notes: Note[], modes: HandModes): Note[] {
  return notes.filter((n) => modes[n.hand] === 'you')
}

/**
 * Splits notes between left and right hand by pitch, with hysteresis around
 * the split point so a melody line hovering near the boundary doesn't
 * flicker between hands note to note.
 *
 * Notes must be processed in start-time order. `margin` is the half-width
 * (in semitones) of the band around `splitPoint` where the previous note's
 * hand assignment wins instead of a hard pitch comparison.
 */
export function splitHands(notes: Note[], splitPoint = 60, margin = 2): Note[] {
  const sorted = [...notes].sort((a, b) => a.start - b.start)
  let lastHand: Hand = 'R'
  return sorted.map((n) => {
    let hand: Hand
    if (n.pitch >= splitPoint + margin) hand = 'R'
    else if (n.pitch < splitPoint - margin) hand = 'L'
    else hand = lastHand
    lastHand = hand
    return { ...n, hand }
  })
}

/**
 * Maps a raw accumulated song position into the active A-B loop range, if
 * one is set. With no loop (either bound null) the position passes through
 * unchanged, clamped to [0, durationSec].
 */
export function wrapLoopPosition(
  position: number,
  durationSec: number,
  loopA: number | null,
  loopB: number | null,
): number {
  if (loopA != null && loopB != null && loopB > loopA && position >= loopB) {
    const loopLen = loopB - loopA
    return loopA + ((position - loopA) % loopLen)
  }
  return Math.max(0, Math.min(position, durationSec))
}

/** Clamps a tempo rate to the supported 25%-200% range. */
export function clampTempoRate(rate: number): number {
  return Math.max(0.25, Math.min(2.0, rate))
}

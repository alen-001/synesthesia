import type { Note } from './types'

export interface Checkpoint {
  time: number // start time shared by this chord group (song position, seconds)
  pitches: number[]
}

/**
 * Groups notes into chord checkpoints by start time (within `epsilonSec` of
 * each other). Wait mode uses these to decide when playback should stall:
 * it must not advance past a checkpoint until every pitch in it is held.
 */
export function computeCheckpoints(notes: Note[], epsilonSec = 0.05): Checkpoint[] {
  const sorted = [...notes].sort((a, b) => a.start - b.start)
  const checkpoints: Checkpoint[] = []
  for (const note of sorted) {
    const last = checkpoints[checkpoints.length - 1]
    if (last && note.start - last.time <= epsilonSec) {
      if (!last.pitches.includes(note.pitch)) last.pitches.push(note.pitch)
    } else {
      checkpoints.push({ time: note.start, pitches: [note.pitch] })
    }
  }
  return checkpoints
}

/** Index of the first checkpoint at or after `position`, or -1 if none remain. */
export function findNextCheckpointIndex(checkpoints: Checkpoint[], position: number): number {
  return checkpoints.findIndex((c) => c.time >= position - 1e-6)
}

/** Whether every required pitch in a checkpoint is currently held down. */
export function checkpointSatisfied(checkpoint: Checkpoint, heldPitches: ReadonlySet<number>): boolean {
  return checkpoint.pitches.every((p) => heldPitches.has(p))
}

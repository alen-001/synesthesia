import { describe, expect, it } from 'vitest'
import type { Note } from './types'
import { checkpointSatisfied, computeCheckpoints, findNextCheckpointIndex } from './waitGate'

let nextId = 0
function note(partial: Partial<Note>): Note {
  return { id: nextId++, pitch: 60, start: 0, end: 1, velocity: 80, hand: 'R', ...partial }
}

describe('computeCheckpoints', () => {
  it('groups simultaneous notes into one checkpoint', () => {
    const notes = [note({ pitch: 60, start: 1.0 }), note({ pitch: 64, start: 1.01 }), note({ pitch: 67, start: 1.02 })]
    const checkpoints = computeCheckpoints(notes, 0.05)
    expect(checkpoints).toHaveLength(1)
    expect(checkpoints[0].pitches.sort()).toEqual([60, 64, 67])
  })

  it('separates notes further apart than epsilon into distinct checkpoints', () => {
    const notes = [note({ pitch: 60, start: 1.0 }), note({ pitch: 64, start: 2.0 })]
    const checkpoints = computeCheckpoints(notes, 0.05)
    expect(checkpoints).toHaveLength(2)
  })

  it('processes notes regardless of input order and dedupes repeated pitches', () => {
    const notes = [note({ pitch: 64, start: 1.0 }), note({ pitch: 60, start: 0.0 }), note({ pitch: 60, start: 1.01 })]
    const checkpoints = computeCheckpoints(notes, 0.05)
    expect(checkpoints.map((c) => c.time)).toEqual([0.0, 1.0])
    expect(checkpoints[1].pitches).toEqual([64, 60])
  })
})

describe('findNextCheckpointIndex', () => {
  const checkpoints = computeCheckpoints([note({ start: 1.0 }), note({ pitch: 64, start: 3.0 })], 0.05)

  it('finds the first checkpoint at or after the given position', () => {
    expect(findNextCheckpointIndex(checkpoints, 0)).toBe(0)
    expect(findNextCheckpointIndex(checkpoints, 1.5)).toBe(1)
  })

  it('returns -1 once past every checkpoint', () => {
    expect(findNextCheckpointIndex(checkpoints, 10)).toBe(-1)
  })
})

describe('checkpointSatisfied', () => {
  it('is true only once every required pitch is held', () => {
    const checkpoint = { time: 1.0, pitches: [60, 64, 67] }
    expect(checkpointSatisfied(checkpoint, new Set([60, 64]))).toBe(false)
    expect(checkpointSatisfied(checkpoint, new Set([60, 64, 67]))).toBe(true)
    expect(checkpointSatisfied(checkpoint, new Set([60, 64, 67, 72]))).toBe(true)
  })
})

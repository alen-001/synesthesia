import { describe, expect, it } from 'vitest'
import type { Note } from './types'
import { resolvableNotes, scoreNotes } from './scoring'

let nextId = 0
function note(partial: Partial<Note>): Note {
  return { id: nextId++, pitch: 60, start: 0, end: 1, velocity: 80, hand: 'R', ...partial }
}

describe('scoreNotes', () => {
  it('marks a note played within the perfect band as a hit', () => {
    const notes = [note({ pitch: 60, start: 1.0 })]
    const results = scoreNotes(notes, [{ pitch: 60, time: 1.02 }])
    expect(results[0].result).toBe('hit')
    expect(results[0].deltaSec).toBeCloseTo(0.02)
  })

  it('marks an early-but-in-tolerance note as early', () => {
    const notes = [note({ pitch: 60, start: 1.0 })]
    const results = scoreNotes(notes, [{ pitch: 60, time: 0.93 }])
    expect(results[0].result).toBe('early')
  })

  it('marks a late-but-in-tolerance note as late', () => {
    const notes = [note({ pitch: 60, start: 1.0 })]
    const results = scoreNotes(notes, [{ pitch: 60, time: 1.07 }])
    expect(results[0].result).toBe('late')
  })

  it('marks a note with no nearby played event as missed', () => {
    const notes = [note({ pitch: 60, start: 1.0 })]
    const results = scoreNotes(notes, [{ pitch: 60, time: 3.0 }])
    expect(results[0].result).toBe('missed')
    expect(results[0].deltaSec).toBeNull()
  })

  it('does not let one played event satisfy two expected notes', () => {
    const notes = [note({ pitch: 60, start: 1.0 }), note({ pitch: 60, start: 1.03 })]
    const results = scoreNotes(notes, [{ pitch: 60, time: 1.0 }])
    const resultSet = results.map((r) => r.result)
    expect(resultSet.filter((r) => r !== 'missed')).toHaveLength(1)
  })

  it('matches each expected note to the closest played event of the same pitch', () => {
    const notes = [note({ pitch: 60, start: 1.0 }), note({ pitch: 60, start: 2.0 })]
    const results = scoreNotes(notes, [
      { pitch: 60, time: 1.01 },
      { pitch: 60, time: 2.02 },
    ])
    expect(results[0].result).toBe('hit')
    expect(results[1].result).toBe('hit')
  })

  it('ignores played events on a different pitch', () => {
    const notes = [note({ pitch: 60, start: 1.0 })]
    const results = scoreNotes(notes, [{ pitch: 61, time: 1.0 }])
    expect(results[0].result).toBe('missed')
  })

  it('returns results in the same order as the input notes', () => {
    const notes = [note({ pitch: 72, start: 2.0 }), note({ pitch: 60, start: 1.0 })]
    const results = scoreNotes(notes, [
      { pitch: 60, time: 1.0 },
      { pitch: 72, time: 2.0 },
    ])
    expect(results.map((r) => r.note.pitch)).toEqual([72, 60])
    expect(results.every((r) => r.result === 'hit')).toBe(true)
  })
})

describe('resolvableNotes', () => {
  it('keeps only notes whose tolerance window has fully elapsed', () => {
    const notes = [note({ start: 1.0 }), note({ start: 5.0 })]
    const result = resolvableNotes(notes, 2.0, 0.1)
    expect(result).toEqual([notes[0]])
  })
})

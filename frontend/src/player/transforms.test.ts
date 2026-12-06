import { describe, expect, it } from 'vitest'
import type { Note } from './types'
import {
  clampTempoRate,
  notesForComputer,
  notesForPlayer,
  splitHands,
  transposeNotes,
  wrapLoopPosition,
} from './transforms'

let nextId = 0
function note(partial: Partial<Note>): Note {
  return { id: nextId++, pitch: 60, start: 0, end: 1, velocity: 80, hand: 'R', ...partial }
}

describe('transposeNotes', () => {
  it('shifts pitch by the given semitones', () => {
    const notes = [note({ pitch: 60 }), note({ pitch: 64 })]
    expect(transposeNotes(notes, 3).map((n) => n.pitch)).toEqual([63, 67])
  })

  it('clamps to the valid MIDI range', () => {
    const notes = [note({ pitch: 1 }), note({ pitch: 126 })]
    expect(transposeNotes(notes, -12).map((n) => n.pitch)).toEqual([0, 114])
    expect(transposeNotes(notes, 12).map((n) => n.pitch)).toEqual([13, 127])
  })

  it('is a no-op for zero semitones (and keeps identity)', () => {
    const notes = [note({ pitch: 60 })]
    expect(transposeNotes(notes, 0)).toBe(notes)
  })
})

describe('notesForComputer', () => {
  const notes = [note({ hand: 'L', pitch: 40 }), note({ hand: 'R', pitch: 70 })]

  it('plays both hands when both are in play mode', () => {
    expect(notesForComputer(notes, { L: 'play', R: 'play' })).toEqual(notes)
  })

  it('excludes a muted or player-assigned hand', () => {
    expect(notesForComputer(notes, { L: 'mute', R: 'play' })).toEqual([notes[1]])
    expect(notesForComputer(notes, { L: 'play', R: 'you' })).toEqual([notes[0]])
  })

  it('plays nothing when both hands are off', () => {
    expect(notesForComputer(notes, { L: 'mute', R: 'you' })).toEqual([])
  })
})

describe('notesForPlayer', () => {
  const notes = [note({ hand: 'L', pitch: 40 }), note({ hand: 'R', pitch: 70 })]

  it('returns only hands set to "you"', () => {
    expect(notesForPlayer(notes, { L: 'you', R: 'play' })).toEqual([notes[0]])
    expect(notesForPlayer(notes, { L: 'mute', R: 'you' })).toEqual([notes[1]])
  })

  it('returns nothing when no hand is assigned to the player', () => {
    expect(notesForPlayer(notes, { L: 'play', R: 'mute' })).toEqual([])
  })
})

describe('splitHands', () => {
  it('assigns clearly low notes to the left hand and high notes to the right', () => {
    const notes = [note({ pitch: 40, start: 0 }), note({ pitch: 80, start: 1 })]
    const result = splitHands(notes, 60, 2)
    expect(result.find((n) => n.pitch === 40)!.hand).toBe('L')
    expect(result.find((n) => n.pitch === 80)!.hand).toBe('R')
  })

  it('uses hysteresis so a note inside the margin keeps the previous hand', () => {
    // Melody starts clearly in the left hand, then wobbles right at the boundary.
    const notes = [
      note({ pitch: 40, start: 0 }), // clearly L
      note({ pitch: 61, start: 1 }), // inside [58,62) margin band -> should stay L
      note({ pitch: 65, start: 2 }), // clearly R
      note({ pitch: 59, start: 3 }), // inside margin band -> should stay R
    ]
    const result = splitHands(notes, 60, 2)
    expect(result.map((n) => n.hand)).toEqual(['L', 'L', 'R', 'R'])
  })

  it('processes notes in start-time order regardless of input order', () => {
    const notes = [
      note({ pitch: 65, start: 2 }),
      note({ pitch: 40, start: 0 }),
      note({ pitch: 61, start: 1 }),
    ]
    const result = splitHands(notes, 60, 2)
    const byStart = [...result].sort((a, b) => a.start - b.start)
    expect(byStart.map((n) => n.hand)).toEqual(['L', 'L', 'R'])
  })
})

describe('wrapLoopPosition', () => {
  it('passes position through unchanged with no loop set', () => {
    expect(wrapLoopPosition(5, 10, null, null)).toBe(5)
  })

  it('clamps to the song duration with no loop set', () => {
    expect(wrapLoopPosition(15, 10, null, null)).toBe(10)
    expect(wrapLoopPosition(-1, 10, null, null)).toBe(0)
  })

  it('wraps back to loopA once position reaches loopB', () => {
    expect(wrapLoopPosition(4, 100, 2, 4)).toBe(2)
    expect(wrapLoopPosition(5, 100, 2, 4)).toBe(3)
    expect(wrapLoopPosition(7, 100, 2, 4)).toBe(3)
  })

  it('leaves position alone before loopB is reached', () => {
    expect(wrapLoopPosition(3, 100, 2, 4)).toBe(3)
  })
})

describe('clampTempoRate', () => {
  it('clamps below 25% up to 0.25', () => {
    expect(clampTempoRate(0.1)).toBe(0.25)
  })

  it('clamps above 200% down to 2.0', () => {
    expect(clampTempoRate(3)).toBe(2.0)
  })

  it('passes through values in range', () => {
    expect(clampTempoRate(1.0)).toBe(1.0)
  })
})

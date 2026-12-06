export type Hand = 'L' | 'R'

export interface Note {
  id: number // stable identity, survives transpose/hand-split copies
  pitch: number // MIDI note number, 21-108
  start: number // seconds
  end: number // seconds
  velocity: number // 0-127
  hand: Hand
}

export interface NoteDoc {
  durationSec: number
  notes: Note[]
}

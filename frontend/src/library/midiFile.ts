import { Midi } from '@tonejs/midi'
import { splitHands } from '../player/transforms'
import type { Note, NoteDoc } from '../player/types'

/** Parses a dropped/selected .mid file into the player's note representation. */
export async function parseMidiFile(file: File): Promise<NoteDoc> {
  const buffer = await file.arrayBuffer()
  const midi = new Midi(buffer)

  const notes: Note[] = []
  let id = 0
  for (const track of midi.tracks) {
    for (const n of track.notes) {
      notes.push({
        id: id++,
        pitch: n.midi,
        start: n.time,
        end: n.time + n.duration,
        velocity: Math.round(n.velocity * 127),
        hand: 'R', // placeholder, overwritten by splitHands below
      })
    }
  }

  return {
    durationSec: midi.duration,
    notes: splitHands(notes),
  }
}

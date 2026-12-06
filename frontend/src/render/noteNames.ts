const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

/** Scientific pitch notation for a MIDI note number, e.g. 60 -> "C4". */
export function pitchName(pitch: number): string {
  const octave = Math.floor(pitch / 12) - 1
  return `${NAMES[((pitch % 12) + 12) % 12]}${octave}`
}

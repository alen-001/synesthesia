import type { NoteHandle } from 'smplr'
import type { PianoSampler } from '../audio/piano'
import type { MidiNoteEvent } from './midi'

const LATENCY_SAMPLE_WINDOW = 20

/**
 * Plays incoming MIDI note events through the shared piano sampler and
 * tracks which pitches are physically held down right now (independent of
 * sustain pedal) for wait-mode and scoring to read. Sustain (CC64) is
 * handled here too: a note released while the pedal is down keeps sounding
 * until the pedal lifts, but it's no longer "held" for gameplay purposes.
 */
export class LiveInputPlayer {
  readonly heldPitches = new Set<number>()
  private sustainOn = false
  private sustainedPitches = new Set<number>()
  private voices = new Map<number, NoteHandle>()
  private latencySamples: number[] = []
  private piano: PianoSampler

  constructor(piano: PianoSampler) {
    this.piano = piano
  }

  get latencyMs(): number | null {
    if (this.latencySamples.length === 0) return null
    return this.latencySamples.reduce((a, b) => a + b, 0) / this.latencySamples.length
  }

  handleNote(e: MidiNoteEvent) {
    if (e.type === 'on') {
      this.heldPitches.add(e.pitch)
      this.voices.get(e.pitch)?.stop()
      const handle = this.piano.startLive(e.pitch, e.velocity, e.time, (ms) => {
        this.latencySamples.push(ms)
        if (this.latencySamples.length > LATENCY_SAMPLE_WINDOW) this.latencySamples.shift()
      })
      this.voices.set(e.pitch, handle)
    } else {
      this.heldPitches.delete(e.pitch)
      if (this.sustainOn) {
        this.sustainedPitches.add(e.pitch)
      } else {
        this.voices.get(e.pitch)?.stop()
        this.voices.delete(e.pitch)
      }
    }
  }

  handleSustain(on: boolean) {
    this.sustainOn = on
    if (!on) {
      for (const pitch of this.sustainedPitches) {
        this.voices.get(pitch)?.stop()
        this.voices.delete(pitch)
      }
      this.sustainedPitches.clear()
    }
  }

  stopAll() {
    for (const handle of this.voices.values()) handle.stop()
    this.voices.clear()
    this.heldPitches.clear()
    this.sustainedPitches.clear()
  }
}

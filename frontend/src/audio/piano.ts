import { SplendidGrandPiano, type NoteHandle } from 'smplr'

/** Loads the sampled grand piano once and shares it across the app. */
export class PianoSampler {
  readonly ctx: AudioContext
  private instrument: ReturnType<typeof SplendidGrandPiano>
  readonly ready: Promise<void>

  constructor(ctx: AudioContext) {
    this.ctx = ctx
    this.instrument = SplendidGrandPiano(ctx)
    this.ready = this.instrument.ready
  }

  /** Schedules a note at an absolute AudioContext time, for song playback. */
  start(pitch: number, velocity: number, time: number, duration: number) {
    this.instrument.start({ note: pitch, velocity, time, duration })
  }

  /**
   * Starts a note with no preset duration, for live keyboard input - the
   * caller stops it explicitly on note-off (or pedal release). `onLatency`
   * reports the gap, in ms, between the requested time and when the voice
   * actually started.
   */
  startLive(pitch: number, velocity: number, time: number, onLatency?: (ms: number) => void): NoteHandle {
    return this.instrument.start({
      note: pitch,
      velocity,
      time,
      duration: null,
      onStart: (event) => {
        if (onLatency && typeof event === 'object' && typeof event.time === 'number') {
          onLatency((this.ctx.currentTime - event.time) * 1000)
        }
      },
    })
  }

  stopAll() {
    this.instrument.stop()
  }
}

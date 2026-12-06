import { SplendidGrandPiano } from 'smplr'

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

  /** Schedules a note at an absolute AudioContext time. */
  start(pitch: number, velocity: number, time: number, duration: number) {
    this.instrument.start({ note: pitch, velocity, time, duration })
  }

  stopAll() {
    this.instrument.stop()
  }
}

import type { PianoSampler } from '../audio/piano'
import type { Note } from './types'
import type { Transport } from './transport'

const LOOKAHEAD_SEC = 0.15
const TICK_MS = 25

/**
 * Schedules audible notes slightly ahead of playback on the audio clock, per
 * the PRD's look-ahead scheduler. Decoupled from rendering: the falling-notes
 * view reads `transport.position` directly and never touches this class.
 */
export class Scheduler {
  private transport: Transport
  private piano: PianoSampler
  private notes: Note[] = []
  private scheduledUpTo = 0
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(transport: Transport, piano: PianoSampler) {
    this.transport = transport
    this.piano = piano
  }

  /** Replaces the set of currently-audible notes (already hand-filtered, transposed). */
  setNotes(notes: Note[]) {
    this.notes = [...notes].sort((a, b) => a.start - b.start)
  }

  start() {
    if (this.timer) return
    this.resetCursor()
    this.timer = setInterval(() => this.tick(), TICK_MS)
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    this.piano.stopAll()
  }

  /** Call after seek/pause/rate-change/note-set changes so stale notes aren't replayed. */
  resetCursor() {
    this.scheduledUpTo = this.transport.position
    this.piano.stopAll()
  }

  private tick() {
    if (!this.transport.playing) return

    const ctx = this.piano.ctx
    const horizonCtxTime = ctx.currentTime + LOOKAHEAD_SEC
    const horizonPos = this.transport.positionAtTime(horizonCtxTime)
    const from = this.scheduledUpTo
    const to = horizonPos

    // A loop wrap makes `to` appear to go backwards; schedule the tail of the
    // old pass through the loop end, then the head of the new pass from loopA.
    if (to < from) {
      const loopB = this.transport.loopB ?? this.transport.position
      this.scheduleRange(from, loopB, ctx.currentTime, horizonCtxTime)
      const loopA = this.transport.loopA ?? 0
      this.scheduleRange(loopA, to, ctx.currentTime, horizonCtxTime)
    } else {
      this.scheduleRange(from, to, ctx.currentTime, horizonCtxTime)
    }

    this.scheduledUpTo = to
  }

  private scheduleRange(from: number, to: number, nowCtxTime: number, horizonCtxTime: number) {
    if (to <= from) return
    const rate = this.transport.rate
    for (const note of this.notes) {
      if (note.start < from || note.start >= to) continue
      // Map song position -> absolute ctx time by proportioning within this tick's window.
      const frac = (note.start - from) / (to - from)
      const ctxTime = nowCtxTime + frac * (horizonCtxTime - nowCtxTime)
      const duration = (note.end - note.start) / rate
      this.piano.start(note.pitch, note.velocity, ctxTime, duration)
    }
  }
}

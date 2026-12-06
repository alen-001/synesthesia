import { clampTempoRate, wrapLoopPosition } from './transforms'

/**
 * Owns song position as a function of `AudioContext.currentTime`. Audio and
 * the falling-notes renderer both read `position` from here so they can
 * never drift apart: there is exactly one clock.
 */
export class Transport {
  private ctx: AudioContext
  private durationSec: number
  private startCtxTime: number
  private startPosition = 0
  private _rate = 1.0
  private _playing = false
  private _loopA: number | null = null
  private _loopB: number | null = null

  constructor(ctx: AudioContext, durationSec: number) {
    this.ctx = ctx
    this.durationSec = durationSec
    this.startCtxTime = ctx.currentTime
  }

  /** Song position (seconds) at a given absolute AudioContext time. */
  positionAtTime(ctxTime: number): number {
    const raw = this._playing
      ? this.startPosition + (ctxTime - this.startCtxTime) * this._rate
      : this.startPosition
    return wrapLoopPosition(raw, this.durationSec, this._loopA, this._loopB)
  }

  get position(): number {
    return this.positionAtTime(this.ctx.currentTime)
  }

  get playing(): boolean {
    return this._playing
  }

  get rate(): number {
    return this._rate
  }

  /** Changes tempo, rescaling around the current position so playback doesn't jump. */
  set rate(r: number) {
    const pos = this.position
    this._rate = clampTempoRate(r)
    this.startPosition = pos
    this.startCtxTime = this.ctx.currentTime
  }

  get loopA(): number | null {
    return this._loopA
  }

  get loopB(): number | null {
    return this._loopB
  }

  setLoop(a: number | null, b: number | null) {
    this._loopA = a
    this._loopB = b
  }

  setDuration(durationSec: number) {
    this.durationSec = durationSec
  }

  play() {
    if (this._playing) return
    this.startPosition = this.position
    this.startCtxTime = this.ctx.currentTime
    this._playing = true
  }

  pause() {
    if (!this._playing) return
    this.startPosition = this.position
    this._playing = false
  }

  seek(pos: number) {
    this.startPosition = Math.max(0, Math.min(pos, this.durationSec))
    this.startCtxTime = this.ctx.currentTime
  }
}

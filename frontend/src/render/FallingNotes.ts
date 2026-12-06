import { buildKeyboardGeometry, isWhiteKey, KEYBOARD_RANGE, type KeyboardGeometry } from './keyboard'
import { roundRect } from './canvasUtils'
import { pitchName } from './noteNames'
import type { Note } from '../player/types'
import type { ScoreResult } from '../player/scoring'

const KEYBOARD_HEIGHT_RATIO = 0.16
const SECONDS_VISIBLE = 3.0
const MIN_NOTE_HEIGHT = 4

const COLORS = {
  background: '#fafbfe',
  fallAreaGradientTop: '#fafbfe',
  fallAreaGradientBottom: '#fafbfe',
  beatLine: 'rgba(169, 127, 240, 0.1)',
  barLine: 'rgba(169, 127, 240, 0.28)',
  whiteKey: '#ffffff',
  whiteKeyActive: '#ffe347',
  blackKey: '#2b2140',
  blackKeyActive: '#ffe347',
  keyBorder: 'rgba(169, 127, 240, 0.35)',
  noteL: '#3ec6f0',
  noteR: '#ff4fb8',
  noteActiveGlow: 'rgba(255, 227, 71, 0.95)',
  noteLabel: 'rgba(43, 33, 64, 0.85)',
  noteHit: '#4fe0a8',
  noteEarly: '#a97ff0',
  noteLate: '#ff9f4f',
  noteMissed: 'rgba(144, 136, 176, 0.3)',
  playedRing: '#ffe347',
  waitingRing: '#ff4fb8',
  keyboardBase: '#f1e8fb',
}

const SCORE_COLORS: Record<ScoreResult, string> = {
  hit: COLORS.noteHit,
  early: COLORS.noteEarly,
  late: COLORS.noteLate,
  missed: COLORS.noteMissed,
}

const MIN_HEIGHT_FOR_LABEL = 13
const MIN_WIDTH_FOR_LABEL = 9

export interface RenderOptions {
  playingHead: number // current song position, seconds
  secondsVisible?: number
  /** Pitches currently held on the physical MIDI keyboard. */
  playedPitches?: ReadonlySet<number>
  /** Resolved play-along results for "you play" notes, keyed by Note.id. */
  scoreByNoteId?: ReadonlyMap<number, ScoreResult>
  /** Pitches still needed to clear the current wait-mode checkpoint, if any. */
  waitingPitches?: ReadonlySet<number> | null
}

export class FallingNotesRenderer {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private geometry: KeyboardGeometry
  private dpr: number

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('2d canvas context unavailable')
    this.ctx = ctx
    this.dpr = window.devicePixelRatio || 1
    this.geometry = buildKeyboardGeometry(canvas.width / this.dpr)
  }

  resize(cssWidth: number, cssHeight: number) {
    this.dpr = window.devicePixelRatio || 1
    this.canvas.width = Math.round(cssWidth * this.dpr)
    this.canvas.height = Math.round(cssHeight * this.dpr)
    this.canvas.style.width = `${cssWidth}px`
    this.canvas.style.height = `${cssHeight}px`
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    this.geometry = buildKeyboardGeometry(cssWidth)
  }

  private get cssWidth() {
    return this.canvas.width / this.dpr
  }
  private get cssHeight() {
    return this.canvas.height / this.dpr
  }

  draw(
    notes: Note[],
    beats: number[],
    downbeats: number[],
    {
      playingHead,
      secondsVisible = SECONDS_VISIBLE,
      playedPitches,
      scoreByNoteId,
      waitingPitches,
    }: RenderOptions,
  ) {
    const { ctx } = this
    const w = this.cssWidth
    const h = this.cssHeight
    const keyboardHeight = h * KEYBOARD_HEIGHT_RATIO
    const fallHeight = h - keyboardHeight
    const pxPerSec = fallHeight / secondsVisible

    ctx.clearRect(0, 0, w, h)
    const bgGradient = ctx.createLinearGradient(0, 0, 0, h)
    bgGradient.addColorStop(0, COLORS.fallAreaGradientTop)
    bgGradient.addColorStop(1, COLORS.fallAreaGradientBottom)
    ctx.fillStyle = bgGradient
    ctx.fillRect(0, 0, w, h)

    const activePitches = new Set<number>()

    // Beat / bar grid lines, drawn in the fall area.
    const windowStart = playingHead
    const windowEnd = playingHead + secondsVisible
    ctx.lineWidth = 1
    for (const t of beats) {
      if (t < windowStart || t > windowEnd) continue
      const y = fallHeight - (t - playingHead) * pxPerSec
      ctx.strokeStyle = COLORS.beatLine
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(w, y)
      ctx.stroke()
    }
    for (const t of downbeats) {
      if (t < windowStart || t > windowEnd) continue
      const y = fallHeight - (t - playingHead) * pxPerSec
      ctx.strokeStyle = COLORS.barLine
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(w, y)
      ctx.stroke()
    }

    // Falling note bars. Notes outside the visible window are culled first.
    for (const note of notes) {
      if (note.end < windowStart || note.start > windowEnd) continue
      const x = this.geometry.x.get(note.pitch)
      if (x === undefined) continue
      const width = isWhiteKey(note.pitch) ? this.geometry.whiteKeyWidth : this.geometry.blackKeyWidth

      const yBottom = fallHeight - (note.start - playingHead) * pxPerSec
      const yTop = fallHeight - (note.end - playingHead) * pxPerSec
      const barHeight = Math.max(MIN_NOTE_HEIGHT, yBottom - yTop)

      const active = note.start <= playingHead && playingHead < note.end
      if (active) activePitches.add(note.pitch)

      const score = scoreByNoteId?.get(note.id)
      ctx.fillStyle = score ? SCORE_COLORS[score] : note.hand === 'R' ? COLORS.noteR : COLORS.noteL
      const pad = width * 0.08
      const rectX = x + pad
      const rectW = width - pad * 2
      const rectY = yTop
      const rectH = barHeight

      if (active) {
        ctx.save()
        ctx.shadowColor = COLORS.noteActiveGlow
        ctx.shadowBlur = 14
      }
      roundRect(ctx, rectX, rectY, rectW, Math.max(rectH, MIN_NOTE_HEIGHT), 3)
      ctx.fill()
      if (active) ctx.restore()

      if (rectW >= MIN_WIDTH_FOR_LABEL && rectH >= MIN_HEIGHT_FOR_LABEL) {
        ctx.fillStyle = COLORS.noteLabel
        ctx.font = `700 ${Math.max(7, Math.min(11, rectW * 0.6)).toFixed(1)}px 'Space Grotesk', system-ui, sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(pitchName(note.pitch), rectX + rectW / 2, rectY + rectH / 2)
      }
    }

    this.drawKeyboard(keyboardHeight, fallHeight, activePitches, playedPitches, waitingPitches)
  }

  private drawKeyboard(
    keyboardHeight: number,
    top: number,
    activePitches: Set<number>,
    playedPitches: ReadonlySet<number> | undefined,
    waitingPitches: ReadonlySet<number> | null | undefined,
  ) {
    const { ctx, geometry } = this
    const w = this.cssWidth

    ctx.fillStyle = COLORS.keyboardBase
    ctx.fillRect(0, top, w, keyboardHeight)

    const ringWidth = Math.max(2, geometry.whiteKeyWidth * 0.1)
    const pulse = 0.6 + 0.4 * Math.sin(performance.now() / 220)

    const drawRings = (p: number, x: number, width: number, height: number) => {
      if (playedPitches?.has(p)) {
        ctx.strokeStyle = COLORS.playedRing
        ctx.lineWidth = ringWidth
        ctx.strokeRect(x + ringWidth / 2, top + ringWidth / 2, width - ringWidth, height - ringWidth)
      }
      if (waitingPitches?.has(p)) {
        ctx.save()
        ctx.globalAlpha = pulse
        ctx.strokeStyle = COLORS.waitingRing
        ctx.lineWidth = ringWidth * 1.4
        ctx.strokeRect(x + ringWidth, top + ringWidth, width - ringWidth * 2, height - ringWidth * 2)
        ctx.restore()
      }
    }

    // White keys first (full height), then black keys on top (shorter).
    for (let p = KEYBOARD_RANGE.lowest; p <= KEYBOARD_RANGE.highest; p++) {
      if (!isWhiteKey(p)) continue
      const x = geometry.x.get(p)!
      ctx.fillStyle = activePitches.has(p) ? COLORS.whiteKeyActive : COLORS.whiteKey
      ctx.fillRect(x, top, geometry.whiteKeyWidth, keyboardHeight)
      ctx.strokeStyle = COLORS.keyBorder
      ctx.lineWidth = 1
      ctx.strokeRect(x, top, geometry.whiteKeyWidth, keyboardHeight)
      drawRings(p, x, geometry.whiteKeyWidth, keyboardHeight)
    }
    const blackHeight = keyboardHeight * 0.62
    for (let p = KEYBOARD_RANGE.lowest; p <= KEYBOARD_RANGE.highest; p++) {
      if (isWhiteKey(p)) continue
      const x = geometry.x.get(p)!
      ctx.fillStyle = activePitches.has(p) ? COLORS.blackKeyActive : COLORS.blackKey
      ctx.fillRect(x, top, geometry.blackKeyWidth, blackHeight)
      drawRings(p, x, geometry.blackKeyWidth, blackHeight)
    }
  }
}

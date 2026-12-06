import { buildKeyboardGeometry, isWhiteKey, KEYBOARD_RANGE, type KeyboardGeometry } from './keyboard'
import { pitchName } from './noteNames'
import type { Note } from '../player/types'
import type { ScoreResult } from '../player/scoring'

const KEYBOARD_HEIGHT_RATIO = 0.16
const SECONDS_VISIBLE = 3.0
const MIN_NOTE_HEIGHT = 4

const COLORS = {
  background: '#0a0908',
  fallAreaGradientTop: '#0a0908',
  fallAreaGradientBottom: '#141210',
  beatLine: 'rgba(255, 255, 255, 0.06)',
  barLine: 'rgba(212, 175, 55, 0.18)',
  whiteKey: '#f3efe6',
  whiteKeyActive: '#d4af37',
  blackKey: '#15130f',
  blackKeyActive: '#d4af37',
  keyBorder: 'rgba(0, 0, 0, 0.4)',
  noteL: '#f3efe6',
  noteR: '#d4af37',
  noteActiveGlow: 'rgba(212, 175, 55, 0.85)',
  noteLabel: 'rgba(10, 9, 8, 0.8)',
  noteHit: '#4f9d6e',
  noteEarly: '#4f8fd6',
  noteLate: '#c97a3b',
  noteMissed: 'rgba(243, 239, 230, 0.18)',
  playedRing: '#4fb8e0',
  waitingRing: '#d4af37',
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
    ctx.fillStyle = COLORS.background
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
        ctx.font = `600 ${Math.max(7, Math.min(11, rectW * 0.6)).toFixed(1)}px Inter, system-ui, sans-serif`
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

    ctx.fillStyle = '#000'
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

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

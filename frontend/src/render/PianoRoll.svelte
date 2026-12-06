<script lang="ts">
  import { roundRect } from './canvasUtils'
  import { isWhiteKey } from './keyboard'
  import { pitchName } from './noteNames'
  import type { Hand, Note } from '../player/types'

  const LOWEST = 21
  const HIGHEST = 108
  const KEY_COL_WIDTH = 52
  const MIN_NOTE_SEC = 0.08
  const TIME_SNAP_SEC = 0.05
  const DEFAULT_NEW_NOTE_SEC = 0.5
  const EDGE_GRAB_PX = 6

  let {
    notes,
    durationSec,
    position,
    beats = [],
    downbeats = [],
    playing,
    onNotesChange,
  }: {
    notes: Note[]
    durationSec: number
    position: number
    beats?: number[]
    downbeats?: number[]
    playing: boolean
    onNotesChange: (notes: Note[]) => void
  } = $props()

  let canvasEl: HTMLCanvasElement = $state()!
  let containerEl: HTMLDivElement = $state()!
  let ctx: CanvasRenderingContext2D
  let dpr = 1
  let cssWidth = $state(800)
  let cssHeight = $state(400)

  // --- view transform ---
  let pxPerSecond = $state(90)
  let scrollX = $state(0) // seconds at the left edge
  let rowHeight = $state(14)
  let topPitch = $state(84) // pitch shown at the very top row
  let bottomPitch = $state(48)

  function fitVerticalRange() {
    if (notes.length === 0) {
      topPitch = 84
      bottomPitch = 48
      return
    }
    let min = Infinity
    let max = -Infinity
    for (const n of notes) {
      if (n.pitch < min) min = n.pitch
      if (n.pitch > max) max = n.pitch
    }
    topPitch = Math.min(HIGHEST, max + 3)
    bottomPitch = Math.max(LOWEST, min - 3)
  }
  $effect(() => {
    notes
    fitVerticalRange()
  })
  $effect(() => {
    const rowCount = topPitch - bottomPitch + 1
    rowHeight = rowCount > 0 ? Math.max(8, cssHeight / rowCount) : 14
  })

  function rowForPitch(pitch: number): number {
    return topPitch - pitch
  }
  function pitchForY(y: number): number {
    const row = Math.floor(y / rowHeight)
    return Math.max(LOWEST, Math.min(HIGHEST, topPitch - row))
  }
  function xForTime(t: number): number {
    return KEY_COL_WIDTH + (t - scrollX) * pxPerSecond
  }
  function timeForX(x: number): number {
    return scrollX + (x - KEY_COL_WIDTH) / pxPerSecond
  }
  function snapTime(t: number): number {
    return Math.max(0, Math.round(t / TIME_SNAP_SEC) * TIME_SNAP_SEC)
  }

  // --- colors (kawaii palette, matches app.css) ---
  const COLORS = {
    bg: '#fafbfe',
    keyWhite: '#ffffff',
    keyBlack: '#2b2140',
    rowBlackTint: 'rgba(169, 127, 240, 0.06)',
    gridLine: 'rgba(43, 33, 64, 0.08)',
    beatLine: 'rgba(169, 127, 240, 0.12)',
    barLine: 'rgba(169, 127, 240, 0.3)',
    octaveLine: 'rgba(43, 33, 64, 0.18)',
    noteL: '#3ec6f0',
    noteR: '#ff4fb8',
    noteBorder: 'rgba(43, 33, 64, 0.25)',
    noteSelected: '#ffe347',
    playhead: '#ff4fb8',
    keyBorder: 'rgba(169, 127, 240, 0.35)',
    label: 'rgba(43, 33, 64, 0.9)',
  }

  // --- editable note state ---
  let localNotes = $state<Note[]>([])
  $effect(() => {
    localNotes = notes
  })
  let nextId = 1
  $effect(() => {
    nextId = Math.max(1, ...localNotes.map((n) => n.id + 1))
  })

  let selectedId = $state<number | null>(null)

  type DragMode = { kind: 'move'; id: number; grabDt: number; grabPitchOffset: number } | { kind: 'resize'; id: number } | { kind: 'create'; id: number }
  let drag: DragMode | null = null
  let deleteKeyHeld = false

  function noteAt(x: number, y: number): { note: Note; edge: boolean } | null {
    const t = timeForX(x)
    const pitch = pitchForY(y)
    // Search topmost-drawn (last in array) first so overlapping notes pick the most recently edited.
    for (let i = localNotes.length - 1; i >= 0; i--) {
      const n = localNotes[i]
      if (n.pitch !== pitch) continue
      if (t < n.start || t > n.end) continue
      const edge = xForTime(n.end) - x < EDGE_GRAB_PX
      return { note: n, edge }
    }
    return null
  }

  function commit(updated: Note[]) {
    localNotes = updated
    onNotesChange(updated)
  }

  function defaultHandFor(pitch: number): Hand {
    return pitch >= 60 ? 'R' : 'L'
  }

  function onPointerDown(e: PointerEvent) {
    const rect = canvasEl.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top
    if (x < KEY_COL_WIDTH) return // clicking the key sidebar does nothing (yet)

    const hit = noteAt(x, y)

    // Hold Delete/Backspace and click notes to remove several in a row,
    // without reselecting each one individually.
    if (deleteKeyHeld && hit) {
      commit(localNotes.filter((n) => n.id !== hit.note.id))
      if (selectedId === hit.note.id) selectedId = null
      return
    }

    if (hit) {
      selectedId = hit.note.id
      if (hit.edge) {
        drag = { kind: 'resize', id: hit.note.id }
      } else {
        const t = timeForX(x)
        drag = { kind: 'move', id: hit.note.id, grabDt: t - hit.note.start, grabPitchOffset: 0 }
      }
    } else {
      const t = snapTime(timeForX(x))
      const pitch = pitchForY(y)
      const hand = defaultHandFor(pitch)
      const id = nextId++
      const newNote: Note = { id, pitch, start: t, end: t + DEFAULT_NEW_NOTE_SEC, velocity: 80, hand }
      commit([...localNotes, newNote])
      selectedId = id
      drag = { kind: 'create', id }
    }
    canvasEl.setPointerCapture(e.pointerId)
  }

  function onPointerMove(e: PointerEvent) {
    const rect = canvasEl.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top

    if (!drag) {
      canvasEl.style.cursor = (() => {
        if (x < KEY_COL_WIDTH) return 'default'
        const hit = noteAt(x, y)
        if (!hit) return 'crosshair'
        return hit.edge ? 'ew-resize' : 'grab'
      })()
      return
    }

    const idx = localNotes.findIndex((n) => n.id === drag!.id)
    if (idx === -1) return
    const note = localNotes[idx]

    if (drag.kind === 'move') {
      const t = timeForX(x) - drag.grabDt
      const newStart = snapTime(Math.max(0, t))
      const dur = note.end - note.start
      const newPitch = pitchForY(y)
      const updated = [...localNotes]
      updated[idx] = { ...note, start: newStart, end: newStart + dur, pitch: newPitch }
      localNotes = updated
    } else if (drag.kind === 'resize' || drag.kind === 'create') {
      const t = snapTime(timeForX(x))
      const newEnd = Math.max(note.start + MIN_NOTE_SEC, t)
      const updated = [...localNotes]
      updated[idx] = { ...note, end: newEnd }
      localNotes = updated
    }
  }

  function onPointerUp() {
    if (drag) {
      drag = null
      commit(localNotes)
    }
  }

  function deleteSelected() {
    if (selectedId == null) return
    commit(localNotes.filter((n) => n.id !== selectedId))
    selectedId = null
  }

  function isDeleteKey(key: string): boolean {
    return key === 'Delete' || key === 'Backspace'
  }

  function onKeyDown(e: KeyboardEvent) {
    if (!isDeleteKey(e.key)) return
    const target = e.target as HTMLElement
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return
    deleteKeyHeld = true
    if (selectedId != null) {
      e.preventDefault()
      deleteSelected()
    }
  }

  function onKeyUp(e: KeyboardEvent) {
    if (isDeleteKey(e.key)) deleteKeyHeld = false
  }

  function onContextMenu(e: MouseEvent) {
    e.preventDefault()
    const rect = canvasEl.getBoundingClientRect()
    const hit = noteAt(e.clientX - rect.left, e.clientY - rect.top)
    if (!hit) return
    commit(localNotes.filter((n) => n.id !== hit.note.id))
    if (selectedId === hit.note.id) selectedId = null
  }

  export function zoomIn() {
    pxPerSecond = Math.min(400, pxPerSecond * 1.3)
  }
  export function zoomOut() {
    pxPerSecond = Math.max(15, pxPerSecond / 1.3)
  }

  function onScrollInput(e: Event) {
    scrollX = Number((e.target as HTMLInputElement).value)
  }

  function resize() {
    dpr = window.devicePixelRatio || 1
    cssWidth = containerEl.clientWidth
    cssHeight = containerEl.clientHeight
    canvasEl.width = Math.round(cssWidth * dpr)
    canvasEl.height = Math.round(cssHeight * dpr)
    canvasEl.style.width = `${cssWidth}px`
    canvasEl.style.height = `${cssHeight}px`
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  function visibleSeconds(): number {
    return (cssWidth - KEY_COL_WIDTH) / pxPerSecond
  }

  function draw() {
    if (!ctx) return
    const w = cssWidth
    const h = cssHeight

    // Auto-scroll to follow the playhead during playback.
    if (playing) {
      const visEnd = scrollX + visibleSeconds()
      if (position > visEnd - visibleSeconds() * 0.15) {
        scrollX = Math.max(0, position - visibleSeconds() * 0.15)
      } else if (position < scrollX) {
        scrollX = Math.max(0, position - visibleSeconds() * 0.15)
      }
    }

    ctx.clearRect(0, 0, w, h)
    ctx.fillStyle = COLORS.bg
    ctx.fillRect(0, 0, w, h)

    const rowCount = Math.ceil(h / rowHeight) + 1
    const windowStart = scrollX
    const windowEnd = scrollX + visibleSeconds()

    // Row shading for black-key pitch rows, across the whole grid width.
    for (let row = 0; row < rowCount; row++) {
      const pitch = topPitch - row
      if (pitch < LOWEST || pitch > HIGHEST) continue
      if (isWhiteKey(pitch)) continue
      const y = row * rowHeight
      ctx.fillStyle = COLORS.rowBlackTint
      ctx.fillRect(KEY_COL_WIDTH, y, w - KEY_COL_WIDTH, rowHeight)
    }

    // Octave separator lines (between B and C).
    for (let row = 0; row <= rowCount; row++) {
      const pitch = topPitch - row + 1
      if (((pitch % 12) + 12) % 12 !== 0) continue
      const y = row * rowHeight
      ctx.strokeStyle = COLORS.octaveLine
      ctx.beginPath()
      ctx.moveTo(KEY_COL_WIDTH, y)
      ctx.lineTo(w, y)
      ctx.stroke()
    }

    // Beat / bar grid lines.
    ctx.lineWidth = 1
    for (const t of beats) {
      if (t < windowStart || t > windowEnd) continue
      const x = xForTime(t)
      ctx.strokeStyle = COLORS.beatLine
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, h)
      ctx.stroke()
    }
    for (const t of downbeats) {
      if (t < windowStart || t > windowEnd) continue
      const x = xForTime(t)
      ctx.strokeStyle = COLORS.barLine
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, h)
      ctx.stroke()
    }

    // Notes.
    for (const note of localNotes) {
      if (note.end < windowStart || note.start > windowEnd) continue
      const row = rowForPitch(note.pitch)
      const y = row * rowHeight
      if (y < -rowHeight || y > h) continue
      const x0 = Math.max(KEY_COL_WIDTH, xForTime(note.start))
      const x1 = xForTime(note.end)
      const width = Math.max(4, x1 - x0)

      ctx.fillStyle = note.id === selectedId ? COLORS.noteSelected : note.hand === 'R' ? COLORS.noteR : COLORS.noteL
      roundRect(ctx, x0, y + 1, width, rowHeight - 2, 3)
      ctx.fill()
      ctx.strokeStyle = COLORS.noteBorder
      ctx.lineWidth = 1
      ctx.stroke()

      if (width > 24 && rowHeight > 9) {
        ctx.fillStyle = COLORS.label
        ctx.font = `600 ${Math.min(10, rowHeight * 0.65).toFixed(1)}px 'Space Grotesk', system-ui, sans-serif`
        ctx.textAlign = 'left'
        ctx.textBaseline = 'middle'
        ctx.fillText(pitchName(note.pitch), x0 + 4, y + rowHeight / 2)
      }
    }

    // Playhead.
    if (position >= windowStart && position <= windowEnd) {
      const x = xForTime(position)
      ctx.strokeStyle = COLORS.playhead
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, h)
      ctx.stroke()
    }

    // Piano key sidebar (drawn last, over the grid's left edge).
    ctx.fillStyle = COLORS.keyWhite
    ctx.fillRect(0, 0, KEY_COL_WIDTH, h)
    for (let row = 0; row < rowCount; row++) {
      const pitch = topPitch - row
      if (pitch < LOWEST || pitch > HIGHEST) continue
      const y = row * rowHeight
      ctx.fillStyle = isWhiteKey(pitch) ? COLORS.keyWhite : COLORS.keyBlack
      ctx.fillRect(0, y, KEY_COL_WIDTH, rowHeight)
      ctx.strokeStyle = COLORS.keyBorder
      ctx.strokeRect(0, y, KEY_COL_WIDTH, rowHeight)
      if (pitch % 12 === 0 && rowHeight > 8) {
        ctx.fillStyle = COLORS.label
        ctx.font = `600 ${Math.min(10, rowHeight * 0.6).toFixed(1)}px 'Space Grotesk', system-ui, sans-serif`
        ctx.textAlign = 'right'
        ctx.textBaseline = 'middle'
        ctx.fillText(pitchName(pitch), KEY_COL_WIDTH - 5, y + rowHeight / 2)
      }
    }
  }

  let raf: number
  function frame() {
    draw()
    raf = requestAnimationFrame(frame)
  }

  $effect(() => {
    const context = canvasEl.getContext('2d')
    if (!context) return
    ctx = context
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(containerEl)
    raf = requestAnimationFrame(frame)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  })
</script>

<div class="roll-root">
  <div class="roll-wrap" bind:this={containerEl}>
    <canvas
      bind:this={canvasEl}
      onpointerdown={onPointerDown}
      onpointermove={onPointerMove}
      onpointerup={onPointerUp}
      onpointercancel={onPointerUp}
      oncontextmenu={onContextMenu}
    ></canvas>
  </div>

  <div class="roll-controls">
    <button onclick={zoomOut} title="Zoom out">−</button>
    <button onclick={zoomIn} title="Zoom in">+</button>
    <input
      class="hscroll"
      type="range"
      min="0"
      max={Math.max(0, durationSec - visibleSeconds())}
      step="0.1"
      value={scrollX}
      oninput={onScrollInput}
    />
    <button class="delete-btn" onclick={deleteSelected} disabled={selectedId == null}>Delete note</button>
    <span class="hint"
      >Click empty space to add · drag to move · drag right edge to resize · right-click a note to delete it, or hold
      Delete and click through several</span
    >
  </div>
</div>

<style>
  .roll-root {
    display: flex;
    flex-direction: column;
    height: 100%;
  }
  .roll-wrap {
    flex: 1;
    min-height: 0;
    position: relative;
  }
  canvas {
    display: block;
    touch-action: none;
  }
  .roll-controls {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 1.5rem;
    font-size: 0.78rem;
    color: var(--ink-dim);
    flex-wrap: wrap;
  }
  .roll-controls button {
    background: var(--bg-raised);
    border: 1px solid var(--border);
    color: var(--ink);
    border-radius: 10px;
    padding: 0.3rem 0.7rem;
    cursor: pointer;
    font-size: 0.85rem;
  }
  .roll-controls button:hover {
    border-color: var(--pink);
  }
  .delete-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .hscroll {
    flex: 1 1 8rem;
    min-width: 6rem;
    accent-color: var(--pink);
  }
  .hint {
    font-size: 0.72rem;
    opacity: 0.75;
  }
</style>

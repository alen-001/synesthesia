<script lang="ts">
  import { onMount } from 'svelte'
  import { PianoSampler } from './audio/piano'
  import { parseMidiFile } from './library/midiFile'
  import { Scheduler } from './player/scheduler'
  import { Transport } from './player/transport'
  import { audibleNotes, transposeNotes, type HandMutes } from './player/transforms'
  import type { Note, NoteDoc } from './player/types'
  import { FallingNotesRenderer } from './render/FallingNotes'

  let canvasEl: HTMLCanvasElement = $state()!
  let containerEl: HTMLDivElement = $state()!
  let renderer: FallingNotesRenderer | null = null

  let songName = $state<string | null>(null)
  let sourceNotes: Note[] = []
  let durationSec = $state(0)

  let ctx: AudioContext | null = null
  let piano: PianoSampler | null = null
  let transport: Transport | null = null
  let scheduler: Scheduler | null = null
  let loading = $state(false)
  let loadError = $state<string | null>(null)

  let playing = $state(false)
  let position = $state(0)
  let seeking = false
  let tempoPercent = $state(100) // 25-200
  let transposeSemitones = $state(0) // -12..+12
  let mutes = $state<HandMutes>({ L: false, R: false })
  let loopA = $state<number | null>(null)
  let loopB = $state<number | null>(null)

  function displayNotes(): Note[] {
    return transposeSemitones === 0 ? sourceNotes : transposeNotes(sourceNotes, transposeSemitones)
  }

  function pushNotesToScheduler() {
    if (!scheduler) return
    scheduler.setNotes(audibleNotes(displayNotes(), mutes))
    scheduler.resetCursor()
  }

  async function ensureAudio() {
    if (ctx) return
    ctx = new AudioContext()
    piano = new PianoSampler(ctx)
    loading = true
    await piano.ready
    loading = false
    transport = new Transport(ctx, durationSec)
    scheduler = new Scheduler(transport, piano)
    pushNotesToScheduler()
  }

  async function loadFile(file: File) {
    loadError = null
    try {
      const doc: NoteDoc = await parseMidiFile(file)
      sourceNotes = doc.notes
      durationSec = doc.durationSec
      songName = file.name
      position = 0
      loopA = null
      loopB = null
      transport?.setDuration(durationSec)
      transport?.seek(0)
      if (scheduler) {
        pushNotesToScheduler()
      }
    } catch (e) {
      loadError = e instanceof Error ? e.message : String(e)
    }
  }

  function onFileInput(e: Event) {
    const input = e.target as HTMLInputElement
    const file = input.files?.[0]
    if (file) loadFile(file)
  }

  let dragOver = $state(false)
  function onDrop(e: DragEvent) {
    e.preventDefault()
    dragOver = false
    const file = e.dataTransfer?.files?.[0]
    if (file) loadFile(file)
  }

  async function togglePlay() {
    await ensureAudio()
    if (!transport || !scheduler || !ctx) return
    if (ctx.state === 'suspended') await ctx.resume()
    if (playing) {
      transport.pause()
      scheduler.stop()
      playing = false
    } else {
      pushNotesToScheduler()
      transport.play()
      scheduler.start()
      playing = true
    }
  }

  function onSeekInput(e: Event) {
    const value = Number((e.target as HTMLInputElement).value)
    seeking = true
    position = value
    transport?.seek(value)
    scheduler?.resetCursor()
  }
  function onSeekCommit() {
    seeking = false
  }

  function onTempoInput(e: Event) {
    tempoPercent = Number((e.target as HTMLInputElement).value)
    if (transport) transport.rate = tempoPercent / 100
  }

  function stepTranspose(delta: number) {
    transposeSemitones = Math.max(-12, Math.min(12, transposeSemitones + delta))
    pushNotesToScheduler()
  }

  function toggleMute(hand: 'L' | 'R') {
    mutes = { ...mutes, [hand]: !mutes[hand] }
    pushNotesToScheduler()
  }

  function setLoopA() {
    loopA = position
    if (loopB != null && loopB <= loopA) loopB = null
    transport?.setLoop(loopA, loopB)
  }
  function setLoopB() {
    loopB = position
    if (loopA != null && loopB <= loopA) loopA = null
    transport?.setLoop(loopA, loopB)
  }
  function clearLoop() {
    loopA = null
    loopB = null
    transport?.setLoop(null, null)
  }

  function fmtTime(t: number): string {
    const m = Math.floor(t / 60)
    const s = Math.floor(t % 60)
    return `${m}:${s.toString().padStart(2, '0')}`
  }

  onMount(() => {
    return () => scheduler?.stop()
  })

  // Canvas only exists once a song is loaded (see {:else} below), so set up
  // the renderer and its render loop once `canvasEl`/`containerEl` appear.
  $effect(() => {
    if (!canvasEl || !containerEl) return
    renderer = new FallingNotesRenderer(canvasEl)
    const resize = () => {
      if (!containerEl || !renderer) return
      renderer.resize(containerEl.clientWidth, containerEl.clientHeight)
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(containerEl)

    let raf: number
    const frame = () => {
      if (transport && !seeking) position = transport.position
      renderer?.draw(displayNotes(), [], [], { playingHead: position })
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  })
</script>

<main>
  <header>
    <h1>Piano</h1>
    {#if songName}
      <span class="song-name">{songName}</span>
    {/if}
  </header>

  {#if !songName}
    <div
      class="dropzone"
      role="region"
      aria-label="Drop a MIDI file to import"
      class:dragover={dragOver}
      ondragover={(e) => {
        e.preventDefault()
        dragOver = true
      }}
      ondragleave={() => (dragOver = false)}
      ondrop={onDrop}
    >
      <p>Drop a .mid file here</p>
      <p class="or">or</p>
      <label class="file-button">
        Choose file
        <input type="file" accept=".mid,.midi" onchange={onFileInput} hidden />
      </label>
      {#if loadError}<p class="error">{loadError}</p>{/if}
    </div>
  {:else}
    <div class="canvas-wrap" bind:this={containerEl}>
      <canvas bind:this={canvasEl}></canvas>
    </div>

    <div class="transport">
      <button class="play-btn" onclick={togglePlay} disabled={loading}>
        {#if loading}…{:else if playing}⏸{:else}▶{/if}
      </button>

      <span class="time">{fmtTime(position)} / {fmtTime(durationSec)}</span>

      <input
        class="seek"
        type="range"
        min="0"
        max={durationSec}
        step="0.01"
        value={position}
        oninput={onSeekInput}
        onchange={onSeekCommit}
      />

      <label class="control">
        Tempo
        <input type="range" min="25" max="200" step="5" value={tempoPercent} oninput={onTempoInput} />
        <span class="value">{tempoPercent}%</span>
      </label>

      <label class="control">
        Transpose
        <button onclick={() => stepTranspose(-1)}>-</button>
        <span class="value">{transposeSemitones > 0 ? '+' : ''}{transposeSemitones}</span>
        <button onclick={() => stepTranspose(1)}>+</button>
      </label>

      <div class="control">
        <span>Hands</span>
        <button class:muted={mutes.L} onclick={() => toggleMute('L')}>L</button>
        <button class:muted={mutes.R} onclick={() => toggleMute('R')}>R</button>
      </div>

      <div class="control">
        <span>Loop</span>
        <button onclick={setLoopA}>A{loopA != null ? ` ${fmtTime(loopA)}` : ''}</button>
        <button onclick={setLoopB}>B{loopB != null ? ` ${fmtTime(loopB)}` : ''}</button>
        {#if loopA != null || loopB != null}
          <button onclick={clearLoop}>✕</button>
        {/if}
      </div>

      <label class="file-button small">
        New file
        <input type="file" accept=".mid,.midi" onchange={onFileInput} hidden />
      </label>
    </div>
  {/if}
</main>

<style>
  main {
    display: flex;
    flex-direction: column;
    height: 100vh;
  }

  header {
    display: flex;
    align-items: baseline;
    gap: 1rem;
    padding: 1.25rem 1.5rem 0.75rem;
  }
  h1 {
    font-family: var(--font-display);
    font-weight: 600;
    font-size: 1.6rem;
    margin: 0;
    color: var(--ink);
    letter-spacing: 0.02em;
  }
  .song-name {
    color: var(--ink-dim);
    font-size: 0.9rem;
  }

  .dropzone {
    flex: 1;
    margin: 1.5rem;
    border: 1px dashed var(--border);
    border-radius: 12px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    color: var(--ink-dim);
    transition: border-color 0.15s, background 0.15s;
  }
  .dropzone.dragover {
    border-color: var(--gold);
    background: rgba(212, 175, 55, 0.05);
  }
  .dropzone p {
    margin: 0;
  }
  .or {
    font-size: 0.8rem;
    opacity: 0.6;
  }
  .error {
    color: #e5484d;
  }

  .file-button {
    margin-top: 0.5rem;
    padding: 0.55rem 1.2rem;
    border: 1px solid var(--gold-dim);
    border-radius: 999px;
    color: var(--gold);
    cursor: pointer;
    font-size: 0.85rem;
    font-weight: 500;
    transition: background 0.15s, color 0.15s;
  }
  .file-button:hover {
    background: var(--gold);
    color: #0a0908;
  }
  .file-button.small {
    margin: 0;
    padding: 0.4rem 0.9rem;
    font-size: 0.78rem;
  }

  .canvas-wrap {
    flex: 1;
    min-height: 0;
    margin: 0 1.5rem;
    border-radius: 12px;
    overflow: hidden;
    border: 1px solid var(--border);
  }
  canvas {
    display: block;
  }

  .transport {
    display: flex;
    align-items: center;
    gap: 1.1rem;
    flex-wrap: wrap;
    padding: 1rem 1.5rem 1.5rem;
    font-size: 0.85rem;
    color: var(--ink-dim);
  }

  .play-btn {
    width: 2.6rem;
    height: 2.6rem;
    border-radius: 50%;
    border: 1px solid var(--gold-dim);
    background: var(--bg-raised);
    color: var(--gold);
    font-size: 1rem;
    cursor: pointer;
    flex-shrink: 0;
  }
  .play-btn:hover {
    background: var(--gold);
    color: #0a0908;
  }
  .play-btn:disabled {
    opacity: 0.5;
    cursor: wait;
  }

  .time {
    font-variant-numeric: tabular-nums;
    color: var(--ink);
    min-width: 5.5rem;
  }

  .seek {
    flex: 1 1 10rem;
    min-width: 8rem;
  }

  .control {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  .control button {
    background: var(--bg-raised);
    border: 1px solid var(--border);
    color: var(--ink);
    border-radius: 6px;
    padding: 0.3rem 0.6rem;
    cursor: pointer;
    font-size: 0.8rem;
  }
  .control button:hover {
    border-color: var(--gold);
  }
  .control button.muted {
    background: var(--gold-dim);
    color: #0a0908;
    border-color: var(--gold-dim);
  }
  .control .value {
    min-width: 2.5rem;
    text-align: center;
    color: var(--ink);
  }

  input[type='range'] {
    accent-color: var(--gold);
  }
</style>

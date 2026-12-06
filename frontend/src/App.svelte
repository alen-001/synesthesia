<script lang="ts">
  import { onMount } from 'svelte'
  import { PianoSampler } from './audio/piano'
  import { LiveInputPlayer } from './input/liveInputPlayer'
  import { MidiInput, type MidiDeviceInfo, type MidiNoteEvent } from './input/midi'
  import { saveSongNotes } from './library/api'
  import Library from './library/Library.svelte'
  import type { LoadedSong } from './library/loadedSong'
  import { parseMidiFile } from './library/midiFile'
  import Spinner from './library/Spinner.svelte'
  import PianoRoll from './render/PianoRoll.svelte'
  import { Scheduler } from './player/scheduler'
  import { resolvableNotes, scoreNotes, type ScoreResult } from './player/scoring'
  import { Transport } from './player/transport'
  import {
    notesForComputer,
    notesForPlayer,
    transposeNotes,
    type HandMode,
    type HandModes,
  } from './player/transforms'
  import type { Note, NoteDoc } from './player/types'
  import { pitchName } from './render/noteNames'
  import { checkpointSatisfied, computeCheckpoints, findNextCheckpointIndex, type Checkpoint } from './player/waitGate'
  import { FallingNotesRenderer } from './render/FallingNotes'

  let canvasEl: HTMLCanvasElement = $state()!
  let containerEl: HTMLDivElement = $state()!
  let renderer: FallingNotesRenderer | null = null

  let songName = $state<string | null>(null)
  let songId = $state<string | null>(null)
  let sourceNotes = $state<Note[]>([])
  let durationSec = $state(0)
  let beats = $state<number[]>([])
  let downbeats = $state<number[]>([])
  let songKey = $state<string | null>(null)
  let tempoBpm = $state<number | null>(null)

  let view = $state<'falling' | 'roll'>('falling')
  let notesDirty = $state(false)
  let saving = $state(false)
  let saveError = $state<string | null>(null)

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
  let handModes = $state<HandModes>({ L: 'play', R: 'play' })
  let loopA = $state<number | null>(null)
  let loopB = $state<number | null>(null)

  // --- MIDI input ---
  let midiInput: MidiInput | null = null
  let liveInput: LiveInputPlayer | null = null
  let midiStatus = $state<'idle' | 'connecting' | 'connected' | 'unsupported' | 'error'>('idle')
  let midiError = $state<string | null>(null)
  let midiDevices = $state<MidiDeviceInfo[]>([])
  let selectedDeviceId = $state<string | null>(null)
  let latencyMs = $state<number | null>(null)
  let calibrationMs = $state(0) // subtracted from played-note times before scoring

  // --- wait mode / scoring ---
  let waitModeOn = $state(false)
  let checkpoints: Checkpoint[] = []
  let nextCheckpointIndex = -1
  let waitingPitches = $state<Set<number> | null>(null)
  let playedEvents: { pitch: number; time: number }[] = []
  let scoreByNoteId = new Map<number, ScoreResult>()

  function displayNotes(): Note[] {
    return transposeSemitones === 0 ? sourceNotes : transposeNotes(sourceNotes, transposeSemitones)
  }

  function pushNotesToScheduler() {
    if (!scheduler) return
    scheduler.setNotes(notesForComputer(displayNotes(), handModes))
    scheduler.resetCursor()
  }

  /** Clears practice progress and recomputes wait-mode checkpoints. Call whenever the expected notes or position change out from under the player (new file, hand-mode change, transpose, seek). */
  function resetPracticeState() {
    playedEvents = []
    scoreByNoteId = new Map()
    waitingPitches = null
    checkpoints = computeCheckpoints(notesForPlayer(displayNotes(), handModes))
    nextCheckpointIndex = checkpoints.length ? findNextCheckpointIndex(checkpoints, transport?.position ?? 0) : -1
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

  function loadSong(song: LoadedSong) {
    sourceNotes = song.notes
    durationSec = song.durationSec
    songName = song.title
    songId = song.songId ?? null
    beats = song.beats ?? []
    downbeats = song.downbeats ?? []
    songKey = song.key ?? null
    tempoBpm = song.tempoBpm ?? null
    position = 0
    loopA = null
    loopB = null
    notesDirty = false
    saveError = null
    transport?.setDuration(durationSec)
    transport?.seek(0)
    if (scheduler) pushNotesToScheduler()
    resetPracticeState()
  }

  function onRollEdit(updated: Note[]) {
    sourceNotes = updated
    notesDirty = true
    durationSec = updated.reduce((max, n) => Math.max(max, n.end), durationSec)
    transport?.setDuration(durationSec)
    pushNotesToScheduler()
    resetPracticeState()
  }

  async function saveEdits() {
    if (!songId) return
    saving = true
    saveError = null
    try {
      await saveSongNotes(songId, sourceNotes)
      notesDirty = false
    } catch (e) {
      saveError = e instanceof Error ? e.message : String(e)
    } finally {
      saving = false
    }
  }

  async function loadFile(file: File) {
    loadError = null
    try {
      const doc: NoteDoc = await parseMidiFile(file)
      loadSong({ notes: doc.notes, durationSec: doc.durationSec, title: file.name })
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
    resetPracticeState()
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
    resetPracticeState()
  }

  const HAND_MODE_ORDER: HandMode[] = ['play', 'mute', 'you']
  const HAND_MODE_LABEL: Record<HandMode, string> = { play: 'Play', mute: 'Mute', you: 'You play' }
  function anyHandIsYou(modes: HandModes): boolean {
    return modes.L === 'you' || modes.R === 'you'
  }
  function cycleHandMode(hand: 'L' | 'R') {
    const next = HAND_MODE_ORDER[(HAND_MODE_ORDER.indexOf(handModes[hand]) + 1) % HAND_MODE_ORDER.length]
    handModes = { ...handModes, [hand]: next }
    if (waitModeOn && !anyHandIsYou(handModes)) waitModeOn = false
    pushNotesToScheduler()
    resetPracticeState()
  }

  function onWaitModeToggle(e: Event) {
    waitModeOn = (e.target as HTMLInputElement).checked
    resetPracticeState()
  }

  function onCalibrationInput(e: Event) {
    calibrationMs = Number((e.target as HTMLInputElement).value)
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

  // --- MIDI connect + live play/score/wait-gate wiring ---

  async function connectMidi() {
    await ensureAudio()
    if (!piano || !ctx) return
    if (!navigator.requestMIDIAccess) {
      midiStatus = 'unsupported'
      return
    }
    midiStatus = 'connecting'
    try {
      liveInput = new LiveInputPlayer(piano)
      midiInput = new MidiInput(ctx)
      midiInput.onDevicesChanged((devices) => {
        midiDevices = devices
        if ((!selectedDeviceId || !devices.find((d) => d.id === selectedDeviceId)) && devices[0]) {
          selectedDeviceId = devices[0].id
        }
      })
      midiInput.onNote((e) => handleMidiNote(e))
      midiInput.onSustain((on) => liveInput?.handleSustain(on))
      await midiInput.init()
      midiStatus = 'connected'
    } catch (e) {
      midiStatus = 'error'
      midiError = e instanceof Error ? e.message : String(e)
    }
  }

  function selectMidiDevice(id: string) {
    selectedDeviceId = id
    midiInput?.selectDevice(id)
  }

  function handleMidiNote(e: MidiNoteEvent) {
    liveInput?.handleNote(e)
    if (e.type === 'on' && transport && (handModes.L === 'you' || handModes.R === 'you')) {
      playedEvents.push({ pitch: e.pitch, time: transport.position - calibrationMs / 1000 })
    }
    if (e.type === 'on') checkWaitGate()
  }

  function checkWaitGate() {
    if (!waitModeOn || !transport || !liveInput) return
    if (nextCheckpointIndex < 0 || nextCheckpointIndex >= checkpoints.length) return
    const checkpoint = checkpoints[nextCheckpointIndex]
    if (waitingPitches && checkpointSatisfied(checkpoint, liveInput.heldPitches)) {
      nextCheckpointIndex++
      waitingPitches = null
      transport.play()
      playing = true
    }
  }

  onMount(() => {
    renderer = new FallingNotesRenderer(canvasEl)
    const resize = () => renderer?.resize(containerEl.clientWidth, containerEl.clientHeight)
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(containerEl)

    let raf: number
    const frame = () => {
      if (transport && !seeking) position = transport.position

      if (waitModeOn && transport?.playing && nextCheckpointIndex >= 0 && nextCheckpointIndex < checkpoints.length) {
        const checkpoint = checkpoints[nextCheckpointIndex]
        if (position >= checkpoint.time - 1e-6) {
          if (liveInput && checkpointSatisfied(checkpoint, liveInput.heldPitches)) {
            nextCheckpointIndex++
            waitingPitches = null
          } else {
            transport.pause()
            playing = false
            waitingPitches = new Set(checkpoint.pitches.filter((p) => !liveInput?.heldPitches.has(p)))
          }
        }
      }

      if (transport) {
        const playerNotes = notesForPlayer(displayNotes(), handModes)
        const resolvable = resolvableNotes(playerNotes, position)
        if (resolvable.length > 0) {
          scoreByNoteId = new Map(scoreNotes(resolvable, playedEvents).map((s) => [s.note.id, s.result]))
        }
      }

      if (liveInput) latencyMs = liveInput.latencyMs

      renderer?.draw(displayNotes(), beats, downbeats, {
        playingHead: position,
        playedPitches: liveInput?.heldPitches,
        scoreByNoteId,
        waitingPitches,
      })
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      scheduler?.stop()
      liveInput?.stopAll()
    }
  })
</script>

<main>
  <header>
    <h1>Synesthesia</h1>
    {#if songName}
      <span class="song-name">{songName}</span>
      {#if songKey || tempoBpm}
        <span class="dim song-meta">
          {#if songKey}{songKey}{/if}{#if songKey && tempoBpm} · {/if}{#if tempoBpm}{Math.round(tempoBpm)} BPM{/if}
        </span>
      {/if}
    {/if}

    <div class="midi-connect">
      {#if midiStatus === 'idle'}
        <button class="file-button small" onclick={connectMidi}>Connect MIDI keyboard</button>
      {:else if midiStatus === 'connecting'}
        <Spinner size={14} />
        <span class="dim">Connecting…</span>
      {:else if midiStatus === 'unsupported'}
        <span class="error">Web MIDI isn't supported in this browser</span>
      {:else if midiStatus === 'error'}
        <span class="error">MIDI error: {midiError}</span>
      {:else}
        {#if midiDevices.length === 0}
          <span class="dim">No MIDI device found</span>
        {:else}
          <select onchange={(e) => selectMidiDevice((e.target as HTMLSelectElement).value)}>
            {#each midiDevices as d (d.id)}
              <option value={d.id} selected={d.id === selectedDeviceId}>{d.name}</option>
            {/each}
          </select>
        {/if}
        {#if latencyMs != null}<span class="dim latency">{latencyMs.toFixed(0)}ms</span>{/if}
      {/if}
    </div>
  </header>

  <div class="canvas-wrap" bind:this={containerEl}>
    <canvas bind:this={canvasEl} style:display={view === 'falling' ? 'block' : 'none'}></canvas>

    {#if view === 'roll' && songName}
      <PianoRoll notes={sourceNotes} {durationSec} {position} {beats} {downbeats} {playing} onNotesChange={onRollEdit} />
    {/if}

    {#if !songName}
      <div
        class="dropzone-overlay"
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
    {/if}

    {#if waitingPitches && waitingPitches.size > 0}
      <div class="waiting-banner">Waiting for {[...waitingPitches].map(pitchName).join(', ')}</div>
    {/if}
  </div>

  {#if !songName}
    <Library onSongLoaded={loadSong} />
  {/if}

  {#if songName}
  <div class="transport">
    <button class="play-btn" onclick={togglePlay} disabled={loading}>
      {#if loading}<Spinner size={16} />{:else if playing}⏸{:else}▶{/if}
    </button>

    <span class="time">{fmtTime(position)} / {fmtTime(durationSec)}</span>

    <input
      class="seek"
      type="range"
      min="0"
      max={durationSec}
      step="0.01"
      value={position}
      disabled={!songName}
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
      <button onclick={() => cycleHandMode('L')}>L: {HAND_MODE_LABEL[handModes.L]}</button>
      <button onclick={() => cycleHandMode('R')}>R: {HAND_MODE_LABEL[handModes.R]}</button>
    </div>

    <label class="control" title={anyHandIsYou(handModes) ? '' : 'Set a hand to "You play" first - wait mode has nothing to wait for otherwise'}>
      <input
        type="checkbox"
        checked={waitModeOn}
        disabled={!anyHandIsYou(handModes)}
        onchange={onWaitModeToggle}
      />
      Wait mode
    </label>

    <label class="control">
      Calibrate
      <input type="range" min="-150" max="150" step="5" value={calibrationMs} oninput={onCalibrationInput} />
      <span class="value">{calibrationMs}ms</span>
    </label>

    <div class="control">
      <span>Loop</span>
      <button onclick={setLoopA}>A{loopA != null ? ` ${fmtTime(loopA)}` : ''}</button>
      <button onclick={setLoopB}>B{loopB != null ? ` ${fmtTime(loopB)}` : ''}</button>
      {#if loopA != null || loopB != null}
        <button onclick={clearLoop}>✕</button>
      {/if}
    </div>

    <div class="control view-toggle">
      <button class:active={view === 'falling'} onclick={() => (view = 'falling')}>Falling notes</button>
      <button class:active={view === 'roll'} onclick={() => (view = 'roll')}>Piano roll</button>
    </div>

    {#if songId}
      <button class="save-btn" onclick={saveEdits} disabled={!notesDirty || saving}>
        {#if saving}<Spinner size={14} />{:else if notesDirty}Save changes{:else}Saved{/if}
      </button>
      {#if saveError}<span class="error">{saveError}</span>{/if}
    {/if}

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
    font-weight: 400;
    font-size: 1.6rem;
    margin: 0;
    color: var(--pink);
    letter-spacing: 0.03em;
  }
  .song-name {
    color: var(--ink-dim);
    font-size: 0.9rem;
  }
  .song-meta {
    font-size: 0.8rem;
  }
  .midi-connect {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 0.6rem;
    font-size: 0.8rem;
  }
  .dim {
    color: var(--ink-dim);
  }
  .latency {
    font-variant-numeric: tabular-nums;
  }

  .canvas-wrap {
    flex: 1;
    min-height: 0;
    margin: 0 1.5rem;
    border-radius: 22px;
    overflow: hidden;
    border: 1px solid var(--border);
    position: relative;
  }
  canvas {
    display: block;
  }

  .dropzone-overlay {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    color: var(--ink-dim);
    background: rgba(255, 255, 255, 0.88);
    transition: background 0.15s;
  }
  .dropzone-overlay.dragover {
    background: var(--pink-soft);
  }
  .dropzone-overlay p {
    margin: 0;
  }
  .or {
    font-size: 0.8rem;
    opacity: 0.6;
  }
  .error {
    color: #e5484d;
  }

  .waiting-banner {
    position: absolute;
    top: 0.75rem;
    left: 50%;
    transform: translateX(-50%);
    background: rgba(255, 255, 255, 0.92);
    border: 1px solid var(--pink-dim);
    color: var(--pink);
    padding: 0.4rem 1rem;
    border-radius: 999px;
    font-size: 0.8rem;
  }

  .file-button {
    margin-top: 0.5rem;
    padding: 0.5rem 1.1rem;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: #ffffff;
    color: var(--ink);
    cursor: pointer;
    font-size: 0.85rem;
    font-weight: 500;
    transition: background 0.15s, color 0.15s;
  }
  .file-button:hover {
    background: var(--pink);
    border-color: var(--pink);
    color: #ffffff;
  }
  .file-button.small {
    margin: 0;
    padding: 0.4rem 0.9rem;
    font-size: 0.78rem;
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
    border: 1px solid var(--pink-dim);
    background: var(--bg-raised);
    color: var(--pink);
    font-size: 1rem;
    cursor: pointer;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .play-btn:hover {
    background: var(--pink);
    color: #ffffff;
  }
  .play-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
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
  .control:has(input:disabled) {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .control button {
    background: var(--bg-raised);
    border: 1px solid var(--border);
    color: var(--ink);
    border-radius: 10px;
    padding: 0.3rem 0.6rem;
    cursor: pointer;
    font-size: 0.8rem;
  }
  .control button:hover {
    border-color: var(--pink);
  }
  .view-toggle button.active {
    background: var(--pink);
    color: #ffffff;
    border-color: var(--pink);
  }
  .save-btn {
    background: var(--bg-raised);
    border: 1px solid var(--pink-dim);
    color: var(--pink);
    border-radius: 999px;
    padding: 0.35rem 0.9rem;
    cursor: pointer;
    font-size: 0.8rem;
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
  .save-btn:hover:not(:disabled) {
    background: var(--pink);
    color: #ffffff;
  }
  .save-btn:disabled {
    opacity: 0.6;
    cursor: default;
  }
  .control .value {
    min-width: 2.5rem;
    text-align: center;
    color: var(--ink);
  }

  select {
    background: var(--bg-raised);
    border: 1px solid var(--border);
    color: var(--ink);
    border-radius: 10px;
    padding: 0.3rem 0.5rem;
    font-size: 0.8rem;
  }

  input[type='range'] {
    accent-color: var(--pink);
  }
  input[type='checkbox'] {
    accent-color: var(--pink);
  }
</style>

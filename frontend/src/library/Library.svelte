<script lang="ts">
  import {
    deleteSong,
    getSong,
    importFile,
    importUrl,
    listSongs,
    looksLikeUrl,
    notesDocToPlayerNotes,
    searchYoutube,
    watchJob,
  } from './api'
  import type { JobEvent, SearchResult, SongMeta } from './types'
  import type { LoadedSong } from './loadedSong'
  import Spinner from './Spinner.svelte'

  let { onSongLoaded }: { onSongLoaded: (song: LoadedSong) => void } = $props()

  let queryText = $state('')
  let forcePiano = $state(false)

  let searching = $state(false)
  let searchResults = $state<SearchResult[] | null>(null)
  let searchError = $state<string | null>(null)

  let importing = $state(false)
  let jobStage = $state('')
  let jobPercent = $state(0)
  let jobError = $state<string | null>(null)
  let stopWatching: (() => void) | null = null

  let songs = $state<SongMeta[]>([])
  let loadingSongs = $state(false)
  let loadingSongId = $state<string | null>(null)

  async function refreshSongs() {
    loadingSongs = true
    try {
      songs = await listSongs()
    } catch {
      // Backend may not be reachable yet; leave the list empty rather than erroring loudly.
    } finally {
      loadingSongs = false
    }
  }
  refreshSongs()

  function stageLabel(stage: string): string {
    const labels: Record<string, string> = {
      fetching: 'Downloading from YouTube',
      downloading_model: 'Preparing transcription model',
      converting: 'Converting audio',
      transcribing: 'Transcribing piano',
      cleaning_up: 'Finishing up',
      done: 'Done',
      error: 'Error',
    }
    return labels[stage] ?? stage
  }

  async function onSubmit(e: Event) {
    e.preventDefault()
    const text = queryText.trim()
    if (!text) return
    if (looksLikeUrl(text)) {
      startImport(text)
    } else {
      await doSearch(text)
    }
  }

  async function doSearch(query: string) {
    searching = true
    searchError = null
    searchResults = null
    try {
      searchResults = await searchYoutube(query, 5)
    } catch (err) {
      searchError = err instanceof Error ? err.message : String(err)
    } finally {
      searching = false
    }
  }

  function startImport(url: string) {
    searchResults = null
    importing = true
    jobError = null
    jobStage = 'fetching'
    jobPercent = 0
    importUrl(url, forcePiano ? 'piano' : undefined).then(
      ({ jobId }) => watchImport(jobId),
      (err) => {
        importing = false
        jobError = err instanceof Error ? err.message : String(err)
      },
    )
  }

  function onFileInput(e: Event) {
    const input = e.target as HTMLInputElement
    const file = input.files?.[0]
    if (!file) return
    searchResults = null
    importing = true
    jobError = null
    jobStage = 'fetching'
    jobPercent = 0
    importFile(file, forcePiano ? 'piano' : undefined).then(
      ({ jobId }) => watchImport(jobId),
      (err) => {
        importing = false
        jobError = err instanceof Error ? err.message : String(err)
      },
    )
  }

  function watchImport(jobId: string) {
    stopWatching?.()
    stopWatching = watchJob(jobId, async (event: JobEvent) => {
      jobStage = event.stage
      jobPercent = event.percent
      if (!event.done) return
      if (event.error) {
        jobError = event.error
        importing = false
        return
      }
      if (event.song_id) {
        await loadSong(event.song_id)
        await refreshSongs()
      }
      importing = false
    })
  }

  async function loadSong(songId: string) {
    loadingSongId = songId
    try {
      const doc = await getSong(songId)
      onSongLoaded({
        songId: doc.songId,
        title: doc.meta.title,
        notes: notesDocToPlayerNotes(doc),
        durationSec: doc.durationSec,
        beats: doc.beats,
        downbeats: doc.downbeats,
        key: doc.key,
        tempoBpm: doc.tempoBpm,
      })
    } finally {
      loadingSongId = null
    }
  }

  async function removeSong(meta: SongMeta, e: Event) {
    e.stopPropagation()
    await deleteSong(meta.songId)
    await refreshSongs()
  }

  function fmtDuration(sec: number): string {
    const m = Math.floor(sec / 60)
    const s = Math.round(sec % 60)
    return `${m}:${s.toString().padStart(2, '0')}`
  }
</script>

<div class="library">
  <form class="import-row" onsubmit={onSubmit}>
    <input
      type="text"
      placeholder="Paste a YouTube link, or search for a song..."
      bind:value={queryText}
      disabled={importing}
    />
    <button type="submit" disabled={importing || !queryText.trim()}>Go</button>
    <label class="force-piano" title="Skip the auto-detection and transcribe as solo piano">
      <input type="checkbox" bind:checked={forcePiano} disabled={importing} />
      Solo piano
    </label>
    <label class="file-button small">
      Upload audio
      <input type="file" accept="audio/*,.mp3,.wav,.m4a,.flac" onchange={onFileInput} disabled={importing} hidden />
    </label>
  </form>

  {#if importing}
    <div class="job-status">
      {#if jobError}
        <span class="error">{jobError}</span>
      {:else}
        <span class="loading-line"><Spinner size={14} /> {stageLabel(jobStage)}…</span>
        <div class="progress-bar"><div class="progress-fill" style="width: {Math.round(jobPercent * 100)}%"></div></div>
      {/if}
    </div>
  {/if}

  {#if searching}
    <p class="dim loading-line"><Spinner size={14} /> Searching…</p>
  {:else if searchError}
    <p class="error">{searchError}</p>
  {:else if searchResults}
    <ul class="results">
      {#each searchResults as r (r.video_id)}
        <li>
          {#if r.thumbnail}<img src={r.thumbnail} alt="" />{/if}
          <div class="result-info">
            <div class="result-title">{r.title}</div>
            <div class="dim">{r.channel} · {fmtDuration(r.duration_sec)}</div>
          </div>
          <button onclick={() => startImport(r.url)}>Import</button>
        </li>
      {/each}
    </ul>
  {/if}

  {#if loadingSongs}
    <p class="dim loading-line"><Spinner size={14} /> Loading library…</p>
  {:else if songs.length > 0}
    <div class="songs-grid">
      {#each songs as s (s.songId)}
        <button class="song-card" onclick={() => loadSong(s.songId)} disabled={loadingSongId != null}>
          {#if s.thumbnail}<img src={s.thumbnail} alt="" />{/if}
          <div class="song-title">{s.title}</div>
          <div class="dim">{fmtDuration(s.durationSec)}</div>
          <span
            class="remove"
            onclick={(e) => removeSong(s, e)}
            onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && removeSong(s, e)}
            role="button"
            tabindex="0"
            aria-label="Remove song"
          >✕</span>
          {#if loadingSongId === s.songId}
            <div class="card-loading"><Spinner size={22} /></div>
          {/if}
        </button>
      {/each}
    </div>
  {:else}
    <p class="dim empty">No songs imported yet.</p>
  {/if}
</div>

<style>
  .library {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    width: 100%;
    max-width: 48rem;
    padding: 1rem 1.5rem 1.5rem;
    margin: 0 auto;
    box-sizing: border-box;
  }

  .import-row {
    display: flex;
    gap: 0.6rem;
    align-items: center;
    flex-wrap: wrap;
  }
  .import-row input[type='text'] {
    flex: 1 1 16rem;
    background: var(--bg-raised);
    border: 1px solid var(--border);
    color: var(--ink);
    border-radius: 14px;
    padding: 0.6rem 0.8rem;
    font-size: 0.9rem;
  }
  .import-row button[type='submit'] {
    background: var(--pink);
    color: #ffffff;
    border: 1px solid var(--pink);
    border-radius: 8px;
    padding: 0.6rem 1.2rem;
    font-weight: 600;
    cursor: pointer;
  }
  .import-row button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .force-piano {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    font-size: 0.78rem;
    color: var(--ink-dim);
    white-space: nowrap;
  }

  .file-button {
    padding: 0.5rem 1rem;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: #ffffff;
    color: var(--ink);
    cursor: pointer;
    font-size: 0.82rem;
    white-space: nowrap;
  }
  .file-button:hover {
    background: var(--pink);
    border-color: var(--pink);
    color: #ffffff;
  }

  .job-status {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    font-size: 0.85rem;
    color: var(--ink-dim);
  }
  .progress-bar {
    height: 4px;
    background: var(--bg-raised);
    border-radius: 2px;
    overflow: hidden;
  }
  .progress-fill {
    height: 100%;
    background: var(--pink);
    transition: width 0.2s;
  }

  .dim {
    color: var(--ink-dim);
    font-size: 0.82rem;
  }
  .loading-line {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .error {
    color: #e5484d;
    font-size: 0.85rem;
  }

  .results {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .results li {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    background: var(--bg-raised);
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 0.5rem;
  }
  .results img {
    width: 64px;
    height: 36px;
    object-fit: cover;
    border-radius: 10px;
    flex-shrink: 0;
  }
  .result-info {
    flex: 1;
    min-width: 0;
  }
  .result-title {
    color: var(--ink);
    font-size: 0.88rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .results button {
    background: #ffffff;
    border: 1px solid var(--border);
    color: var(--ink);
    border-radius: 8px;
    padding: 0.35rem 0.8rem;
    cursor: pointer;
    font-size: 0.8rem;
    flex-shrink: 0;
  }
  .results button:hover {
    background: var(--pink);
    color: #ffffff;
  }

  .songs-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
    gap: 0.8rem;
  }
  .song-card {
    position: relative;
    background: var(--bg-raised);
    border: 1px solid var(--border);
    border-radius: 18px;
    padding: 0.6rem;
    text-align: left;
    cursor: pointer;
    color: var(--ink);
    font: inherit;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }
  .song-card:hover {
    border-color: var(--pink);
  }
  .song-card:disabled {
    cursor: not-allowed;
    opacity: 0.7;
  }
  .card-loading {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(255, 255, 255, 0.6);
    border-radius: 18px;
  }
  .song-card img {
    width: 100%;
    aspect-ratio: 16 / 9;
    object-fit: cover;
    border-radius: 12px;
  }
  .song-title {
    font-size: 0.85rem;
    overflow: hidden;
    text-overflow: ellipsis;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
  }
  .remove {
    position: absolute;
    top: 0.4rem;
    right: 0.4rem;
    background: rgba(255, 255, 255, 0.85);
    color: var(--ink-dim);
    border-radius: 50%;
    width: 1.4rem;
    height: 1.4rem;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 0.7rem;
    cursor: pointer;
  }
  .remove:hover {
    color: #e5484d;
  }

  .empty {
    text-align: center;
    padding: 1rem;
  }
</style>

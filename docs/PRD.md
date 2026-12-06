# Piano Learning App PRD

6 Dec 2026 · @Alen

## Overview

A personal, local-only piano learning app for macOS: give it a song (YouTube link, MP3, or a search query), get a playable MIDI transcription, and practice it with Synthesia-style falling notes, adjustable tempo and key, and a real MIDI keyboard. Mic input comes later.

It is for one user's own educational use. Nothing is published or hosted, so it can use yt-dlp and research models freely.

Core loop: import song → transcribe to MIDI → watch and listen → slow it down, loop a passage, practice one hand → play along on the keyboard with feedback.

Guiding principle: once a song is MIDI, everything else (tempo, transpose, looping, hand split, scoring) is a transform on a note list. The transcription pipeline and the player are two independent halves joined by one file format.

## Goals and non-goals

v1 succeeds when a YouTube piano cover goes in and, within a few minutes, comes out as a song I can practice with my MIDI keyboard.

### Goals for v1

- Import from a YouTube URL, a local audio file (MP3, WAV, M4A, FLAC), a search query, or an existing .mid file.
- Transcribe solo piano audio to MIDI with high accuracy, locally on Apple Silicon.
- Offer a best-effort piano arrangement for full-band songs.
- Falling-notes view with an 88-key keyboard, smooth at 60 fps.
- Playback with tempo (25–200%), transpose (±12 semitones), seek, and A–B looping.
- Live MIDI keyboard input: lit keys, sound, and a wait mode that pauses until the right notes are played.
- A local song library that keeps imported songs and their MIDI.

### Non-goals for v1

- Mic input (planned for milestone 5).
- Sheet music rendering, user accounts, cloud hosting, mobile.
- Editing notes by hand (a later nice-to-have).
- Packaging as a native app; it runs as a local web app in Chrome.

## Architecture

Two local processes: a TypeScript web app in Chrome for everything real-time, and a Python service for everything ML. Chrome on macOS supports Web MIDI and the microphone, so no Tauri or Electron wrapper is needed.

| Layer | Choice | Why |
|---|---|---|
| Frontend | Vite + TypeScript + Svelte | Light, fast; React is fine if preferred |
| Rendering | Canvas 2D (PixiJS later if needed) | Thousands of notes at 60 fps |
| Audio out | Web Audio + smplr or a SoundFont player | Real piano samples, low latency |
| MIDI in | Web MIDI API (Chrome) | Works on macOS without native code |
| MIDI parse | @tonejs/midi | Mature parser for .mid files |
| Backend | Python 3.11 + FastAPI + uvicorn | Models are Python/PyTorch |
| Package mgr | uv | Fast, reproducible envs |
| Download | yt-dlp + ffmpeg | URL and search download, audio extraction |
| ML runtime | PyTorch with MPS (Apple GPU), CPU fallback | Runs on Apple Silicon |
| Storage | Files in `~/PianoApp/library/` + one SQLite DB | Simple, inspectable |

### Repo layout

```
piano-app/
  CLAUDE.md          # points to this PRD, coding conventions
  frontend/          # Vite app
    src/player/      # transport, clock, transforms
    src/render/      # falling notes + keyboard canvas
    src/input/       # InputSource: midi.ts, (later) mic.ts
    src/audio/       # synth / sampler
    src/library/     # song list, import UI
  backend/
    app/main.py      # FastAPI routes
    app/pipeline/    # fetch.py, route.py, transcribe_*.py, cleanup.py
    app/jobs.py      # background job queue + progress
    tests/
  scripts/dev.sh     # starts both processes
```

## Import and transcription pipeline

Every import becomes a background job that ends in one MIDI file plus a JSON note list. The key routing rule: solo piano audio goes to a piano transcription model; a full-band song is first swapped for a human-made piano cover when one exists, because transcribing a real piano cover beats any model's arrangement of the original mix.

A MIDI file skips transcription; every route ends in the same `notes.json` that the player reads.

### 1. Fetch

- YouTube URL → `yt-dlp -x --audio-format wav`, keep title, channel, duration, thumbnail.
- Search query → `yt-dlp "ytsearch5:<query> piano cover"`; show the 5 results and let me pick (also offer the original, without "piano cover").
- Local audio file → copy into the library, convert with ffmpeg to 16 kHz mono WAV for models (keep the original for playback).
- .mid file → skip straight to step 4.

### 2. Route (user can override with a dropdown: Piano / Full song)

- Default guess from metadata: title contains "piano" (cover, solo, tutorial, sonata, etude, nocturne) → Piano.
- Optional v2: a small audio classifier for piano-only vs mix.

### 3. Transcribe

- **Piano mode (primary)**: ByteDance high-resolution piano transcription via `piano_transcription_inference`. Outputs notes, velocities and sustain pedal. Run on MPS, fall back to CPU.
  - Keep the model behind a `Transcriber` interface so alternatives drop in: Basic Pitch (fast, lightweight), Transkun, or the PTify checkpoint (same format, trained on more pianos).
- **Full song mode**: Pop2Piano through Hugging Face transformers generates a piano cover arrangement. Offer 2–3 of its arranger styles to compare.
  - Experimental: Demucs to separate stems, then the piano model on the "other"/piano stem.
  - Later evaluation: MuScriptor (Kyutai, 2026) for multi-instrument transcription.

### 4. Clean up

- Apply sustain pedal to note lengths, or keep pedal as a separate event (setting).
- Remove notes shorter than 30 ms or quieter than a velocity threshold.
- Beat tracking (librosa or madmom) to get tempo and bar lines; store the beat grid. Quantizing is optional and non-destructive.
- Hand split: v1 = pitch split at a configurable point (default MIDI 60) with hysteresis so a melody doesn't flicker between hands; v2 = a smarter voice-separation pass.
- Key detection (Krumhansl profile) for display and transpose suggestions.

### 5. Output

- `library/<song_id>/` holds `source.<ext>`, `model_input.wav`, `transcription.mid`, `notes.json`, `meta.json`.
- A transcription is versioned: re-running with another model keeps the previous result so I can compare.

## Player and practice features

The player never edits the song: it reads the note list and applies transforms (tempo, transpose, hand filter, loop) at render and playback time.

### Transport and clock

- One `Transport` owns song time. It derives from `AudioContext.currentTime`, never from `requestAnimationFrame` or `Date.now()`, so audio and visuals cannot drift.
- Notes are scheduled on the audio clock about 100 ms ahead (look-ahead scheduler).
- Tempo change rescales song time around the current position with no jump. Transpose adds semitones at render and playback; a key-name readout shows the new key.
- Seek by clicking a progress bar that shows a density mini-map of the notes; A–B loop by dragging on it; keyboard shortcuts for play, loop and tempo steps.

### Falling-notes view

- 88-key keyboard at the bottom (configurable range that auto-fits the song). Notes fall toward it; a note touches the keys exactly when it should be played.
- Colour by hand (left and right), brightness by velocity, a glow and particle burst when a note hits the keys. Optional note names on the bars.
- Beat and bar lines from the beat grid. Zoom controls how many seconds are visible.

### Hands and practice modes

- Per hand: play (computer plays it), mute, or "you play" (shown but not played by the computer).
- Wait mode: at each chord, time stops until every "you play" note in it is held down on the keyboard (any order, within a small window).
- Play-along mode: time runs; each note is scored as hit, early, late or missed, with timing tolerance of about ±100 ms.
- Per-session stats: accuracy per section, so the app can suggest looping the weakest bars at a slower tempo.

### Input

- `InputSource` interface emitting `{type: 'on'|'off', pitch, velocity, time}`. `MidiInput` implements it with Web MIDI (device picker, hot-plug).
- Played notes light up their keys and sound through the same piano sampler (with sustain pedal, CC64).
- Measure and show input-to-sound latency; add a calibration offset for scoring.
- `MicInput` arrives in milestone 5 behind the same interface; nothing else changes.

### Library

- Grid of imported songs with thumbnail, duration, model used and last practiced; import box at the top that accepts a URL, a search, or a dropped file.
- Job progress shown live (downloading, transcribing, cleaning up).

## Data model and API

`notes.json` is the contract between the two halves; the `.mid` file is kept for export and other apps.

```json
{
  "version": 1,
  "songId": "a1b2c3",
  "durationSec": 214.6,
  "tempoBpm": 92.0,
  "key": "E minor",
  "beats": [0.42, 1.07, 1.72],
  "downbeats": [0.42, 3.02],
  "pedal": [{"start": 0.40, "end": 2.95}],
  "notes": [
    {"pitch": 64, "start": 0.42, "end": 0.91, "velocity": 78, "hand": "R"},
    {"pitch": 40, "start": 0.42, "end": 1.70, "velocity": 65, "hand": "L"}
  ],
  "source": {"kind": "youtube", "url": "...", "title": "..."},
  "transcription": {"model": "bytedance-piano", "mode": "piano", "createdAt": "..."}
}
```

Times are seconds from the start of the audio, unquantized. `pitch` is the MIDI note number (21–108). `hand` is `L`, `R` or `null`.

| Method | Route | Purpose |
|---|---|---|
| POST | `/api/search` | `{query}` → top 5 YouTube results (title, channel, duration, thumbnail) |
| POST | `/api/import` | `{url}` or multipart file, optional `mode` → `{jobId, songId}` |
| GET | `/api/jobs/{id}/events` | Server-sent events: stage, percent, error |
| GET | `/api/songs` | Library list |
| GET | `/api/songs/{id}` | Meta + notes.json |
| GET | `/api/songs/{id}/audio` | Original audio (for the "listen to source" toggle) |
| GET | `/api/songs/{id}/midi` | Download .mid |
| POST | `/api/songs/{id}/retranscribe` | `{mode, model, options}` → new job, new version |
| PATCH | `/api/songs/{id}` | Title, hand-split point, tags |
| DELETE | `/api/songs/{id}` | Remove song and files |

The backend listens on `127.0.0.1:8765` only; Vite proxies `/api` in development.

## Milestones

Build in this order; each milestone ends with something usable and is done only when its checks pass.

### M0. Skeleton

- [x] `scripts/dev.sh` starts FastAPI and Vite; the page shows backend health.
- [x] uv project with PyTorch; a check prints whether MPS is available.

### M1. MIDI player (no backend needed)

- [x] Drop a .mid file → falling notes render at 60 fps with a 10,000-note song.
- [x] Play, pause, seek, tempo 25–200% and transpose ±12 work with no audio–visual drift over 5 minutes.
- [x] A–B loop and per-hand mute work.

### M2. MIDI keyboard

- [x] Keyboard is detected and hot-plug works; played keys light up and sound, with sustain pedal.
- [x] Wait mode stops at each chord until it is played.
- [x] Play-along scoring shows hit, early, late and missed notes.

### M3. Import and piano transcription

- [x] Paste a YouTube link to a solo piano video → song appears in the library with live progress.
- [x] A 4-minute piano piece transcribes in under 3 minutes on an M-series Mac. (Measured ~1.54x realtime on CPU - a 4-minute piece is ~2.6 min. CPU, not MPS, is the default: see CLAUDE.md.)
- [x] Search "<song> piano cover" returns 5 picks; MP3 upload works.
- [x] Hand split, beat grid and key detection are stored and shown.

### M4. Full songs

- [ ] Full song mode generates a Pop2Piano cover; I can switch between versions of the same song.
- [ ] Demucs plus piano model is available as an experimental option.

### M5. Microphone

- [ ] `MicInput` with monophonic pitch detection (YIN or McLeod in an AudioWorklet) drives wait mode for single-note melodies.
- [ ] Later: polyphonic mic input by streaming short windows to the backend piano model, if latency allows (target under 300 ms for wait mode).

## Risks and open questions

| Risk | Mitigation |
|---|---|
| Full-band songs transcribe poorly | Default to finding a piano cover; label full-song results as "arrangement" |
| Model dependency conflicts (old torch/librosa pins) | Each model in its own module; pin versions; isolate a stubborn one in its own uv env called as a subprocess |
| MPS unsupported ops | `PYTORCH_ENABLE_MPS_FALLBACK=1`, CPU fallback, log which device ran |
| yt-dlp breaks when YouTube changes | Keep it updatable (`uv add -U yt-dlp`); MP3 upload always works |
| Keyboard-to-sound latency feels sluggish | Sampler with short attack, measure latency in M2, keep audio in the browser |
| Hand split heuristic is wrong for crossing hands | Per-song split point, then a smarter pass later |

### Open questions

- Which SoundFont or sample set sounds best while staying light (Salamander Grand is the default candidate)?
- Should practice stats persist per song in SQLite from M2, or wait until M3?

## Instructions for Claude Code

- Save this PRD as `docs/PRD.md` and create a short `CLAUDE.md` that points to it.
- Work one milestone at a time, starting with M0 and M1; stop at the end of each for me to try it.
- Before installing models, check which pip packages and checkpoints exist and still install on Python 3.11 with Apple Silicon; tell me if one fails and propose the nearest alternative.
- Write tests for the pure parts: transforms, hand split, scoring, cleanup. Use a short public-domain piano recording and a sample .mid as fixtures.
- Prefer simple, readable code over abstraction; no state-management library unless needed.

# Synesthesia

A personal, local-only piano learning app for macOS. Give it a song — a YouTube link, a search, or a local audio or MIDI file — and it comes back as a playable transcription you can practice with Synthesia-style falling notes, slowed-down tempo, looped passages, and a real MIDI keyboard.

Built for one person's own practice. Nothing here is published or hosted — it runs entirely on your own Mac.

## Core loop

Import a song → transcribe it to MIDI → watch and listen → slow it down, loop a passage, mute a hand → play along on your MIDI keyboard with feedback.

## Status

Building through milestones in order. See [docs/PRD.md](docs/PRD.md) for the full spec and checklist.

- [x] **M0** — Skeleton: FastAPI + Vite dev setup, MPS/device check
- [x] **M1** — MIDI player: drop a `.mid`, falling notes on an 88-key canvas keyboard, transport (play/pause/seek/tempo/transpose/A-B loop), playback through a sampled piano
- [x] **M2** — MIDI keyboard input: device hot-plug, sustain pedal, per-hand Play/Mute/You-play modes, wait mode, play-along scoring
- [x] **M3** — Import pipeline: YouTube/search/upload → piano transcription (key detection, beat grid, hand split), with a library/import UI
- [ ] **M4** — Full-band arrangement (Pop2Piano)
- [ ] **M5** — Microphone input

## Requirements

- macOS on Apple Silicon
- [uv](https://docs.astral.sh/uv/) (Python 3.11, managed automatically)
- Node.js
- [ffmpeg](https://ffmpeg.org/) (`brew install ffmpeg`)
- Google Chrome (for Web MIDI support)

## Quickstart

```bash
./scripts/dev.sh
```

Then open **http://localhost:5173**. The first run downloads the piano transcription model's checkpoint (~165MB) on first import.

## Architecture

Two local processes, talking over `http://127.0.0.1:8765`:

| | |
|---|---|
| **Frontend** (`frontend/`) | Vite + TypeScript + Svelte 5. Everything real-time: the falling-notes player, audio playback (`smplr`), Web MIDI input, and the import/library UI. |
| **Backend** (`backend/`) | Python 3.11 + FastAPI, managed with `uv`. Everything ML: `yt-dlp` for fetching, a ByteDance CRNN model for piano transcription, `librosa` for beat tracking, and post-processing (hand split, key detection) in `app/pipeline/`. |

The two halves meet at one contract: **`notes.json`** (schema in the PRD) — a flat note list with pitch, timing, velocity, and hand. A locally-dropped `.mid` file skips the backend entirely and goes through client-side parsing + hand-split logic instead; both paths converge on the same shape so the player doesn't care which one a song came from.

Song library and the transcription model's checkpoint are stored outside the repo, at `~/PianoApp/library/` and `~/PianoApp/models/`.

## Repo layout

```
backend/
  app/
    main.py          # FastAPI routes
    pipeline/         # fetch (yt-dlp), route, transcribe_piano, cleanup, import_pipeline
    jobs.py           # background job tracking, SSE progress
    library.py        # on-disk song library
  tests/
frontend/
  src/
    player/           # Transport, transforms, scoring, wait-gate
    render/            # falling-notes canvas renderer
    input/              # Web MIDI, live input playback
    audio/               # piano sampler
    library/              # import UI, backend API client
docs/
  PRD.md              # full spec, data model, API, milestones
scripts/
  dev.sh              # starts both dev servers
```

## Testing

```bash
cd backend && uv run pytest tests/ -q           # fast pure-logic tests
cd backend && uv run pytest tests/test_transcription_quality.py -v  # slow: real model inference
cd frontend && npx vitest run                   # frontend unit tests
cd frontend && npx svelte-check                 # type-check
```

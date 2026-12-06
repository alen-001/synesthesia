# Synesthesia

Import a song from YouTube, a search, or a local audio/MIDI file. Synesthesia transcribes it to MIDI with detected key, tempo, and beat grid, and splits it into left/right hand parts. Practice with falling notes or a piano roll, play along on a MIDI keyboard, and get scored on timing.

![Falling notes player](image-1.png)

## What it does

- Import a YouTube link, a search, an audio file, or a `.mid` file
- Transcribes audio to MIDI: pitch, timing, velocity, pedal
- Detects key, tempo, and beat grid, and splits left/right hand
- Falling-notes view: 88-key keyboard, tempo/transpose, A-B loop, per-hand play/mute/you-play
- Piano roll: add, move, resize, and delete notes
- MIDI keyboard input: hot-plug detection, sustain pedal, wait mode, scoring, latency calibration
- Library of imported songs with search and one-click reload

![Piano roll editor](image.png)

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

Then open **http://localhost:5173**. The first import downloads the piano transcription model's checkpoint (~165MB).

## Architecture

Two processes, talking over `http://127.0.0.1:8765`:

| | |
|---|---|
| **Frontend** (`frontend/`) | Vite + TypeScript + Svelte 5. The falling-notes player, piano roll editor, audio playback (`smplr`), Web MIDI input, and the import/library UI. |
| **Backend** (`backend/`) | Python 3.11 + FastAPI, managed with `uv`. `yt-dlp` for fetching, a ByteDance CRNN model for piano transcription, `librosa` for beat tracking, and post-processing (hand split, key detection, octave-artifact cleanup) in `app/pipeline/`. |

The two halves meet at one contract: **`notes.json`** (schema in [docs/PRD.md](docs/PRD.md)), a flat note list with pitch, timing, velocity, and hand. A locally-dropped `.mid` file skips the backend and goes through client-side parsing and hand-split logic instead; both paths converge on the same shape, and edits made in the piano roll can be saved back to a song's `notes.json`.

The song library and the transcription model's checkpoint are stored at `~/PianoApp/library/` and `~/PianoApp/models/`.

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
    render/            # falling-notes canvas renderer, piano roll editor
    input/              # Web MIDI, live input playback
    audio/               # piano sampler
    library/              # import UI, backend API client
docs/
  PRD.md              # full spec, data model, API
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

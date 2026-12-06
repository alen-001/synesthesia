# Piano Learning App

Full spec, architecture, data model, API, and milestone checklist: [docs/PRD.md](docs/PRD.md). Read it before making changes.

## Current state

Working through milestones in order (M0 → M5). Check the PRD's milestone checkboxes for what's done.

M0-M2 are done: backend health/MPS check; a frontend-only MIDI player (drop a `.mid`, falling notes on an 88-key canvas keyboard, transport with tempo/transpose/seek/A-B loop, playback through a sampled piano via `smplr`); and live MIDI keyboard input (`frontend/src/input/`) with device hot-plug, sustain pedal, a per-hand Play/Mute/You-play mode, wait mode (pauses at each chord until it's held down, any order), and play-along scoring (hit/early/late/missed, ±100ms tolerance) with a user-adjustable calibration offset. Hand split, MIDI parsing, scoring, and wait-gate logic currently live in the frontend (`frontend/src/player/`, `frontend/src/library/midiFile.ts`) since there's no backend pipeline yet — M3 will add the Python equivalent and the two should converge on the same `notes.json` shape.

## Conventions

- Backend: Python 3.11 managed with `uv`, in `backend/`. FastAPI app in `backend/app/main.py`.
- Frontend: Vite + TypeScript + Svelte, in `frontend/`. No state-management library unless a real need shows up.
- `notes.json` (schema in the PRD) is the one contract between the transcription pipeline and the player — treat it as the API boundary.
- Song library lives on disk at `~/PianoApp/library/`, not inside the repo.
- Prefer simple, readable code over abstraction. Add tests for pure logic (transforms, hand split, scoring, cleanup) using fixtures, not for UI glue.
- `scripts/dev.sh` starts both the backend and frontend dev servers.

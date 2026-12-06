# Piano Learning App

Full spec, architecture, data model, API, and milestone checklist: [docs/PRD.md](docs/PRD.md). Read it before making changes.

## Current state

Working through milestones in order (M0 → M5). Check the PRD's milestone checkboxes for what's done.

M0 and M1 are done: backend health/MPS check, and a frontend-only MIDI player (drop a `.mid`, falling notes on an 88-key canvas keyboard, transport with tempo/transpose/seek/A-B loop/per-hand mute, playback through a sampled piano via `smplr`). Hand split and MIDI parsing currently live in the frontend (`frontend/src/player/transforms.ts`, `frontend/src/library/midiFile.ts`) since there's no backend pipeline yet — M3 will add the Python equivalent and the two should converge on the same `notes.json` shape.

## Conventions

- Backend: Python 3.11 managed with `uv`, in `backend/`. FastAPI app in `backend/app/main.py`.
- Frontend: Vite + TypeScript + Svelte, in `frontend/`. No state-management library unless a real need shows up.
- `notes.json` (schema in the PRD) is the one contract between the transcription pipeline and the player — treat it as the API boundary.
- Song library lives on disk at `~/PianoApp/library/`, not inside the repo.
- Prefer simple, readable code over abstraction. Add tests for pure logic (transforms, hand split, scoring, cleanup) using fixtures, not for UI glue.
- `scripts/dev.sh` starts both the backend and frontend dev servers.

# Synesthesia

A personal, local-only piano learning app. See [README.md](README.md) for a project overview. Full spec, architecture, data model, API, and milestone checklist: [docs/PRD.md](docs/PRD.md). Read it before making changes.

## Current state

Working through milestones in order (M0 → M5). Check the PRD's milestone checkboxes for what's done.

M0-M3 are done: backend health/MPS check; a frontend-only MIDI player (drop a `.mid`, falling notes on an 88-key canvas keyboard, transport with tempo/transpose/seek/A-B loop, playback through a sampled piano via `smplr`); live MIDI keyboard input (`frontend/src/input/`) with device hot-plug, sustain pedal, a per-hand Play/Mute/You-play mode, wait mode, and play-along scoring; and the YouTube/search/upload → piano transcription pipeline (`backend/app/pipeline/`) with a `frontend/src/library/` import UI (search, paste-a-URL, file upload, job progress over SSE, a library grid).

Notes for future milestones:
- The ByteDance `piano_transcription_inference` model defaults to **CPU, not MPS** — measured slower on MPS for this architecture (its recurrent layers don't vectorize well on Apple's MPS backend; see `backend/app/pipeline/transcribe_piano.py`'s docstring). Don't assume MPS is faster for a new model without measuring it the same way.
- That package also has two upstream bugs worth remembering if touching this code: it shells out to `wget` (not installed by default on macOS) for its checkpoint, and passing `device="mps"` to its constructor is silently ignored (only `"cuda"` actually moves the model) — both are worked around in `transcribe_piano.py`, not fixed upstream.
- Hand split, MIDI parsing, scoring, and wait-gate logic still live client-side too (`frontend/src/player/`, `frontend/src/library/midiFile.ts`) for locally-dropped `.mid` files that skip the backend entirely — both implementations should stay behaviorally identical since they converge on the same `notes.json` shape.
- M4 (full-band arrangement) isn't built — `route.guess_mode` picks `"full"` for non-piano-sounding titles and the pipeline currently raises `NotImplementedError` for that mode. The frontend's "Solo piano" checkbox forces `mode=piano` to work around a routing miss.
- `backend/tests/fixtures/ground_truth.{mid,wav,json}` is a known-content regression fixture (a monophonic melody across registers + deliberate equal-velocity octaves, rendered with real piano samples) built while investigating a "doubled notes" report. `backend/tests/test_transcription_quality.py` runs real inference against it — it's slow and not part of the fast suite; run it explicitly. `cleanup.remove_octave_ghosts` (added from that investigation) is calibrated against measurements in its docstring — don't change its threshold without re-measuring both distributions it cites.

## Conventions

- Backend: Python 3.11 managed with `uv`, in `backend/`. FastAPI app in `backend/app/main.py`.
- Frontend: Vite + TypeScript + Svelte, in `frontend/`. No state-management library unless a real need shows up.
- `notes.json` (schema in the PRD) is the one contract between the transcription pipeline and the player — treat it as the API boundary.
- Song library lives on disk at `~/PianoApp/library/`, not inside the repo.
- Prefer simple, readable code over abstraction. Add tests for pure logic (transforms, hand split, scoring, cleanup) using fixtures, not for UI glue.
- `scripts/dev.sh` starts both the backend and frontend dev servers.

"""Orchestrates one import end to end: fetch -> route -> transcribe ->
clean up -> save. Runs in a worker thread (see jobs.py); `job` is how it
reports progress back to the SSE stream the frontend is watching.
"""

from __future__ import annotations

import shutil
import threading
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path

import librosa

from .. import library
from ..jobs import Job
from . import cleanup, fetch, route
from .transcribe_piano import PianoTranscriber

# One transcriber, lazily built on first use - loading the model takes a
# couple of seconds and there's no reason to pay that cost per import.
# Guarded by a lock: two concurrent imports racing the lazy init would
# otherwise both construct it and both write the same checkpoint .part
# file in transcribe_piano._download.
_piano_transcriber: PianoTranscriber | None = None
_piano_transcriber_lock = threading.Lock()


def get_piano_transcriber(on_progress=None) -> PianoTranscriber:
    global _piano_transcriber
    with _piano_transcriber_lock:
        if _piano_transcriber is None:
            _piano_transcriber = PianoTranscriber(on_progress=on_progress)
        return _piano_transcriber


def run_import(
    job: Job,
    song_id: str,
    *,
    url: str | None = None,
    uploaded_bytes: bytes | None = None,
    uploaded_filename: str | None = None,
    mode_override: str | None = None,
) -> None:
    try:
        song_path = library.song_dir(song_id)
        job.update("fetching", 0.0)

        if url:
            fetched = fetch.fetch_youtube_audio(url, song_path, on_progress=lambda p: job.update("fetching", p))
            title = fetched.title
            source_path = fetched.source_path
            thumbnail = fetched.thumbnail
            source_meta = {"kind": "youtube", "url": url, "title": title}
        elif uploaded_bytes is not None and uploaded_filename:
            source_path = fetch.save_uploaded_file(uploaded_bytes, uploaded_filename, song_path)
            title = Path(uploaded_filename).stem
            thumbnail = None
            source_meta = {"kind": "upload", "title": title}
        else:
            raise ValueError("Import needs either a url or an uploaded file")

        mode = mode_override or route.guess_mode(title)
        if mode != "piano":
            raise NotImplementedError(
                "Full-song arrangement isn't built yet (milestone M4) - "
                "try a piano cover instead, or pass mode=piano."
            )

        job.update("downloading_model", 0.0)
        transcriber = get_piano_transcriber(on_progress=lambda p: job.update("downloading_model", p))

        job.update("converting", 0.0)
        model_input_path = song_path / "model_input.wav"
        fetch.convert_for_model(source_path, model_input_path, transcriber.sample_rate)

        job.update("transcribing", 0.0)
        audio, _ = librosa.load(str(model_input_path), sr=transcriber.sample_rate, mono=True)
        midi_path = song_path / "transcription.mid"
        raw_notes, pedal = transcriber.transcribe(audio, str(midi_path))
        job.update("transcribing", 1.0)

        job.update("cleaning_up", 0.0)
        notes = cleanup.remove_octave_ghosts(raw_notes)
        notes = cleanup.filter_notes(notes, min_duration_sec=0.03)
        notes = cleanup.split_hands(notes)
        key = cleanup.detect_key(notes)
        tempo_bpm, beats, downbeats = cleanup.track_beats(audio, transcriber.sample_rate)
        duration_sec = len(audio) / transcriber.sample_rate

        now = datetime.now(timezone.utc).isoformat()
        notes_doc = {
            "version": 1,
            "songId": song_id,
            "durationSec": duration_sec,
            "tempoBpm": tempo_bpm,
            "key": key,
            "beats": beats,
            "downbeats": downbeats,
            "pedal": [asdict(p) for p in pedal],
            "notes": [asdict(n) for n in notes],
            "source": source_meta,
            "transcription": {"model": "bytedance-piano", "mode": mode, "createdAt": now},
        }
        library.write_notes(song_id, notes_doc)

        library.write_meta(
            song_id,
            {
                "songId": song_id,
                "title": title,
                "durationSec": duration_sec,
                "thumbnail": thumbnail,
                "model": "bytedance-piano",
                "createdAt": now,
                "lastPracticed": None,
            },
        )

        job.update("cleaning_up", 1.0)
        job.finish(song_id)
    except Exception as e:  # noqa: BLE001 - surfaced to the client via the job event
        shutil.rmtree(library.song_dir(song_id), ignore_errors=True)
        job.fail(str(e))

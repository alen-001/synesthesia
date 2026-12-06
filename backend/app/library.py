"""Reads and writes the on-disk song library.

Each song lives at LIBRARY_DIR/<song_id>/ holding source.<ext>,
model_input.wav, transcription.mid, notes.json and meta.json - per the
PRD, files on disk rather than a database for now.
"""

from __future__ import annotations

import json
import shutil
import uuid
from pathlib import Path
from typing import Any

LIBRARY_DIR = Path.home() / "PianoApp" / "library"


def new_song_id() -> str:
    return uuid.uuid4().hex[:12]


def song_dir(song_id: str) -> Path:
    return LIBRARY_DIR / song_id


def write_meta(song_id: str, meta: dict[str, Any]) -> None:
    song_dir(song_id).mkdir(parents=True, exist_ok=True)
    (song_dir(song_id) / "meta.json").write_text(json.dumps(meta, indent=2))


def read_meta(song_id: str) -> dict[str, Any] | None:
    path = song_dir(song_id) / "meta.json"
    if not path.exists():
        return None
    return json.loads(path.read_text())


def write_notes(song_id: str, notes_doc: dict[str, Any]) -> None:
    (song_dir(song_id) / "notes.json").write_text(json.dumps(notes_doc, indent=2))


def read_notes(song_id: str) -> dict[str, Any] | None:
    path = song_dir(song_id) / "notes.json"
    if not path.exists():
        return None
    return json.loads(path.read_text())


def list_songs() -> list[dict[str, Any]]:
    if not LIBRARY_DIR.exists():
        return []
    songs = []
    for d in sorted(LIBRARY_DIR.iterdir()):
        meta = read_meta(d.name)
        if meta:
            songs.append(meta)
    songs.sort(key=lambda m: m.get("createdAt", ""), reverse=True)
    return songs


def find_audio_path(song_id: str) -> Path | None:
    candidates = list(song_dir(song_id).glob("source.*"))
    return candidates[0] if candidates else None


def find_midi_path(song_id: str) -> Path | None:
    path = song_dir(song_id) / "transcription.mid"
    return path if path.exists() else None


def delete_song(song_id: str) -> bool:
    path = song_dir(song_id)
    if not path.exists():
        return False
    shutil.rmtree(path)
    return True

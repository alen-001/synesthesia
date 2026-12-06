"""Shared note representation for the transcription pipeline.

Mirrors the frontend's Note shape (frontend/src/player/types.ts) and the
notes.json schema in the PRD, so the backend and the client-side M1/M2
logic converge on the same contract.
"""

from __future__ import annotations

from dataclasses import dataclass


@dataclass
class Note:
    pitch: int  # MIDI note number, 21-108
    start: float  # seconds
    end: float  # seconds
    velocity: int  # 0-127
    hand: str | None = None  # "L" | "R" | None


@dataclass
class PedalEvent:
    start: float
    end: float

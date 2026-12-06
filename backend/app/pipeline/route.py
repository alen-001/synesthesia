"""Decides whether a song should go through solo-piano transcription or
the (future, M4) full-band arrangement path, from metadata alone.
"""

from __future__ import annotations

_PIANO_KEYWORDS = [
    "piano",
    "cover",
    "solo",
    "tutorial",
    "sonata",
    "etude",
    "nocturne",
    "prelude",
    "impromptu",
    "waltz",
    "minuet",
    "fugue",
    "fantasia",
    "rhapsody",
    "variations",
]


def guess_mode(title: str) -> str:
    """Returns "piano" or "full" based on keywords in the title/metadata."""
    lowered = title.lower()
    if any(kw in lowered for kw in _PIANO_KEYWORDS):
        return "piano"
    return "full"

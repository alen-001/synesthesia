"""Pure post-processing steps applied to a raw transcription.

Kept separate from transcribe_piano.py (which touches the model and
librosa/audio I/O) so the logic here can be unit tested with plain note
lists and no audio fixtures, per the PRD's testing instructions.
"""

from __future__ import annotations

from dataclasses import replace

import librosa
import numpy as np

from .notes import Note

NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

# Krumhansl-Kessler key profiles: relative weight of each pitch class (0=tonic)
# in a typical major/minor melody, used for key detection by correlation.
_MAJOR_PROFILE = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
_MINOR_PROFILE = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])


def remove_octave_ghosts(notes: list[Note], onset_tolerance_sec: float = 0.03, max_velocity_ratio: float = 0.6) -> list[Note]:
    """Drops a note that is almost certainly a phantom harmonic/sub-harmonic
    rather than something actually played: one sharing an onset with
    another note exactly one or two octaves away, at under
    `max_velocity_ratio` of that other note's velocity.

    This is deliberately conservative, calibrated against two measurements
    rather than guessed:

    - A real transcription with 159 same-onset octave pairs (almost
      certainly genuine arranged octave-doubling - common in "easy piano"
      arrangements - not model confusion) had a velocity ratio of 0.84 or
      higher on every single pair: ordinary musical dynamics.
    - A controlled test - the same clean monophonic melody, re-rendered
      with a non-acoustic-piano timbre (electric piano) that *did* produce
      genuine phantom notes (confirmed against ground truth) - had ratios
      of 0.24-0.51: severely quieter, not just softer, and not always in
      the same direction (the phantom can appear below the real note, not
      only above it, hence checking both directions here).

    0.6 sits in the gap between those two distributions. Don't lower it
    without re-measuring both cases; a value too close to 0.84 would start
    deleting real arranged octaves.
    """
    sorted_notes = sorted(notes, key=lambda n: n.start)
    total = len(sorted_notes)
    dropped: set[int] = set()
    for i in range(total):
        if i in dropped:
            continue
        a = sorted_notes[i]
        for j in range(i + 1, total):
            b = sorted_notes[j]
            if b.start - a.start > onset_tolerance_sec:
                break
            if j in dropped or a.velocity == 0 or b.velocity == 0:
                continue
            interval = abs(a.pitch - b.pitch)
            if abs(interval - 12) > 0.5 and abs(interval - 24) > 0.5:
                continue
            quiet_idx, loud_idx = (i, j) if a.velocity < b.velocity else (j, i)
            quiet, loud = sorted_notes[quiet_idx], sorted_notes[loud_idx]
            if quiet.velocity / loud.velocity < max_velocity_ratio:
                dropped.add(quiet_idx)
    return [note for idx, note in enumerate(sorted_notes) if idx not in dropped]


def filter_notes(notes: list[Note], min_duration_sec: float = 0.03, min_velocity: int | None = None) -> list[Note]:
    """Drops notes shorter than `min_duration_sec` or quieter than `min_velocity`."""
    return [
        n
        for n in notes
        if (n.end - n.start) >= min_duration_sec and (min_velocity is None or n.velocity >= min_velocity)
    ]


def split_hands(notes: list[Note], split_point: int = 60, margin: int = 2) -> list[Note]:
    """Pitch-based hand split with hysteresis, mirroring the frontend's
    splitHands (frontend/src/player/transforms.ts) so a loaded .mid and a
    backend-transcribed song behave the same way in the player.
    """
    sorted_notes = sorted(notes, key=lambda n: n.start)
    last_hand = "R"
    result: list[Note] = []
    for n in sorted_notes:
        if n.pitch >= split_point + margin:
            hand = "R"
        elif n.pitch < split_point - margin:
            hand = "L"
        else:
            hand = last_hand
        last_hand = hand
        result.append(replace(n, hand=hand))
    return result


def detect_key(notes: list[Note]) -> str:
    """Krumhansl-Schmuckler key detection: correlates duration-weighted
    pitch-class histogram against all 24 major/minor key profiles.
    """
    if not notes:
        return "C major"

    weights = np.zeros(12)
    for n in notes:
        weights[n.pitch % 12] += n.end - n.start

    best_key = "C major"
    best_score = -2.0
    for pc in range(12):
        for profile, mode in ((_MAJOR_PROFILE, "major"), (_MINOR_PROFILE, "minor")):
            rotated = np.roll(profile, pc)
            score = np.corrcoef(weights, rotated)[0, 1]
            if np.isnan(score):
                continue
            if score > best_score:
                best_score = score
                best_key = f"{NOTE_NAMES[pc]} {mode}"
    return best_key


def track_beats(audio: np.ndarray, sr: int) -> tuple[float, list[float], list[float]]:
    """Beat and bar grid via librosa. Downbeats assume 4/4 time (every 4th
    beat) - librosa's beat tracker only gives beat positions, not meter.
    """
    tempo, beat_frames = librosa.beat.beat_track(y=audio, sr=sr)
    beat_times = librosa.frames_to_time(beat_frames, sr=sr).tolist()
    downbeats = beat_times[0::4]
    tempo_bpm = float(tempo) if np.isscalar(tempo) else float(tempo[0])
    return tempo_bpm, beat_times, downbeats

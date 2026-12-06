"""Regression test against a known-content fixture: a monophonic melody
spanning low/mid/high registers plus deliberate equal-velocity octave
dyads, rendered with real piano samples (tests/fixtures/ground_truth.wav,
.mid, .json - see scripts that built them, referenced in the PR/commit
that added this test).

This exists because an investigation into a user-reported "doubled notes
in the higher register" bug found the core model handles this fixture
cleanly (see cleanup.remove_octave_ghosts's docstring for the full
story) - this test pins that down so a future model/checkpoint/library
change can't quietly regress it.

Slow: loads the full model and runs real inference. Not part of the fast
pure-logic suite; run explicitly with
`uv run pytest tests/test_transcription_quality.py -v`.
"""

import json
from pathlib import Path

import librosa
import pytest

from app.pipeline.cleanup import remove_octave_ghosts
from app.pipeline.transcribe_piano import PianoTranscriber

FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture(scope="module")
def transcribed_notes(tmp_path_factory):
    transcriber = PianoTranscriber()
    audio, _ = librosa.load(str(FIXTURES / "ground_truth.wav"), sr=transcriber.sample_rate, mono=True)
    midi_out = tmp_path_factory.mktemp("transcribe") / "out.mid"
    notes, _pedal = transcriber.transcribe(audio, str(midi_out))
    return notes


@pytest.fixture(scope="module")
def ground_truth():
    return json.loads((FIXTURES / "ground_truth.json").read_text())


def _match(truth, predicted, tolerance_sec=0.2):
    """Greedy nearest-onset match by pitch. Returns (matched_count, extras)."""
    used = set()
    matched = 0
    for t in sorted(truth, key=lambda n: n["start"]):
        best_idx, best_delta = None, tolerance_sec
        for i, p in enumerate(predicted):
            if i in used or p.pitch != t["pitch"]:
                continue
            delta = abs(p.start - t["start"])
            if delta < best_delta:
                best_idx, best_delta = i, delta
        if best_idx is not None:
            used.add(best_idx)
            matched += 1
    extras = [p for i, p in enumerate(predicted) if i not in used]
    return matched, extras


def test_recovers_nearly_all_notes_with_no_spurious_extras(transcribed_notes, ground_truth):
    matched, extras = _match(ground_truth, transcribed_notes)
    # Not 100%: a note right at t=0 is reliably clipped by segment framing,
    # unrelated to this test's purpose. Anything below that is a regression.
    assert matched >= len(ground_truth) - 1, f"only matched {matched}/{len(ground_truth)}"
    assert extras == [], f"spurious notes the model shouldn't have produced: {extras}"


def _time_window(notes, margin=0.1):
    return min(n["start"] for n in notes) - margin, max(n["end"] for n in notes) + margin


def test_high_register_section_is_clean(transcribed_notes, ground_truth):
    """Specifically the user's complaint: notes in the C6-C7 region.

    Filtered by time window per section (not just pitch range), since the
    D_octave section in between C_high and E_high_slow also plants a
    legitimate pitch-84 note - that one belongs to a different test
    (test_deliberate_octave_dyads_are_both_preserved).
    """
    for section in ("C_high", "E_high_slow"):
        section_truth = [n for n in ground_truth if n["section"] == section]
        start, end = _time_window(section_truth)
        section_predicted = [n for n in transcribed_notes if start <= n.start <= end]
        matched, extras = _match(section_truth, section_predicted)
        assert matched == len(section_truth), f"{section}: only matched {matched}/{len(section_truth)}"
        assert extras == [], f"{section}: spurious notes {extras}"


def test_deliberate_octave_dyads_are_both_preserved(transcribed_notes, ground_truth):
    """Section D plants real equal-velocity octaves - these must survive
    both the model and remove_octave_ghosts, or we'd be deleting real
    content the user actually played.
    """
    dyad_truth = [n for n in ground_truth if n["section"] == "D_octave"]
    matched, _ = _match(dyad_truth, transcribed_notes)
    assert matched == len(dyad_truth)

    cleaned = remove_octave_ghosts(transcribed_notes)
    matched_after_cleanup, _ = _match(dyad_truth, cleaned)
    assert matched_after_cleanup == len(dyad_truth), "remove_octave_ghosts deleted a genuine planted octave"

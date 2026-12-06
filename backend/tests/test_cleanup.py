from app.pipeline.cleanup import detect_key, filter_notes, remove_octave_ghosts, split_hands
from app.pipeline.notes import Note


def note(**kwargs) -> Note:
    defaults = dict(pitch=60, start=0.0, end=1.0, velocity=80, hand=None)
    defaults.update(kwargs)
    return Note(**defaults)


class TestFilterNotes:
    def test_drops_notes_shorter_than_threshold(self):
        notes = [note(start=0, end=0.01), note(start=0, end=1.0)]
        result = filter_notes(notes, min_duration_sec=0.03)
        assert len(result) == 1
        assert result[0].end == 1.0

    def test_drops_quiet_notes_when_threshold_given(self):
        notes = [note(velocity=5), note(velocity=80)]
        result = filter_notes(notes, min_velocity=10)
        assert len(result) == 1
        assert result[0].velocity == 80

    def test_keeps_everything_with_default_thresholds(self):
        notes = [note(start=0, end=0.05, velocity=1)]
        assert filter_notes(notes) == notes


class TestRemoveOctaveGhosts:
    def test_drops_a_drastically_quieter_octave_mate(self):
        # Ratios like this (0.24-0.51) were measured from a real phantom
        # note produced by a non-acoustic-piano timbre in a controlled test.
        notes = [note(pitch=60, start=1.0, velocity=80), note(pitch=72, start=1.0, velocity=25)]
        result = remove_octave_ghosts(notes)
        assert [n.pitch for n in result] == [60]

    def test_ghost_can_be_the_lower_note_too(self):
        notes = [note(pitch=53, start=1.0, velocity=78), note(pitch=41, start=1.0, velocity=26)]
        result = remove_octave_ghosts(notes)
        assert [n.pitch for n in result] == [53]

    def test_keeps_both_notes_at_natural_dynamic_variation(self):
        # Ratios like this (0.84-1.0) were measured across 159 same-onset
        # octave pairs in a real transcription, almost certainly genuine
        # arranged octave-doubling rather than model confusion.
        notes = [note(pitch=60, start=1.0, velocity=90), note(pitch=72, start=1.0, velocity=86)]
        result = remove_octave_ghosts(notes)
        assert {n.pitch for n in result} == {60, 72}

    def test_ignores_a_non_octave_interval_regardless_of_velocity(self):
        notes = [note(pitch=60, start=1.0, velocity=90), note(pitch=65, start=1.0, velocity=20)]
        result = remove_octave_ghosts(notes)
        assert {n.pitch for n in result} == {60, 65}

    def test_ignores_notes_outside_the_onset_tolerance(self):
        notes = [note(pitch=60, start=1.0, velocity=90), note(pitch=72, start=1.5, velocity=20)]
        result = remove_octave_ghosts(notes)
        assert {n.pitch for n in result} == {60, 72}

    def test_handles_a_two_octave_interval(self):
        notes = [note(pitch=48, start=1.0, velocity=85), note(pitch=72, start=1.0, velocity=22)]
        result = remove_octave_ghosts(notes)
        assert [n.pitch for n in result] == [48]


class TestSplitHands:
    def test_clearly_low_and_high_notes(self):
        notes = [note(pitch=40, start=0), note(pitch=80, start=1)]
        result = split_hands(notes, split_point=60, margin=2)
        by_pitch = {n.pitch: n.hand for n in result}
        assert by_pitch[40] == "L"
        assert by_pitch[80] == "R"

    def test_hysteresis_keeps_previous_hand_inside_margin(self):
        notes = [
            note(pitch=40, start=0),  # clearly L
            note(pitch=61, start=1),  # inside margin -> stays L
            note(pitch=65, start=2),  # clearly R
            note(pitch=59, start=3),  # inside margin -> stays R
        ]
        result = split_hands(notes, split_point=60, margin=2)
        assert [n.hand for n in result] == ["L", "L", "R", "R"]

    def test_processes_in_start_time_order_regardless_of_input_order(self):
        notes = [note(pitch=65, start=2), note(pitch=40, start=0), note(pitch=61, start=1)]
        result = split_hands(notes, split_point=60, margin=2)
        by_start = sorted(result, key=lambda n: n.start)
        assert [n.hand for n in by_start] == ["L", "L", "R"]


class TestDetectKey:
    def test_c_major_scale(self):
        pitches = [60, 62, 64, 65, 67, 69, 71, 72]  # C D E F G A B C
        notes = [note(pitch=p, start=i, end=i + 0.9) for i, p in enumerate(pitches)]
        assert detect_key(notes) == "C major"

    def test_a_minor_scale(self):
        pitches = [57, 59, 60, 62, 64, 65, 67, 69]  # A B C D E F G A
        notes = [note(pitch=p, start=i, end=i + 0.9) for i, p in enumerate(pitches)]
        assert detect_key(notes) == "A minor"

    def test_empty_notes_defaults_to_c_major(self):
        assert detect_key([]) == "C major"

    def test_transposed_scale_detects_transposed_key(self):
        # Same major scale shape, transposed up 7 semitones -> G major.
        pitches = [p + 7 for p in [60, 62, 64, 65, 67, 69, 71, 72]]
        notes = [note(pitch=p, start=i, end=i + 0.9) for i, p in enumerate(pitches)]
        assert detect_key(notes) == "G major"

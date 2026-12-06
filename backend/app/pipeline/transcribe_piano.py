"""Wraps ByteDance's piano_transcription_inference model (CRNN note +
sustain-pedal regression) behind a small Transcriber interface, so an
alternative (Basic Pitch, Transkun, PTify) can drop in later without
touching the rest of the pipeline.

Works around two issues found in the upstream package while building
this:

- It downloads its checkpoint via `os.system("wget ...")`, which fails
  silently if `wget` isn't installed (it isn't, by default, on macOS) -
  we fetch it ourselves instead, with retries and a size check.
- Its own Zenodo URL for the checkpoint returned 504s/connection
  failures in testing; a byte-identical mirror on Hugging Face
  (same filename, same size) was reliable, so we try that first.
- Passing device="mps" to PianoTranscription is silently ignored: the
  library only moves the model to the device when `"cuda" in str(device)`.
  We call `.to(device)` ourselves afterward.
"""

from __future__ import annotations

from pathlib import Path
from typing import Callable

import requests

from .notes import Note, PedalEvent

CHECKPOINT_FILENAME = "CRNN_note_F1=0.9677_pedal_F1=0.9186.pth"
CHECKPOINT_DIR = Path.home() / "PianoApp" / "models"
CHECKPOINT_PATH = CHECKPOINT_DIR / CHECKPOINT_FILENAME
CHECKPOINT_SIZE_BYTES = 171_966_578  # guards against partial/corrupt downloads

CHECKPOINT_URLS = [
    "https://huggingface.co/asigalov61/bytedance_piano_transcription/resolve/main/CRNN_note_F1%3D0.9677_pedal_F1%3D0.9186.pth",
    "https://zenodo.org/record/4034264/files/CRNN_note_F1%3D0.9677_pedal_F1%3D0.9186.pth?download=1",
]

ProgressCallback = Callable[[float], None]  # called with 0.0-1.0


def ensure_checkpoint(on_progress: ProgressCallback | None = None) -> Path:
    """Downloads the model checkpoint if it isn't already cached locally."""
    if CHECKPOINT_PATH.exists() and CHECKPOINT_PATH.stat().st_size >= CHECKPOINT_SIZE_BYTES * 0.99:
        return CHECKPOINT_PATH

    CHECKPOINT_DIR.mkdir(parents=True, exist_ok=True)
    last_error: Exception | None = None
    for url in CHECKPOINT_URLS:
        try:
            _download(url, CHECKPOINT_PATH, on_progress)
            return CHECKPOINT_PATH
        except Exception as e:  # noqa: BLE001 - fall through to the next mirror
            last_error = e
            continue
    raise RuntimeError(f"Could not download the piano transcription checkpoint from any mirror: {last_error}")


def _download(url: str, dest: Path, on_progress: ProgressCallback | None) -> None:
    tmp_path = dest.with_suffix(".part")
    with requests.get(url, stream=True, timeout=30) as r:
        r.raise_for_status()
        total = int(r.headers.get("content-length", 0))
        downloaded = 0
        with open(tmp_path, "wb") as f:
            for chunk in r.iter_content(chunk_size=1024 * 1024):
                f.write(chunk)
                downloaded += len(chunk)
                if on_progress and total:
                    on_progress(downloaded / total)
    if tmp_path.stat().st_size < CHECKPOINT_SIZE_BYTES * 0.99:
        tmp_path.unlink(missing_ok=True)
        raise RuntimeError(f"Downloaded file from {url} looks truncated")
    tmp_path.rename(dest)


class PianoTranscriber:
    """Transcribes solo piano audio (mono, 16kHz - see `sample_rate`) to
    notes and sustain-pedal events.

    Defaults to CPU: measured on this machine, a 75s clip transcribed at
    1.54x realtime on CPU vs 1.28x realtime on MPS - this model's
    recurrent layers apparently don't benefit from Apple's MPS backend
    the way convolutional models do. Pass device="mps" to override.
    """

    def __init__(self, device: str = "cpu", on_progress: ProgressCallback | None = None):
        # Imported lazily: pulls in torch and the model, slow and only
        # needed once a transcription actually starts.
        from piano_transcription_inference import PianoTranscription
        from piano_transcription_inference import sample_rate as model_sample_rate

        self.sample_rate = model_sample_rate
        checkpoint_path = ensure_checkpoint(on_progress)
        self._transcriptor = PianoTranscription(device=device, checkpoint_path=str(checkpoint_path))
        self._transcriptor.model.to(device)
        self.device = device

    def transcribe(self, audio, midi_out_path: str) -> tuple[list[Note], list[PedalEvent]]:
        """`audio` must be mono float samples at `self.sample_rate`."""
        result = self._transcriptor.transcribe(audio, midi_out_path)
        notes = [
            Note(
                pitch=int(e["midi_note"]),
                start=float(e["onset_time"]),
                end=float(e["offset_time"]),
                velocity=int(e["velocity"]),
            )
            for e in result["est_note_events"]
        ]
        pedal = [PedalEvent(start=float(e["onset_time"]), end=float(e["offset_time"])) for e in result["est_pedal_events"]]
        return notes, pedal

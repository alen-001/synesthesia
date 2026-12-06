"""Gets audio onto disk, from a YouTube URL, a YouTube search, or an
uploaded file - the three import paths in the PRD (a .mid upload skips
this module entirely and goes straight to the player).
"""

from __future__ import annotations

import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import yt_dlp

ProgressCallback = Callable[[float], None]  # 0.0-1.0


@dataclass
class SearchResult:
    video_id: str
    title: str
    channel: str
    duration_sec: float
    thumbnail: str | None
    url: str


@dataclass
class FetchedAudio:
    source_path: Path  # original-quality audio, kept for playback
    title: str
    channel: str | None
    duration_sec: float
    thumbnail: str | None
    source_url: str


def search_youtube(query: str, n: int = 5) -> list[SearchResult]:
    """Top `n` YouTube results for `query`, without downloading anything."""
    opts = {"quiet": True, "no_warnings": True, "extract_flat": "in_playlist", "skip_download": True}
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(f"ytsearch{n}:{query}", download=False)

    results = []
    for entry in info.get("entries", []):
        if not entry:
            continue
        results.append(
            SearchResult(
                video_id=entry.get("id", ""),
                title=entry.get("title", "Untitled"),
                channel=entry.get("channel") or entry.get("uploader") or "Unknown",
                duration_sec=float(entry.get("duration") or 0),
                thumbnail=_best_thumbnail(entry),
                url=entry.get("url") or f"https://www.youtube.com/watch?v={entry.get('id', '')}",
            )
        )
    return results


def _best_thumbnail(entry: dict) -> str | None:
    """Flat search entries carry a `thumbnails` list (roughly ascending
    resolution), not a single `thumbnail` string.
    """
    thumbnails = entry.get("thumbnails") or []
    if thumbnails:
        return thumbnails[-1].get("url")
    return entry.get("thumbnail")


def fetch_youtube_audio(url: str, dest_dir: Path, on_progress: ProgressCallback | None = None) -> FetchedAudio:
    """Downloads and extracts audio from a YouTube URL into `dest_dir`."""
    dest_dir.mkdir(parents=True, exist_ok=True)

    def hook(d: dict) -> None:
        if not on_progress or d.get("status") != "downloading":
            return
        total = d.get("total_bytes") or d.get("total_bytes_estimate")
        if total:
            on_progress(d.get("downloaded_bytes", 0) / total)

    opts = {
        "quiet": True,
        "no_warnings": True,
        "format": "bestaudio/best",
        "outtmpl": str(dest_dir / "source.%(ext)s"),
        "postprocessors": [{"key": "FFmpegExtractAudio", "preferredcodec": "wav"}],
        "progress_hooks": [hook],
    }
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(url, download=True)

    source_path = dest_dir / "source.wav"
    if not source_path.exists():
        # yt-dlp names the post-processed file using the original title in
        # some edge cases; fall back to whatever .wav landed in dest_dir.
        candidates = list(dest_dir.glob("source*.wav"))
        if candidates:
            source_path = candidates[0]

    return FetchedAudio(
        source_path=source_path,
        title=info.get("title", "Untitled"),
        channel=info.get("channel") or info.get("uploader"),
        duration_sec=float(info.get("duration") or 0),
        thumbnail=info.get("thumbnail"),
        source_url=url,
    )


def save_uploaded_file(data: bytes, filename: str, dest_dir: Path) -> Path:
    """Copies an uploaded audio file into the song's library directory."""
    dest_dir.mkdir(parents=True, exist_ok=True)
    ext = Path(filename).suffix or ".bin"
    dest_path = dest_dir / f"source{ext}"
    dest_path.write_bytes(data)
    return dest_path


def convert_for_model(src_path: Path, dest_path: Path, sample_rate: int) -> None:
    """ffmpeg: downmix to mono and resample for the transcription model,
    independent of `src_path`'s format/rate so the original is kept
    untouched for playback.
    """
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(src_path),
            "-ac",
            "1",
            "-ar",
            str(sample_rate),
            str(dest_path),
        ],
        check=True,
        capture_output=True,
    )


def ffmpeg_available() -> bool:
    return shutil.which("ffmpeg") is not None

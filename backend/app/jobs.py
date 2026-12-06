"""Background job tracking for imports, with progress streamed over SSE.

A job's pipeline function runs in a worker thread (FastAPI's
BackgroundTasks runs sync functions via a thread pool), so progress
updates have to cross back into the event loop thread safely - hence
`call_soon_threadsafe` rather than touching the asyncio.Queue directly.
"""

from __future__ import annotations

import asyncio
import uuid
from dataclasses import asdict, dataclass


@dataclass
class JobEvent:
    stage: str
    percent: float
    done: bool = False
    error: str | None = None
    song_id: str | None = None


class Job:
    def __init__(self, job_id: str, loop: asyncio.AbstractEventLoop):
        self.id = job_id
        self._loop = loop
        self.queue: asyncio.Queue[JobEvent] = asyncio.Queue()
        # Lets a client that connects (or reconnects, e.g. after a page
        # reload mid-import) after the terminal event was already consumed
        # by a now-dead connection still learn how the job ended.
        self.last_event: JobEvent | None = None

    def _emit(self, event: JobEvent) -> None:
        self.last_event = event
        self._loop.call_soon_threadsafe(self.queue.put_nowait, event)

    def update(self, stage: str, percent: float) -> None:
        self._emit(JobEvent(stage=stage, percent=percent))

    def finish(self, song_id: str) -> None:
        self._emit(JobEvent(stage="done", percent=1.0, done=True, song_id=song_id))

    def fail(self, error: str) -> None:
        self._emit(JobEvent(stage="error", percent=0.0, done=True, error=error))


class JobManager:
    def __init__(self):
        self._jobs: dict[str, Job] = {}

    def create(self) -> Job:
        job = Job(uuid.uuid4().hex[:12], asyncio.get_running_loop())
        self._jobs[job.id] = job
        return job

    def get(self, job_id: str) -> Job | None:
        return self._jobs.get(job_id)


jobs = JobManager()


def event_to_sse(event: JobEvent) -> str:
    import json

    return f"data: {json.dumps(asdict(event))}\n\n"

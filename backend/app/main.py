from dataclasses import asdict
from typing import Optional

from fastapi import BackgroundTasks, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel

from app import library
from app.device import best_device
from app.jobs import event_to_sse, jobs
from app.pipeline import fetch
from app.pipeline.import_pipeline import run_import

app = FastAPI(title="Piano Learning App backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health():
    return {"status": "ok", "device": best_device()}


class SearchRequest(BaseModel):
    query: str
    n: int = 5


@app.post("/api/search")
def search(req: SearchRequest):
    results = fetch.search_youtube(req.query, req.n)
    return [asdict(r) for r in results]


@app.post("/api/import")
async def import_song(
    background_tasks: BackgroundTasks,
    url: Optional[str] = Form(None),
    mode: Optional[str] = Form(None),
    file: Optional[UploadFile] = File(None),
):
    if not url and not file:
        raise HTTPException(400, "Provide either a url or a file")

    song_id = library.new_song_id()
    job = jobs.create()

    uploaded_bytes = await file.read() if file else None
    uploaded_filename = file.filename if file else None

    background_tasks.add_task(
        run_import,
        job,
        song_id,
        url=url,
        uploaded_bytes=uploaded_bytes,
        uploaded_filename=uploaded_filename,
        mode_override=mode,
    )
    return {"jobId": job.id, "songId": song_id}


@app.get("/api/jobs/{job_id}/events")
async def job_events(job_id: str):
    job = jobs.get(job_id)
    if not job:
        raise HTTPException(404, "Unknown job")

    async def stream():
        # Replay the last known event first: if this is a reconnect after
        # the job already finished, the terminal event may have already
        # been consumed (and the queue drained) by a now-dead connection.
        if job.last_event:
            yield event_to_sse(job.last_event)
            if job.last_event.done:
                return
        while True:
            event = await job.queue.get()
            yield event_to_sse(event)
            if event.done:
                break

    return StreamingResponse(stream(), media_type="text/event-stream")


@app.get("/api/songs")
def list_songs():
    return library.list_songs()


@app.get("/api/songs/{song_id}")
def get_song(song_id: str):
    meta = library.read_meta(song_id)
    notes_doc = library.read_notes(song_id)
    if not meta or not notes_doc:
        raise HTTPException(404, "Unknown song")
    return {**notes_doc, "meta": meta}


@app.get("/api/songs/{song_id}/audio")
def get_song_audio(song_id: str):
    path = library.find_audio_path(song_id)
    if not path:
        raise HTTPException(404, "No source audio for this song")
    return FileResponse(path)


@app.get("/api/songs/{song_id}/midi")
def get_song_midi(song_id: str):
    path = library.find_midi_path(song_id)
    if not path:
        raise HTTPException(404, "No MIDI for this song")
    return FileResponse(path, filename=f"{song_id}.mid")


class NoteEdit(BaseModel):
    pitch: int
    start: float
    end: float
    velocity: int
    hand: Optional[str] = None


class PatchSongRequest(BaseModel):
    title: Optional[str] = None
    notes: Optional[list[NoteEdit]] = None


@app.patch("/api/songs/{song_id}")
def patch_song(song_id: str, req: PatchSongRequest):
    meta = library.read_meta(song_id)
    if not meta:
        raise HTTPException(404, "Unknown song")
    if req.title is not None:
        meta["title"] = req.title
        library.write_meta(song_id, meta)

    if req.notes is not None:
        notes_doc = library.read_notes(song_id)
        if not notes_doc:
            raise HTTPException(404, "No notes.json for this song")
        notes_doc["notes"] = [n.model_dump() for n in req.notes]
        notes_doc["durationSec"] = max((n.end for n in req.notes), default=notes_doc["durationSec"])
        library.write_notes(song_id, notes_doc)
        meta["durationSec"] = notes_doc["durationSec"]
        library.write_meta(song_id, meta)

    return meta


@app.delete("/api/songs/{song_id}")
def delete_song(song_id: str):
    if not library.delete_song(song_id):
        raise HTTPException(404, "Unknown song")
    return {"status": "deleted"}

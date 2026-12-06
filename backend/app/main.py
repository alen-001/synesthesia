from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.device import best_device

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

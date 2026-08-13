"""
Simple in-memory store for rasterized PDF pages.

Why this exists:
The frontend uploads a PDF -> we rasterize a page -> send the image back
for display. Later, the frontend sends back crop coordinates (not image
bytes). To crop, we need the original rasterized page still available
server-side. Since we never write to disk, we keep it here in RAM,
keyed by a page_id, with a short expiry so memory doesn't grow forever.

This is fine for local/dev use and low concurrency. For production with
multiple workers/processes, swap this for Redis (same get/set/delete
interface) so all workers share the same store.
"""

import time
import uuid
from threading import Lock

import numpy as np

# page_id -> {"image": np.ndarray (BGR), "created_at": float}
_store: dict[str, dict] = {}
_lock = Lock()

TTL_SECONDS = 15 * 60  # drop pages after 15 min of inactivity


def _purge_expired() -> None:
    now = time.time()
    expired = [pid for pid, v in _store.items() if now - v["created_at"] > TTL_SECONDS]
    for pid in expired:
        _store.pop(pid, None)


def store_page(image: np.ndarray) -> str:
    """Store a rasterized page image, return a page_id to reference it later."""
    with _lock:
        _purge_expired()
        page_id = uuid.uuid4().hex
        _store[page_id] = {"image": image, "created_at": time.time()}
        return page_id


def get_page(page_id: str) -> np.ndarray | None:
    with _lock:
        entry = _store.get(page_id)
        return entry["image"] if entry else None


def delete_page(page_id: str) -> None:
    with _lock:
        _store.pop(page_id, None)

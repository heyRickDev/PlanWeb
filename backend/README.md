# PDF Crop -> Gemini Extraction API

## Setup

```
python -m venv .venv
.venv\Scripts\activate       (Windows)
pip install -r requirements.txt
```

Copy `.env.example` to `.env` and put your real Gemini API key in it:
```
copy .env.example .env
```

## Run

Activate the venv first (packages are installed there, not in the system
Python - running `uvicorn` without it gives `No module named uvicorn`):

```
.venv\Scripts\activate
uvicorn main:app --reload --port 8000
```

Or run it directly without activating:

```
.venv\Scripts\python -m uvicorn main:app --reload --port 8000
```

## Test without a frontend

Open http://localhost:8000/docs - FastAPI auto-generates an interactive
UI. Use it to:

1. `POST /upload` - upload a PDF, get back `page_id`, `width`, `height`,
   and `image_base64` (paste that into an online base64-to-image viewer
   to confirm it rendered correctly).
2. `POST /extract` - paste in the `page_id` from step 1, plus x/y/width/
   height crop coordinates (in the same pixel space as the returned
   image), and see the Gemini result.

## Notes

- Nothing is ever written to disk. The rasterized page lives in an
  in-memory cache (`cache.py`) for 15 minutes, keyed by `page_id`.
- Crop coordinates you send to `/extract` must be in the same pixel
  space as the image returned from `/upload` (i.e. the DPI-rendered
  page, not whatever size React displays it at on screen - you'll need
  to scale coordinates back up on the frontend if the image is shown
  smaller than its actual pixel size).
- `app/cache.py` is in-process memory only. Fine for one `uvicorn`
  worker locally. If you later deploy with multiple workers, swap it
  for Redis - same 3 functions (`store_page`, `get_page`, `delete_page`).

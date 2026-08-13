# PDF Extractor — Full Project Documentation

> Structural engineering PDF OCR extractor: upload a PDF page, select a region, and extract reinforcement bar schedules using Google Gemini AI.

---

## Table of Contents

- [Project Overview](#project-overview)
- [Repository Structure](#repository-structure)
- [Backend](#backend)
  - [Tech Stack](#backend-tech-stack)
  - [Configuration](#backend-configuration)
  - [Endpoints](#endpoints)
  - [PDF Rasterization Pipeline](#pdf-rasterization-pipeline)
  - [In-Memory Cache](#in-memory-cache)
  - [Gemini Client](#gemini-client)
  - [Coordinate System](#coordinate-system)
  - [Error Handling](#backend-error-handling)
  - [Running the Backend](#running-the-backend)
- [Frontend](#frontend)
  - [Tech Stack](#frontend-tech-stack)
  - [Configuration](#frontend-configuration)
  - [TypeScript Types](#typescript-types)
  - [API Service Layer](#api-service-layer)
  - [Components](#components)
    - [App](#app-root-component)
    - [FileUpload](#fileupload)
    - [PageViewer](#pageviewer)
    - [ExtractedData](#extracteddata)
  - [CSS Theming](#css-theming)
  - [Data Flow](#data-flow)
  - [Running the Frontend](#running-the-frontend)
- [Development Workflow](#development-workflow)
- [Known Issues](#known-issues)

---

## Project Overview

**Purpose:** Extract reinforcement bar schedules from structural engineering PDF drawings.

**How it works:**

1. User uploads a PDF to the backend
2. Backend rasterizes the requested page into a high-resolution PNG
3. Frontend displays the image with zoom and crop capabilities
4. User draws a selection rectangle over a rebar schedule table
5. Backend crops the region server-side and sends it to Google Gemini AI
6. Gemini returns structured data (bar marks, quantities, dimensions, positions)
7. Frontend displays the data in an editable table alongside the cropped image
8. User can click on entries to center the crosshair position on the crop canvas for visual verification

---

## Repository Structure

```
pdfExtractorWeb/
├── DOCUMENTATION.md              # This file
├── backend/
│   ├── main.py                   # FastAPI app, routes, CORS
│   ├── pdf_utils.py              # PDF → numpy (PyMuPDF + OpenCV)
│   ├── cache.py                  # In-memory page cache (TTL 15 min)
│   ├── gemini_client.py          # Gemini API client with retry + model fallback
│   ├── requirements.txt          # Python dependencies
│   ├── .env.example              # GEMINI_API_KEY template
│   └── README.md                 # Setup instructions
└── frontend/
    ├── index.html                # Vite entry point
    ├── package.json              # Dependencies and scripts
    ├── vite.config.ts            # Vite config + /api proxy
    ├── tsconfig.json             # Project TS references
    ├── tsconfig.app.json         # App TS config
    ├── tsconfig.node.json        # Node TS config
    ├── public/                   # Static assets (favicon, icons)
    └── src/
        ├── main.tsx              # React root
        ├── index.css             # CSS variables, reset, light/dark mode
        ├── App.tsx               # Root component: state orchestration
        ├── App.css               # App layout styles
        ├── types/
        │   └── index.ts          # Shared interfaces
        ├── services/
        │   └── api.ts            # API fetch wrappers
        ├── components/
        │   ├── FileUpload.tsx    # Drag-and-drop PDF upload
        │   ├── FileUpload.css
        │   ├── PageViewer.tsx    # Zoomable PDF viewer + drag crop
        │   ├── PageViewer.css
        │   ├── ExtractedData.tsx # Modal: crop canvas + editable entry table
        │   └── ExtractedData.css
        └── assets/               # Vite boilerplate images
```

---

# Backend

## Backend Tech Stack

- **Framework:** FastAPI 0.115.0
- **Server:** Uvicorn 0.30.6
- **PDF Rendering:** PyMuPDF (fitz) 1.24.10
- **Image Processing:** OpenCV (headless) 4.10.0
- **AI Client:** Google Gemini (`google-genai` 1.35.0)
- **Python:** 3.14+

## Backend Configuration

| Setting | Value | Source |
|---------|-------|--------|
| App title | `"PDF Crop -> Gemini Extraction API"` | `main.py` |
| Port | `8000` | README |
| CORS origins | `["*"]` | `main.py` (open for dev — tighten before deploy) |
| CORS methods | `["*"]` | `main.py` |
| CORS headers | `["*"]` | `main.py` |
| Cache TTL | 900 seconds (15 min) | `cache.py:26` |
| Gemini API key | Hardcoded (see [Known Issues](#known-issues)) | `gemini_client.py:21` |

### Environment Variables

Expected via `.env` file (but currently unused — key is hardcoded):

| Variable | Required | Description |
|----------|----------|-------------|
| `GEMINI_API_KEY` | Yes | Google Gemini API key |

## Endpoints

### `POST /upload` — Upload PDF and rasterize page

**Request** (multipart/form-data):

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `file` | `UploadFile` | — | PDF file (validated by `.pdf` extension) |
| `page_number` | `int` | `0` | 0-indexed page to render |
| `dpi` | `int` | `400` | Rendering resolution |

**Response `200`:**

```json
{
  "page_id": "a1b2c3d4e5f6...",
  "page_count": 5,
  "width": 3300,
  "height": 2550,
  "image_base64": "iVBORw0KGgo..."
}
```

**Errors:** `400` — invalid file or PDF failure.

### `POST /extract` — Crop region and extract via Gemini

**Request** (JSON body):

```json
{
  "page_id": "a1b2c3d4e5f6...",
  "x": 100,
  "y": 200,
  "width": 500,
  "height": 300
}
```

Coordinates must be in the **same pixel space** as the rasterized page (DPI-scaled, not screen-scaled — see [Coordinate System](#coordinate-system-1)).

**Response `200`:**

```json
{
  "model_used": "gemini-3.6-flash",
  "raw": "V113\nN1 2 16 612 30+582 DOBRA 118 204\n...",
  "blocks": [
    {
      "name": "V113",
      "entries": [
        {
          "number": "N1",
          "quantity": "2",
          "diameter": "16",
          "length": "612",
          "dimensions": "30+582",
          "shape": "DOBRA",
          "x": 118,
          "y": 204
        }
      ]
    }
  ]
}
```

- `x`/`y` in entries are **normalized 0–1000** relative to the cropped image (not the full page)
- `shape` is one of: `RETA` (straight), `DOBRA` (bent), `ESTRIBO` (stirrup), or `null`

**Errors:** `404` — page_id expired/not found. `502` — Gemini extraction failed.

### `GET /health` — Liveness check

```json
{ "status": "ok" }
```

## PDF Rasterization Pipeline

```
PDF bytes → PyMuPDF (fitz) → pixmap → numpy (RGB) → OpenCV (BGR)
```

1. **Open:** `fitz.open(stream=pdf_bytes, filetype="pdf")` — purely in-memory
2. **Zoom:** `zoom = dpi / 72` (PDF base = 72 DPI; at 400 DPI, zoom ≈ 5.56×)
3. **Render:** `page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)`
4. **Convert to numpy:** RGB array of shape `(height, width, 3)`
5. **Convert to BGR:** `cv2.cvtColor(img, cv2.COLOR_RGB2BGR)` (OpenCV native format)

The rasterized image dimensions at default 400 DPI for A4 (210×297mm): ≈3300×2550 px.

### Crop Function

`crop_image(image, x, y, width, height)` — bounds-clamped numpy slicing:

```
image[y:y2, x:x2]
```

Coordinates are clamped to valid image dimensions, preventing off-by-one crashes.

### Image Encoding

`encode_png(image)` → `cv2.imencode(".png", image)` → PNG bytes (in-memory, no temp files).

## In-Memory Cache

**Architecture:** In-process Python `dict` protected by `threading.Lock`.

| Operation | Description |
|-----------|-------------|
| `store_page(image)` | Generates UUID, stores `{image, created_at}`, returns 32-char hex `page_id` |
| `get_page(page_id)` | Returns BGR numpy array or `None` |
| `delete_page(page_id)` | Removes entry from dict |
| `_purge_expired()` | Removes entries older than `TTL_SECONDS` (900s). Called on `store_page`. |

### Limitations

- **Single-process only:** Multiple Uvicorn workers would each have their own cache, causing cross-worker page_id misses.
- **Redis not implemented:** Interface supports swapping to Redis but no implementation exists.
- **Expiry not lazy-checked:** `get_page` does not check TTL; stale data may be returned if `store_page` is never called again.

## Gemini Client

### System Prompt

A comprehensive 430+ line prompt that instructs Gemini to act as a **strict OCR engine** for extracting reinforcement bar schedules. Key sections:

- **Reading Rules:** Read horizontal AND vertical text, detect block names (e.g. V1033, V108)
- **Quantity Summing Rule:** Same bar marks (same diameter/length/dimensions) within a block are merged, quantities summed
- **Bar Shape Rules:** Straight (`RETA`), bent (`DOBRA`), stirrup (`ESTRIBO`) with partial dimensions
- **Coordinate Anchoring:** Anchor to text description (not the graphical bar shape)
- **Output Format:** Fixed column order with space separation

### Model Fallback Chain

```python
MODEL_FALLBACK_CHAIN = [
    "gemini-3.6-flash",          # Tried first
    "gemini-3.1-flash-lite",     # Fallback 1
    "gemini-2.5-flash-lite",     # Fallback 2
    "gemini-2.5-pro",            # Fallback 3
    "gemini-2.5-flash",          # Fallback 4
    "gemini-3.5-flash-lite",     # Fallback 5
]
```

### Retry Logic

- Per model: up to 3 attempts with exponential backoff (1.5s, 3.0s, 6.0s)
- On model exhaustion: logs warning, moves to next model
- If ALL models fail: raises `RuntimeError("All models failed. Last error: ...")`

### Response Parsing

The raw Gemini text is parsed line-by-line:

1. Strip markdown code fences
2. Lines matching `TOKEN TOKEN TOKEN TOKEN ... X Y` pattern → entry rows
3. Lines that don't match → block (section) names
4. Shape keywords (`RETA`, `DOBRA`, `ESTRIBO`) detected within tokens
5. Partial dimensions between length and shape are joined with `+`

## Coordinate System

### Backend (API coordinate space)

- `/upload` returns the page at a specific DPI (e.g. 400 DPI → 3300×2550 px)
- `/extract` expects crop `x, y, width, height` in that same DPI-scaled pixel space
- The crop is applied server-side using OpenCV slicing

### Gemini (entry-level coordinates)

- **Normalized 0–1000** on both axes
- `(0,0)` = top-left of the **cropped image**
- `(1000,1000)` = bottom-right of the cropped image
- Gemini only sees the cropped image — it has no knowledge of the full page

### Conversion (frontend)

```
display_pixel_x = (gemini_x / 1000) * crop_width * zoom
display_pixel_y = (gemini_y / 1000) * crop_height * zoom
```

## Backend Error Handling

| Scenario | Status | Detail |
|----------|--------|--------|
| Upload non-PDF file | `400` | `"File must be a PDF"` |
| PDF processing failure | `400` | `"Failed to process PDF: {e}"` |
| Extract with invalid page_id | `404` | `"page_id not found or expired"` |
| Gemini API failure | `502` | `"Gemini extraction failed: {e}"` |
| All models exhausted | `500` | `"All models failed. Last error: {e}"` |

## Running the Backend

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate    # Windows
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

API docs available at `http://localhost:8000/docs` (Swagger UI).

---

# Frontend

## Frontend Tech Stack

- **Framework:** React 19 + TypeScript 6
- **Build Tool:** Vite 8
- **Linting:** Oxlint
- **CSS:** Plain CSS with CSS custom properties (no framework)
- **State Management:** React `useState` / `useRef` / `useCallback` / `useEffect` (no external library)

## Frontend Configuration

### Vite Config (`vite.config.ts`)

```ts
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
})
```

All requests to `/api/*` are forwarded to the backend, with the `/api` prefix stripped:
- `/api/upload` → `http://localhost:8000/upload`
- `/api/extract` → `http://localhost:8000/extract`

### TypeScript Config

| File | Target | Includes | Notes |
|------|--------|----------|-------|
| `tsconfig.app.json` | `ES2023` + `DOM` | `src/` | Strict-like flags |
| `tsconfig.node.json` | `ES2023` | `vite.config.ts` | Node types |

## TypeScript Types

Defined in `src/types/index.ts`:

```ts
interface UploadResponse {
  page_id: string;
  page_count: number;
  width: number;
  height: number;
  image_base64: string;
}

interface ExtractRequest {
  page_id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface ExtractedEntry {
  number: string;
  quantity: string;
  diameter: string;
  length: string;
  dimensions: string;
  shape: string;
  x: number;
  y: number;
}

interface ExtractedBlock {
  name: string;
  entries: ExtractedEntry[];
}

interface ExtractResponse {
  model_used: string;
  blocks: ExtractedBlock[];
  raw: string;
}
```

Additionally, local interfaces are defined in components:

| Component | Interface | Fields |
|-----------|-----------|--------|
| `App.tsx` | `CropRegion` | `x, y, width, height` |
| `ExtractedData.tsx` | `CropRegion` | `x, y, width, height` |
| `ExtractedData.tsx` | `Selected` | `blockIdx, entryIdx` |
| `PageViewer.tsx` | `Rect` | `x, y, w, h` |

## API Service Layer

**File:** `src/services/api.ts`

| Function | Endpoint | Method | Body | Returns |
|----------|----------|--------|------|---------|
| `uploadPdf(file, pageNumber, dpi)` | `/api/upload` | POST | FormData | `UploadResponse` |
| `extractRegion(request)` | `/api/extract` | POST | JSON | `ExtractResponse` |

Both functions throw `Error` with status text on non-OK responses.

## Components

### App (Root Component)

**File:** `src/App.tsx`

**State:**

| Variable | Type | Purpose |
|----------|------|---------|
| `page` | `UploadResponse \| null` | Uploaded PDF page data |
| `result` | `ExtractResponse \| null` | Gemini extraction result |
| `crop` | `CropRegion \| null` | Crop coordinates used for the extract |
| `uploading` | `boolean` | Loading during upload |
| `extracting` | `boolean` | Loading during extraction |
| `error` | `string \| null` | Error display |

**Flow logic:**

```
!page          → FileUpload component
page           → PageViewer component
result && crop → ExtractedData modal (floating over PageViewer)
error          → Error banner
```

**Handlers:**
- `handleUpload(file)` — calls `uploadPdf()`, stores `page`
- `handleExtract(x, y, w, h)` — calls `extractRegion()`, stores `crop` + `result`
- Reset button clears all state → returns to upload screen
- Modal close clears `result` + `crop` (page stays loaded)

### FileUpload

**File:** `src/components/FileUpload.tsx`

**Props:** `onUpload(file: File)`, `loading: boolean`

**Behavior:**
- Click to select `.pdf` file via hidden `<input>`
- Drag-and-drop zone with visual feedback (`dragging` state)
- Validates MIME type is `application/pdf`
- Shows "Uploading..." text when `loading` is true

### PageViewer

**File:** `src/components/PageViewer.tsx`

**Props:** `page: UploadResponse`, `onExtract(x, y, w, h)`, `extracting: boolean`

**State:** `zoom` (1–5), `baseSize` (image layout dimensions on first load), `rect` (current drag rectangle), `dragStart` (mouse-down position)

**Features:**

| Feature | Implementation |
|---------|---------------|
| Zoom | Ctrl+scroll wheel, `−`/`+`/`Reset` buttons |
| Zoom range | 1× to 5× in 0.5× steps |
| Image sizing | `baseSize.w * zoom` × `baseSize.h * zoom` CSS dimensions |
| Drag-to-crop | Mousedown → drag overlay → mouseup (window-level listeners) |
| Selection overlay | Absolute `<div>` with purple dashed border + semi-transparent fill |
| Extract button | Appears when selection width > 2px |
| Coordinate conversion | `dpiX = rect.x * (page.width / (baseSize.w * zoom))` |
| Scroll viewport | `overflow: auto` for panning when zoomed |

**Coordinate mapping for API:**
```
scaleX = page.width / (baseSize.w * zoom)
scaleY = page.height / (baseSize.h * zoom)
api_x = Math.round(rect.x * scaleX)
api_y = Math.round(rect.y * scaleY)
```

### ExtractedData

**File:** `src/components/ExtractedData.tsx`

**Props:** `data: ExtractResponse`, `imageBase64: string`, `crop: CropRegion`, `onClose: () => void`

**State:** `zoom` (0.5–5), `blocks` (mutable clone for editing), `selected` (currently active entry), `pos` (modal position), `dragging` (modal drag)

**Two-panel layout:**

```
┌──────────────────────────────────────────────────┐
│  Extracted Data                           [×]    │  ← draggable header
├───────────────────────┬──────────────────────────┤
│                       │  Elemento │ Posição       │
│  [Crop Canvas]        │  ──────── │ ────────      │
│  (zoomable,           │  V113     │ N1            │
│   scrollable)         │  V113     │ N2            │
│                       │  V115     │ N1            │
│  - 50% +             │  ...      │ ...           │
│                       ├──────────────────────────┤
│                       │  V113 – N1               │
│                       │  Quantidade  │ Bitola     │
│                       │  [____]      │ [____]     │
│                       │  Comprimento │ Parciais   │
│                       │  [____]      │ [____]     │
│                       │  Forma                     │
│                       │  [____]                    │
└───────────────────────┴──────────────────────────┘
```

**Left panel — Crop Canvas:**
- Crops the full-page image server-side coordinates → canvas using `ctx.drawImage(source, crop.x, crop.y, crop.w, crop.h, 0, 0, canvasW, canvasH)`
- Canvas dimensions = `crop.width × zoom` × `crop.height × zoom`
- Zoom: Ctrl+scroll, `−`/`+` buttons (0.5×–5×, 0.5× steps)
- Scrollable viewport for panning when zoomed in

**Right panel — Data:**
- **Entry table:** Compact 2-column scrollable table (Elemento + Posição). Clicking a row selects it.
- **Canvas centering on click:** Converts normalized Gemini coordinates to canvas pixel space:
  ```
  canvasX = (entry.x / 1000) * crop.width * zoom
  canvasY = (entry.y / 1000) * crop.height * zoom
  ```
  Then scrolls the viewport to center on `(canvasX, canvasY)` with smooth scrolling.
- **Detail panel:** Shows when an entry is selected. 2×2 grid + full-width of editable `<input>` fields for: Quantidade, Bitola, Comprimento, Parciais, Forma.
- Edits are local-only (mutable `blocks` state, never sent back to backend).

**Modal drag:** Pointer events on the header bar — `pointerdown` captures offset, window-level `pointermove`/`pointerup` tracks position.

**Initial position:** Auto-positions at top-right of viewport (`window.innerWidth - modalWidth - 20, 40`).

## CSS Theming

### CSS Custom Properties (`index.css`)

| Variable | Light | Dark | Usage |
|----------|-------|------|-------|
| `--text` | `#6b6375` | `#9ca3af` | Body text |
| `--text-h` | `#08060d` | `#f3f4f6` | Headings, high-contrast |
| `--bg` | `#fff` | `#16171d` | Background |
| `--border` | `#e5e4e7` | `#2e303a` | Borders |
| `--code-bg` | `#f4f3ec` | `#1f2028` | Table headers, code blocks |
| `--accent` | `#aa3bff` | `#c084fc` | Interactive elements (purple) |
| `--accent-bg` | `rgba(170,59,255,0.1)` | `rgba(192,132,252,0.15)` | Hover/active backgrounds |

- **Dark mode:** Activated via `@media (prefers-color-scheme: dark)`
- **Font:** `system-ui` stack for sans-serif, `ui-monospace, Consolas` for monospace
- **Global:** `box-sizing: border-box` on all elements

### Component Styles

| Component | Key Styles |
|-----------|------------|
| `FileUpload` | Dashed border, accent highlight on drag hover |
| `PageViewer` | Scrollable viewport (`max-height: 75vh`), zoom controls, crop overlay (accent border + tint), extract button (solid accent) |
| `ExtractedData` | Fixed-position modal with rounded corners + shadow, drag header (grab cursor), sticky table header, active row accent, editable inputs (monospace, focus accent border) |

## Data Flow

### Complete user interaction sequence:

```
1. Upload PDF ──► POST /api/upload ──► Backend rasterizes page
                                      ──► Returns page_id + base64 image

2. Display image in zoomable viewer
   User adjusts zoom (Ctrl+scroll / buttons)

3. Draw selection rectangle (mousedown + drag)

4. Click "Extract Selection" ──► POST /api/extract (crop coords)
                                ──► Backend crops + sends to Gemini
                                ──► Returns structured blocks + raw text

5. Modal appears with cropped image (left) + entry table (right)
   User clicks on entries → canvas scrolls to center on that entry's position

6. User edits fields (local state, no API call)

7. Close modal or upload another PDF
```

### State transitions:

```
UPLOAD:
  error=null, result=null, crop=null
  uploading=true
  → POST /api/upload
  → page=response, uploading=false

CROP:
  rect=DisplayRect (from drag)
  → rect.x * scaleX, rect.y * scaleY → DPI-space coords

EXTRACT:
  extracting=true
  → POST /api/extract
  → crop={x,y,w,h}, result=response, extracting=false

EDIT:
  blocks=deepClone(response.blocks)
  → user types → updateEntry() → blocks updated (immutable clone)

RESET:
  page=null, result=null, crop=null → back to upload screen
  or close modal → result=null, crop=null → back to viewer
```

## Running the Frontend

```bash
cd frontend
npm install
npm run dev        # Development server on port 5173
npm run build      # Production build → dist/
npm run preview    # Preview production build
npm run lint       # Oxlint check
```

---

# Development Workflow

1. Start backend: `uvicorn main:app --reload --port 8000` (from `backend/`)
2. Start frontend: `npm run dev` (from `frontend/`)
3. Open `http://localhost:5173`
4. Frontend proxies `/api/*` → `http://localhost:8000/*`
5. CORS is open (`allow_origins=["*"]`) for development

The backend is entirely in-memory: no disk writes, no database, no persistent state. Uploaded PDFs and cached images exist only in process memory and are lost on restart.

---

# Known Issues

1. **Hardcoded Gemini API key** (`gemini_client.py:21`): The `.env` file is loaded but the environment variable is never used. The hardcoded string is always passed to `genai.Client()`. Security concern for public repositories.

2. **Model names may be invalid:** The fallback chain uses names like `"gemini-3.6-flash"` and `"gemini-3.5-flash-lite"` which may not correspond to actual published Google Gemini model IDs.

3. **Cache expiry not lazy-checked:** `get_page()` does not check TTL. Stale data may be returned if `store_page()` is never called again after expiry.

4. **No multi-worker support:** In-process cache dict breaks with multiple Uvicorn workers (each worker has its own cache).

5. **Edited data is local-only:** Field edits in the modal are never sent back to the backend or persisted.

6. **Redundant dependency:** Both `google-genai` and `google-generative-ai` are in `requirements.txt`, but only `google-genai` is used in code.

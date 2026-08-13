"""
FastAPI backend: PDF upload -> rasterize -> crop (server-side) -> Gemini.

Flow:
1. POST /upload         - PDF in, PNG (base64) + page_id + dimensions out.
                           Page image is cached in memory under page_id.
2. POST /extract        - page_id + crop coords in, Gemini result out.
                           Crop happens in memory, nothing touches disk.

Run locally:
    uvicorn main:app --reload --port 8000

Then open http://localhost:8000/docs to test without a frontend.
"""

import base64

from fastapi import FastAPI, UploadFile, File, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

import pdf_utils
import cache
import gemini_client

app = FastAPI(title="PDF Crop -> Gemini Extraction API")

# During local dev your React app (likely on :5173 with Vite) is a
# different origin than this API (:8000), so CORS needs to allow it.
# Tighten allow_origins to your actual frontend URL before deploying.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.post("/upload")
async def upload_pdf(file: UploadFile = File(...), page_number: int = Form(0), dpi: int = Form(400)):
    """
    Accept a PDF, rasterize the requested page, cache it in memory,
    and return a base64 PNG for the frontend to display + a page_id
    to reference it in the later /extract call.
    """
    if not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="File must be a PDF")

    pdf_bytes = await file.read()

    try:
        page_count = pdf_utils.get_page_count(pdf_bytes)
        image = pdf_utils.rasterize_pdf_page(pdf_bytes, page_number=page_number, dpi=dpi)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to process PDF: {e}")

    page_id = cache.store_page(image)
    png_bytes = pdf_utils.encode_png(image)

    h, w = image.shape[:2]

    return {
        "page_id": page_id,
        "page_count": page_count,
        "width": w,
        "height": h,
        "image_base64": base64.b64encode(png_bytes).decode("utf-8"),
    }


class CropRequest(BaseModel):
    page_id: str
    x: int
    y: int
    width: int
    height: int


@app.post("/extract")
async def extract(req: CropRequest):
    """
    Crop the cached page image server-side using the given coordinates,
    then send the cropped image straight to Gemini - no disk writes.
    """
    image = cache.get_page(req.page_id)
    if image is None:
        raise HTTPException(
            status_code=404,
            detail="page_id not found or expired - re-upload the PDF",
        )

    cropped = pdf_utils.crop_image(image, req.x, req.y, req.width, req.height)
    cropped_png_bytes = pdf_utils.encode_png(cropped)

    try:
        result = gemini_client.extract_from_image(cropped_png_bytes)
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Gemini extraction failed: {e}")

    return result


@app.get("/health")
async def health():
    return {"status": "ok"}

"""
PDF -> image rasterization, all in memory (no temp files).
"""

import fitz  # PyMuPDF
import numpy as np
import cv2


def rasterize_pdf_page(pdf_bytes: bytes, page_number: int = 0, dpi: int = 200) -> np.ndarray:
    """
    Render a single PDF page to a BGR numpy array (OpenCV-style).

    page_number is 0-indexed.
    dpi controls output resolution/quality - bump this up if you need
    finer detail for OCR later (your Tesseract/EasyOCR scripts likely
    want higher DPI than a simple on-screen preview does).
    """
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")

    if page_number < 0 or page_number >= len(doc):
        doc.close()
        raise ValueError(f"page_number {page_number} out of range (doc has {len(doc)} pages)")

    page = doc[page_number]

    zoom = dpi / 72  # PDF default is 72 dpi
    matrix = fitz.Matrix(zoom, zoom)
    pix = page.get_pixmap(matrix=matrix, alpha=False)

    # pixmap -> numpy array (RGB) -> BGR for OpenCV consistency
    img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, pix.n)
    img_bgr = cv2.cvtColor(img, cv2.COLOR_RGB2BGR)

    doc.close()
    return img_bgr


def get_page_count(pdf_bytes: bytes) -> int:
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    count = len(doc)
    doc.close()
    return count


def encode_png(image: np.ndarray) -> bytes:
    """Encode a BGR numpy array to PNG bytes, entirely in memory."""
    success, buffer = cv2.imencode(".png", image)
    if not success:
        raise RuntimeError("Failed to encode image to PNG")
    return buffer.tobytes()


def crop_image(image: np.ndarray, x: int, y: int, width: int, height: int) -> np.ndarray:
    """
    Crop a region from the image. Coordinates are in the same pixel
    space as the rasterized page (see main.py notes on scale factor).
    Clamped to image bounds so an off-by-one from the frontend can't crash it.
    """
    h, w = image.shape[:2]

    x = max(0, min(x, w - 1))
    y = max(0, min(y, h - 1))
    x2 = max(x + 1, min(x + width, w))
    y2 = max(y + 1, min(y + height, h))

    return image[y:y2, x:x2]

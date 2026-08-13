import type { UploadResponse, ExtractRequest, ExtractResponse } from '../types';

const BASE = '/api';

export async function uploadPdf(
  file: File,
  pageNumber = 0,
  dpi = 200,
): Promise<UploadResponse> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('page_number', String(pageNumber));
  formData.append('dpi', String(dpi));

  const res = await fetch(`${BASE}/upload`, {
    method: 'POST',
    body: formData,
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(`Upload failed: ${body?.detail ?? res.statusText}`);
  }
  return res.json();
}

export async function extractRegion(
  request: ExtractRequest,
): Promise<ExtractResponse> {
  const res = await fetch(`${BASE}/extract`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(`Extract failed: ${body?.detail ?? res.statusText}`);
  }
  return res.json();
}

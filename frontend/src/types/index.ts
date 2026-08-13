export interface UploadResponse {
  page_id: string;
  page_count: number;
  width: number;
  height: number;
  image_base64: string;
}

export interface ExtractRequest {
  page_id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ExtractedEntry {
  number: string;
  quantity: string;
  diameter: string;
  length: string;
  dimensions: string;
  formato: string;
  shape: string;
  x: number;
  y: number;
}

export interface ExtractedBlock {
  name: string;
  entries: ExtractedEntry[];
}

export interface ExtractResponse {
  model_used: string;
  blocks: ExtractedBlock[];
  raw: string;
}

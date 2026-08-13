import { useState, useCallback, useRef, useEffect } from 'react';
import PageViewer from './components/PageViewer';
import ExtractedData from './components/ExtractedData';
import { uploadPdf, extractRegion } from './services/api';
import type { UploadResponse, ExtractResponse } from './types';
import './App.css';

interface CropRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CropJob {
  id: string;
  crop: CropRegion;
  result: ExtractResponse | null;
  status: 'pending' | 'processing' | 'done' | 'error';
  error?: string;
}

let nextId = 1;

function App() {
  const [navOpen, setNavOpen] = useState(true);
  const [page, setPage] = useState<UploadResponse | null>(null);
  const [jobs, setJobs] = useState<CropJob[]>([]);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conferidos, setConferidos] = useState<Set<string>>(new Set());
  const [modalMinimized, setModalMinimized] = useState(false);
  const processingRef = useRef(false);
  const jobsRef = useRef<CropJob[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    jobsRef.current = jobs;
  }, [jobs]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleUpload(file);
    e.target.value = '';
  };

  const handleUpload = async (file: File) => {
    setError(null);
    setJobs([]);
    setActiveJobId(null);
    setConferidos(new Set());
    setModalMinimized(false);
    setUploading(true);
    try {
      const res = await uploadPdf(file);
      setPage(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const addJob = useCallback((crop: CropRegion) => {
    const id = String(nextId++);
    setJobs((prev) => [...prev, { id, crop, result: null, status: 'pending' }]);
  }, []);

  const handleConferir = useCallback((key: string) => {
    setConferidos((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  }, []);

  const handleUnconferir = useCallback((key: string) => {
    setConferidos((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
  }, []);

  const processNext = useCallback(async () => {
    if (!page || processingRef.current) return;
    const job = jobsRef.current.find((j) => j.status === 'pending');
    if (!job) return;

    processingRef.current = true;
    setProcessing(true);
    setError(null);

    setJobs((prev) =>
      prev.map((j) => (j.id === job.id ? { ...j, status: 'processing' } : j)),
    );

    try {
      const res = await extractRegion({
        page_id: page.page_id,
        ...job.crop,
      });
      setJobs((prev) =>
        prev.map((j) =>
          j.id === job.id ? { ...j, result: res, status: 'done' as const } : j,
        ),
      );
      setActiveJobId((prev) => prev ?? job.id);
    } catch (err) {
      setJobs((prev) =>
        prev.map((j) =>
          j.id === job.id
            ? { ...j, status: 'error' as const, error: err instanceof Error ? err.message : 'Extraction failed' }
            : j,
        ),
      );
      setActiveJobId((prev) => prev ?? job.id);
    }

    processingRef.current = false;
    setProcessing(false);
  }, [page]);

  useEffect(() => {
    if (!page || processingRef.current) return;
    if (jobs.some((j) => j.status === 'pending')) {
      processNext();
    }
  }, [jobs, page, processNext]);

  const showModal = !modalMinimized && activeJobId !== null && jobs.some((j) => j.id === activeJobId && (j.status === 'done' || j.status === 'error'));

  const activeJob = showModal ? jobs.find((j) => j.id === activeJobId) ?? null : null;

  return (
    <div className="app">
      <nav className={`navbar ${navOpen ? 'open' : 'collapsed'}`}>
        <button
          className="nav-toggle"
          onClick={() => setNavOpen((v) => !v)}
          aria-label={navOpen ? 'Collapse menu' : 'Expand menu'}
          aria-expanded={navOpen}
        >
          {navOpen ? '\u00d7' : '\u2630'}
        </button>
        {navOpen && (
          <>
            <h1 className="nav-title">PDF Extractor</h1>
            <button
              className="upload-btn"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
            >
              {uploading ? 'Uploading...' : 'Upload a file'}
            </button>
            {modalMinimized && (
              <button
                className="reopen-btn"
                onClick={() => setModalMinimized(false)}
              >
                Open confer&ecirc;ncia
              </button>
            )}
          </>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf"
          hidden
          onChange={handleFileChange}
        />
      </nav>
      {!page ? (
        <div className="empty-state">
          <p>Upload a PDF to get started</p>
        </div>
      ) : (
        <>
          <div className="workspace">
            <PageViewer
              page={page}
              jobs={jobs}
              onAddJob={addJob}
              conferidos={conferidos}
            />
          </div>
          {processing && (
            <div className="process-banner">
              Processing crops... ({jobs.filter((j) => j.status === 'done' || j.status === 'error').length} / {jobs.length})
            </div>
          )}
          {showModal && activeJob && (
            <ExtractedData
              jobs={jobs}
              activeJobId={activeJobId!}
              imageBase64={page.image_base64}
              conferidos={conferidos}
              onConferir={handleConferir}
              onUnconferir={handleUnconferir}
              onSelectJob={(id) => setActiveJobId(id)}
              onClose={() => setActiveJobId(null)}
              onMinimize={() => setModalMinimized(true)}
            />
          )}
        </>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

export default App;

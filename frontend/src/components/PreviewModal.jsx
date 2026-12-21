import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { downloadFile, errorMessage, fetchBlob, get, post } from '../api/client';
import { fmtDateTime } from '../utils/format';
import { Modal, useFeedback } from './Feedback';
import { ConfidentialBadge, FileIcon, StatusBadge } from './ui';
const PreviewContext = createContext({ openPreview: () => undefined });
export const usePreview = () => useContext(PreviewContext);
const IMAGE = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp']);
/** Records the print in the audit trail, then prints the file through a hidden frame. */
export async function printDocument(id, ext, name) {
  await post(`/api/documents/${id}/print`);
  const { blob } = await fetchBlob(`/api/documents/${id}/file`);
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(frame);
  const cleanup = () => setTimeout(() => frame.remove(), 60_000);
  if (ext === 'pdf') {
    frame.src = URL.createObjectURL(blob);
    frame.onload = () => {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
      cleanup();
    };
    return;
  }
  const doc = frame.contentDocument;
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  const body = IMAGE.has(ext)
    ? `<img src="${URL.createObjectURL(blob)}" style="max-width:100%">`
    : `<pre style="white-space:pre-wrap;font:12px/1.5 Consolas,monospace">${esc(await blob.text())}</pre>`;
  doc.open();
  doc.write(
    `<!doctype html><title>${esc(name)}</title><body style="margin:24px;font-family:Segoe UI,Arial">` +
      `<div style="font-size:11px;color:#666;border-bottom:1px solid #ccc;padding-bottom:6px;margin-bottom:12px">` +
      `${esc(name)} · printed ${new Date().toLocaleString()} · CONFIDENTIAL - internal use only</div>${body}</body>`,
  );
  doc.close();
  setTimeout(() => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    cleanup();
  }, 400);
}
export function PreviewProvider({ children }) {
  const [id, setId] = useState(null);
  const openPreview = useCallback((docId) => setId(docId), []);
  return (
    <PreviewContext.Provider value={{ openPreview }}>
      {children}
      {id !== null && <PreviewModal id={id} onClose={() => setId(null)} />}
    </PreviewContext.Provider>
  );
}
function PreviewModal({ id, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [url, setUrl] = useState(null);
  const navigate = useNavigate();
  const { toast } = useFeedback();
  useEffect(() => {
    let objectUrl = null;
    let cancelled = false;
    get(`/api/documents/${id}/preview`)
      .then(async (d) => {
        if (cancelled) return;
        setData(d);
        const ext = d.document.extension;
        if (d.document.hasFile && d.document.isInline && ext !== 'txt' && ext !== 'csv') {
          const { blob } = await fetchBlob(`/api/documents/${id}/file`);
          if (cancelled) return;
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        }
      })
      .catch((e) => !cancelled && setError(errorMessage(e)));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id]);
  const d = data?.document;
  const p = data?.permissions;
  const ext = d?.extension ?? '';
  let stage = (
    <div className="preview-placeholder">
      <i className="fa-solid fa-circle-notch spin" />
    </div>
  );
  if (error)
    stage = (
      <div className="preview-placeholder">
        <i className="fa-solid fa-triangle-exclamation" style={{ fontSize: 28, color: 'var(--danger)' }} />
        <p className="mt-2">{error}</p>
      </div>
    );
  else if (d && !d.hasFile)
    stage = (
      <div className="preview-placeholder">
        <FileIcon type={ext} size="lg" />
        <p className="mt-3">This record has no attached file.</p>
      </div>
    );
  else if (d && (ext === 'txt' || ext === 'csv')) stage = <pre>{data?.content}</pre>;
  else if (d && !d.isInline)
    stage = (
      <div className="preview-placeholder">
        <FileIcon type={ext} size="lg" />
        <p className="mt-3">Preview is not available for .{ext} files.</p>
        {p?.canDownload ? (
          <p className="text-sm">Download the file to open it.</p>
        ) : (
          <p className="text-sm">You need the Download right to open this file.</p>
        )}
      </div>
    );
  else if (url && IMAGE.has(ext)) stage = <img src={url} alt={d?.name} />;
  else if (url && ext === 'mp4') stage = <video src={url} controls />;
  else if (url && ext === 'mp3') stage = <audio src={url} controls style={{ margin: 32 }} />;
  else if (url && ext === 'pdf') stage = <iframe src={url} title={d?.name} />;
  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          {d && <FileIcon type={ext} />} <span className="truncate">{d?.name ?? 'Loading…'}</span>
        </span>
      }
      footer={
        d && (
          <>
            <button
              className="btn btn-ghost mr-auto"
              onClick={() => {
                onClose();
                navigate(`/documents/${d.id}`);
              }}
            >
              <i className="fa-solid fa-arrow-up-right-from-square" /> Open record
            </button>
            {p?.canPrint && d.isPrintable && (
              <button
                className="btn btn-secondary"
                onClick={() => printDocument(d.id, ext, d.name).catch((e) => toast(errorMessage(e), 'error'))}
              >
                <i className="fa-solid fa-print" /> Print
              </button>
            )}
            {p?.canDownload && d.hasFile && (
              <button
                className="btn btn-primary"
                onClick={() =>
                  downloadFile(`/api/documents/${d.id}/file`, { download: true }, d.name).catch((e) =>
                    toast(errorMessage(e), 'error'),
                  )
                }
              >
                <i className="fa-solid fa-download" /> Download
              </button>
            )}
          </>
        )
      }
    >
      <div className="preview-stage">{stage}</div>
      {d && (
        <dl className="meta-list">
          <div>
            <dt>Department</dt>
            <dd>{d.department?.name ?? '—'}</dd>
          </div>
          <div>
            <dt>Folder</dt>
            <dd>{d.folder?.name ?? '—'}</dd>
          </div>
          <div>
            <dt>Category</dt>
            <dd>{d.category?.name ?? '—'}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>
              <StatusBadge status={d.status} label={d.statusLabel} /> {d.isConfidential && <ConfidentialBadge />}
            </dd>
          </div>
          <div>
            <dt>Size</dt>
            <dd>{d.size}</dd>
          </div>
          <div>
            <dt>Uploaded</dt>
            <dd>{fmtDateTime(d.uploadedAt)}</dd>
          </div>
        </dl>
      )}
    </Modal>
  );
}

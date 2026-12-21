import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { del, downloadFile, errorMessage, post, put } from '../api/client';
import { Modal, useFeedback } from '../components/Feedback';
import { printDocument, usePreview } from '../components/PreviewModal';
import {
  ActionBadge,
  ConfidentialBadge,
  Dl,
  Empty,
  ErrorState,
  FileIcon,
  Loading,
  PageHeader,
  StatusBadge,
} from '../components/ui';
import { fmtDate, fmtDateTime, formatSize, timeAgo } from '../utils/format';
import { useApi } from '../utils/useApi';
export default function DocumentDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { toast, confirm } = useFeedback();
  const { openPreview } = usePreview();
  const { data, error, loading, reload } = useApi(`/api/documents/${id}`);
  const lookups = useApi('/api/documents/lookups');
  const [editing, setEditing] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [comment, setComment] = useState('');
  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorState error={error} onRetry={reload} />;
  const d = data.document;
  const p = data.permissions;
  const setStatus = async (status, note) => {
    try {
      const r = await post(`/api/documents/${d.id}/status`, { status, comment: note });
      toast(r.message, 'success');
      setRejecting(false);
      setComment('');
      reload();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  const remove = async () => {
    const ok = await confirm({
      title: 'Delete document?',
      danger: true,
      confirmLabel: 'Delete permanently',
      message: <>“{d.name}” and its file will be permanently deleted. The deletion is recorded in the activity log.</>,
    });
    if (!ok) return;
    try {
      const r = await del(`/api/documents/${d.id}`);
      toast(r.message, 'success');
      navigate(d.folder ? `/folders/${d.folder.id}` : '/documents');
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  return (
    <>
      <PageHeader
        crumbs={[
          { label: 'Documents', to: '/documents' },
          ...(d.folder ? [{ label: d.folder.name, to: `/folders/${d.folder.id}` }] : []),
          { label: d.name },
        ]}
        title={
          <span className="doc-hero">
            <FileIcon type={d.extension} size="lg" />
            <span style={{ minWidth: 0 }}>
              <span className="d-block">{d.name}</span>
              <span className="meta">
                <span>
                  <i className="fa-solid fa-building" />
                  {d.department?.name ?? '—'}
                </span>
                <span>
                  <i className="fa-solid fa-folder" />
                  {d.folder?.name ?? '—'}
                </span>
                <span>
                  <i className="fa-solid fa-user" />
                  {d.uploadedBy?.name ?? '—'}
                </span>
                <span>
                  <i className="fa-regular fa-calendar" />
                  {fmtDateTime(d.uploadedAt)}
                </span>
              </span>
            </span>
          </span>
        }
        actions={
          <>
            {d.hasFile && (
              <button className="btn btn-secondary btn-sm" onClick={() => openPreview(d.id)}>
                <i className="fa-regular fa-eye" /> Preview
              </button>
            )}
            {p.canDownload && d.hasFile && (
              <button
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  downloadFile(`/api/documents/${d.id}/file`, { download: true }, d.name)
                    .then(reload)
                    .catch((e) => toast(errorMessage(e), 'error'))
                }
              >
                <i className="fa-solid fa-download" /> Download
              </button>
            )}
            {p.canPrint && d.isPrintable && (
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => printDocument(d.id, d.extension, d.name).catch((e) => toast(errorMessage(e), 'error'))}
              >
                <i className="fa-solid fa-print" /> Print
              </button>
            )}
            {p.canEdit && (
              <button className="btn btn-secondary btn-sm" onClick={() => setEditing(true)}>
                <i className="fa-solid fa-pen" /> Edit
              </button>
            )}
            {p.canDelete && (
              <button className="btn btn-danger-outline btn-sm" onClick={remove}>
                <i className="fa-solid fa-trash-can" /> Delete
              </button>
            )}
          </>
        }
      />

      {d.status === 'PENDING' && (p.canApprove || p.selfApprovalBlocked) && (
        <div className={`checker-banner ${p.selfApprovalBlocked ? 'blocked' : ''}`}>
          <i className={`fa-solid ${p.selfApprovalBlocked ? 'fa-user-lock' : 'fa-scale-balanced'}`} />
          <div className="grow">
            <div className="fw-600">
              {p.selfApprovalBlocked ? 'Waiting for another approver' : 'This document is waiting for your review'}
            </div>
            <div className="text-sm text-2">
              {p.selfApprovalBlocked
                ? 'Maker-checker control: you uploaded this document, so a different person with approval rights must review it.'
                : 'Check the file and its classification, then approve it or send it back with a reason.'}
            </div>
          </div>
          {p.canApprove && (
            <div className="flex gap-2">
              <button className="btn btn-danger-outline btn-sm" onClick={() => setRejecting(true)}>
                <i className="fa-solid fa-xmark" /> Reject
              </button>
              <button className="btn btn-success btn-sm" onClick={() => setStatus('APPROVED')}>
                <i className="fa-solid fa-check" /> Approve
              </button>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-main-side">
        <div style={{ minWidth: 0 }}>
          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <i className="fa-solid fa-align-left" /> Description
              </div>
            </div>
            <div className="card-body">
              {d.description ? (
                <div className="description-box">{d.description}</div>
              ) : (
                <p className="text-muted">No description provided.</p>
              )}
            </div>
          </div>

          {data.history && (
            <div className="card">
              <div className="card-header">
                <div className="card-title">
                  <i className="fa-solid fa-clock-rotate-left" /> Audit trail
                </div>
                <Link to={`/logs/activity?q=${encodeURIComponent(d.name)}`} className="btn btn-ghost btn-sm">
                  Full log
                </Link>
              </div>
              {data.history.length ? (
                <div className="table-wrap">
                  <table className="table table-compact">
                    <thead>
                      <tr>
                        <th>When</th>
                        <th>User</th>
                        <th>Action</th>
                        <th>Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.history.map((h) => (
                        <tr key={h.id}>
                          <td className="nowrap text-muted" title={fmtDateTime(h.createdAt)}>
                            {timeAgo(h.createdAt)}
                          </td>
                          <td>{h.userName || 'System'}</td>
                          <td>
                            <ActionBadge action={h.action} />
                          </td>
                          <td className="text-2">{h.description}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty title="No recorded activity" />
              )}
            </div>
          )}

          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <i className="fa-regular fa-copy" /> Related documents
              </div>
            </div>
            {data.related.length ? (
              <div className="card-body">
                <div className="item-grid">
                  {data.related.map((r) => (
                    <Link key={r.id} to={`/documents/${r.id}`} className="item-tile">
                      <FileIcon type={r.fileType} />
                      <span className="info">
                        <span className="t d-block">{r.name}</span>
                        <span className="s d-block">
                          {r.category ?? '—'} · {fmtDate(r.uploadedAt)}
                        </span>
                      </span>
                      <i className="fa-solid fa-chevron-right chev" />
                    </Link>
                  ))}
                </div>
              </div>
            ) : (
              <Empty title="No related documents" />
            )}
          </div>
        </div>

        <div style={{ minWidth: 0 }}>
          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <i className="fa-solid fa-circle-info" /> Record information
              </div>
            </div>
            <div className="card-body">
              <Dl
                rows={[
                  [
                    'Status',
                    <span className="flex gap-2 wrap" style={{ justifyContent: 'flex-end' }}>
                      <StatusBadge status={d.status} label={d.statusLabel} />
                      {d.isConfidential && <ConfidentialBadge />}
                    </span>,
                  ],
                  ['Category', d.category?.name],
                  ['Department', d.department?.name],
                  ['Folder', d.folder ? <Link to={`/folders/${d.folder.id}`}>{d.folder.name}</Link> : null],
                  ['File type', d.fileType],
                  ['Size', `${d.size} (${d.sizeBytes.toLocaleString()} bytes)`],
                  ['Version', d.version],
                  ['Original file name', d.originalFileName],
                  ['Uploaded', fmtDateTime(d.uploadedAt)],
                  ['Last updated', fmtDateTime(d.updatedAt)],
                  ['Approved by', d.approvedBy ? `${d.approvedBy.name} · ${fmtDate(d.approvedAt)}` : null],
                  ['Views · Downloads', `${d.viewCount} · ${d.downloadCount}`],
                  ['Last accessed', d.lastAccessed ? timeAgo(d.lastAccessed) : null],
                ]}
              />
            </div>
          </div>
          {d.sha256 && (
            <div className="card">
              <div className="card-header">
                <div className="card-title">
                  <i className="fa-solid fa-fingerprint" /> Integrity
                </div>
              </div>
              <div className="card-body">
                <div className="text-xs text-muted mb-2">SHA-256 recorded at upload</div>
                <code className="hash">{d.sha256}</code>
              </div>
            </div>
          )}
        </div>
      </div>

      {editing && (
        <EditDocument
          doc={d}
          folders={data.folders}
          lookups={lookups.data}
          caps={p}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            reload();
          }}
        />
      )}

      <Modal
        open={rejecting}
        size="sm"
        title="Reject document"
        onClose={() => setRejecting(false)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setRejecting(false)}>
              Cancel
            </button>
            <button
              className="btn btn-danger"
              disabled={!comment.trim()}
              onClick={() => setStatus('REJECTED', comment.trim())}
            >
              <i className="fa-solid fa-xmark" /> Reject
            </button>
          </>
        }
      >
        <div className="form-group">
          <label className="form-label">
            Reason<span className="req">*</span>
          </label>
          <textarea
            className="form-control"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={500}
            placeholder="Tell the uploader what needs to change"
            autoFocus
          />
          <div className="form-hint">
            The uploader is notified with this reason. It is also stored in the activity log.
          </div>
        </div>
      </Modal>
    </>
  );
}
function EditDocument({ doc, folders, lookups, caps, onClose, onSaved }) {
  const { toast } = useFeedback();
  const [form, setForm] = useState({
    name: doc.name,
    description: doc.description ?? '',
    categoryId: doc.category?.id ?? '',
    folderId: doc.folder?.id ?? '',
    status: doc.status,
    isConfidential: doc.isConfidential,
  });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const r = await put(`/api/documents/${doc.id}`, {
        ...form,
        categoryId: form.categoryId === '' ? null : Number(form.categoryId),
        folderId: form.folderId === '' ? null : Number(form.folderId),
        status: caps.canApprove || caps.selfApprovalBlocked ? form.status : null,
      });
      toast(r.message, 'success');
      onSaved();
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      title="Edit document details"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={save} disabled={busy}>
            <i className="fa-solid fa-floppy-disk" /> Save changes
          </button>
        </>
      }
    >
      <div className="form-group">
        <label className="form-label">
          Name<span className="req">*</span>
        </label>
        <input
          className="form-control"
          value={form.name}
          maxLength={255}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
      </div>
      <div className="form-grid">
        <div className="form-group">
          <label className="form-label">Category</label>
          <select
            className="form-select"
            value={form.categoryId}
            onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
          >
            {lookups?.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-group">
          <label className="form-label">Folder</label>
          <select
            className="form-select"
            value={form.folderId}
            onChange={(e) => setForm({ ...form, folderId: e.target.value })}
          >
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </div>
        {(caps.canApprove || caps.selfApprovalBlocked) && (
          <div className="form-group">
            <label className="form-label">Status</label>
            <select
              className="form-select"
              value={form.status}
              onChange={(e) => setForm({ ...form, status: e.target.value })}
            >
              {lookups?.statuses.map((s) => (
                <option
                  key={s.value}
                  value={s.value}
                  disabled={s.value === 'APPROVED' && caps.selfApprovalBlocked && doc.status !== 'APPROVED'}
                >
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        )}
        {caps.canSetConfidential && (
          <div className="form-group" style={{ alignSelf: 'end' }}>
            <label className="check">
              <input
                type="checkbox"
                checked={form.isConfidential}
                onChange={(e) => setForm({ ...form, isConfidential: e.target.checked })}
              />{' '}
              Confidential
            </label>
            <div className="form-hint">Only users with the Confidential right can open it.</div>
          </div>
        )}
      </div>
      <div className="form-group">
        <label className="form-label">Description</label>
        <textarea
          className="form-control"
          value={form.description}
          maxLength={4000}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
        />
      </div>
      <p className="text-xs text-muted">
        Size: {formatSize(doc.sizeBytes)} · Changes are recorded field by field in the activity log.
      </p>
    </Modal>
  );
}

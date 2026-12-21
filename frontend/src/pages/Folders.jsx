import { Fragment, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { del, errorMessage, get, post, put } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Modal, useFeedback } from '../components/Feedback';
import { usePreview } from '../components/PreviewModal';
import {
  ConfidentialBadge,
  Dl,
  Empty,
  ErrorState,
  FileIcon,
  Loading,
  PageHeader,
  Pagination,
  ReportButtons,
  ScopeBanner,
  StatusBadge,
} from '../components/ui';
import { fmtDate, formatSize } from '../utils/format';
import { paramsToObject, useApi } from '../utils/useApi';
/* ============================================================================ folder form (shared with Master Data) */
export function FolderForm({ folder, lookups, onClose, onSaved }) {
  const { toast } = useFeedback();
  const [form, setForm] = useState({
    name: folder?.name ?? '',
    description: folder?.description ?? '',
    departmentId: folder?.departmentId ? String(folder.departmentId) : String(lookups?.departments[0]?.id ?? ''),
    categoryId: folder?.categoryId ? String(folder.categoryId) : '',
  });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const body = {
        name: form.name,
        description: form.description,
        departmentId: Number(form.departmentId) || null,
        categoryId: Number(form.categoryId) || null,
      };
      const r = folder ? await put(`/api/folders/${folder.id}`, body) : await post('/api/folders', body);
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
      title={folder ? 'Edit folder' : 'New folder'}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={save} disabled={busy || !form.name.trim()}>
            <i className="fa-solid fa-floppy-disk" /> Save
          </button>
        </>
      }
    >
      <div className="form-group">
        <label className="form-label">
          Folder name<span className="req">*</span>
        </label>
        <input
          className="form-control"
          value={form.name}
          maxLength={200}
          autoFocus
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
      </div>
      <div className="form-grid">
        <div className="form-group">
          <label className="form-label">
            Department<span className="req">*</span>
          </label>
          <select
            className="form-select"
            value={form.departmentId}
            disabled={!!folder}
            onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
          >
            {lookups?.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-group">
          <label className="form-label">Default category</label>
          <select
            className="form-select"
            value={form.categoryId}
            onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
          >
            <option value="">None</option>
            {lookups?.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="form-group">
        <label className="form-label">Description</label>
        <textarea
          className="form-control"
          value={form.description}
          maxLength={1000}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
        />
      </div>
    </Modal>
  );
}
/* ============================================================================ list */
/** One folder row that opens to show its customer / account folders and files (loaded when opened). */
function FolderNode({ folder, depth, onChanged }) {
  const { can } = useAuth();
  const { toast, confirm } = useFeedback();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setBusy(true);
    setError(null);
    try {
      setData(await get(`/api/folders/${folder.id}`)); // always fresh: files may have been added meanwhile
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) load();
  };
  const removeFolder = async () => {
    const ok = await confirm({
      title: 'Delete folder',
      danger: true,
      confirmLabel: 'Delete',
      message: `Delete “${folder.name}”? Only empty folders can be deleted: move or delete its files and sub-folders first.`,
    });
    if (!ok) return;
    try {
      const r = await del(`/api/folders/${folder.id}`);
      toast(r.message, 'success');
      onChanged();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  const removeDocument = async (e, d) => {
    e.preventDefault();
    e.stopPropagation();
    const ok = await confirm({
      title: 'Delete document',
      danger: true,
      confirmLabel: 'Delete',
      message: `Permanently delete “${d.name}”? This is recorded in the activity log.`,
    });
    if (!ok) return;
    try {
      const r = await del(`/api/documents/${d.id}`);
      toast(r.message, 'success');
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };
  const msgPad = { paddingLeft: 20 + (depth + 1) * 26 + 22 };
  return (
    <>
      <div className={`ftree-row folder depth-${depth}`} style={{ '--depth': depth }} onClick={toggle}>
        <span className="ft-name">
          <i className={`fa-solid fa-chevron-right ft-chev ${open ? 'open' : ''}`} />
          <span className="ft-ico">
            <i className={`fa-solid ${open ? 'fa-folder-open' : 'fa-folder'}`} />
          </span>
          <span style={{ minWidth: 0 }}>
            <span className="ft-title d-block">{folder.name}</span>
            {depth === 0 && folder.subfolders != null && (
              <span className="ft-sub d-block">
                {folder.subfolders} customer / A/C folder{folder.subfolders === 1 ? '' : 's'}
              </span>
            )}
          </span>
        </span>
        <span className="ft-type">
          <span className={`badge ${depth === 0 ? '' : 'badge-primary'}`}>
            {depth === 0 ? 'Folder' : 'Customer / A/C'}
          </span>
        </span>
        <span className="ft-num">{folder.documents}</span>
        <span className="ft-date">{folder.createdAt ? fmtDate(folder.createdAt) : '—'}</span>
        <span className="ft-act">
          <Link
            to={`/folders/${folder.id}`}
            className="btn btn-ghost btn-xs"
            onClick={(e) => e.stopPropagation()}
            title="Open folder page"
          >
            Open
          </Link>
          {can('ARC.FOLDERS.DELETE') && (
            <button
              className="btn btn-ghost btn-icon text-danger"
              title="Delete folder"
              onClick={(e) => {
                e.stopPropagation();
                removeFolder();
              }}
            >
              <i className="fa-solid fa-trash-can" />
            </button>
          )}
        </span>
      </div>
      {open && (
        <>
          {busy && !data && (
            <div className="ftree-msg" style={msgPad}>
              <i className="fa-solid fa-circle-notch spin" /> Loading…
            </div>
          )}
          {error && (
            <div className="ftree-msg text-danger" style={msgPad}>
              {error}
            </div>
          )}
          {data && (
            <>
              {data.subfolders.map((s) => (
                <FolderNode key={s.id} folder={s} depth={depth + 1} onChanged={load} />
              ))}
              {data.documents.map((d) => (
                <Link key={d.id} to={`/documents/${d.id}`} className="ftree-row file" style={{ '--depth': depth + 1 }}>
                  <span className="ft-name">
                    <i className="ft-chev" />
                    <FileIcon type={d.fileType} />
                    <span className="ft-title">{d.name}</span>
                  </span>
                  <span className="ft-type">
                    <StatusBadge status={d.status} />
                  </span>
                  <span className="ft-num">{formatSize(d.sizeBytes)}</span>
                  <span className="ft-date">{fmtDate(d.uploadedAt)}</span>
                  <span className="ft-act">
                    {can('ARC.DOCUMENTS.DELETE') && (
                      <button
                        className="btn btn-ghost btn-icon text-danger"
                        title="Delete document"
                        onClick={(e) => removeDocument(e, d)}
                      >
                        <i className="fa-solid fa-trash-can" />
                      </button>
                    )}
                  </span>
                </Link>
              ))}
              {data.subfolders.length === 0 && data.documents.length === 0 && (
                <div className="ftree-msg" style={msgPad}>
                  This folder is empty.
                </div>
              )}
            </>
          )}
        </>
      )}
    </>
  );
}
export default function Folders() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const query = paramsToObject(params);
  const lookups = useApi('/api/documents/lookups');
  // Without a search only top-level folders are listed; customer / A/C folders open inside them.
  const { data, error, loading, reload } = useApi('/api/folders', { ...query, topLevel: query.search ? undefined : 'true' });
  const [creating, setCreating] = useState(false);
  const patch = (k, v) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };
  const page = data?.page;
  return (
    <>
      <PageHeader
        title="Folders"
        subtitle="Folder structure of each department."
        crumbs={[{ label: 'Workspace' }, { label: 'Folders' }]}
        actions={
          <>
            <ReportButtons
              module="folder"
              exportCode="ARC.FOLDERS.EXPORT"
              printCode="ARC.FOLDERS.PRINT"
              query={query}
            />
            {can('ARC.FOLDERS.CREATE') && (
              <button className="btn btn-primary btn-sm" onClick={() => setCreating(true)}>
                <i className="fa-solid fa-folder-plus" /> New folder
              </button>
            )}
          </>
        }
      />
      <ScopeBanner notice={data?.scopeNotice} />
      <div className="card">
        <div className="filter-bar">
          <div className="input-icon">
            <i className="fa-solid fa-magnifying-glass" />
            <input
              className="form-control"
              placeholder="Search folders…"
              defaultValue={params.get('search') ?? ''}
              key={params.get('search') ?? ''}
              onKeyDown={(e) => e.key === 'Enter' && patch('search', e.target.value.trim())}
            />
          </div>
          <select
            className="form-select"
            value={params.get('department') ?? ''}
            onChange={(e) => patch('department', e.target.value)}
          >
            <option value="">All departments</option>
            {lookups.data?.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
        {loading && !data ? (
          <Loading />
        ) : error ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !page?.items.length ? (
          <Empty icon="fa-regular fa-folder-open" title="No folders found" />
        ) : (
          <div className="ftree">
            <div className="ftree-head">
              <span>Department / Folder</span>
              <span>Type</span>
              <span className="num">Files</span>
              <span>Created</span>
              <span />
            </div>
            {page.items.map((f, i) => (
              <Fragment key={f.id}>
                {(i === 0 || page.items[i - 1].departmentId !== f.departmentId) && (
                  <div className="ftree-dept">
                    <span className="dept-dot" style={{ background: f.departmentColor }} />
                    {f.department}
                    <span className="count-pill">
                      {page.items.filter((x) => x.departmentId === f.departmentId).length}
                    </span>
                  </div>
                )}
                <FolderNode folder={f} depth={0} onChanged={reload} />
              </Fragment>
            ))}
          </div>
        )}
        {page && <Pagination {...page} onPage={(p) => patch('page', String(p))} />}
      </div>
      {creating && (
        <FolderForm
          lookups={lookups.data}
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            reload();
          }}
        />
      )}
    </>
  );
}
export function FolderDetail() {
  const { id } = useParams();
  const { can } = useAuth();
  const { toast, confirm } = useFeedback();
  const { openPreview } = usePreview();
  const navigate = useNavigate();
  const { data, error, loading, reload } = useApi(`/api/folders/${id}`);
  const lookups = useApi('/api/documents/lookups');
  const [editing, setEditing] = useState(false);
  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorState error={error} onRetry={reload} />;
  const f = data.folder;
  const remove = async () => {
    if (
      !(await confirm({
        title: 'Delete folder?',
        danger: true,
        confirmLabel: 'Delete',
        message: <>Only empty folders can be deleted. Delete “{f.name}”?</>,
      }))
    )
      return;
    try {
      const r = await del(`/api/folders/${f.id}`);
      toast(r.message, 'success');
      navigate('/folders');
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  return (
    <>
      <PageHeader
        crumbs={[
          { label: 'Folders', to: '/folders' },
          { label: f.department.name, to: `/folders?department=${f.department.id}` },
          ...data.breadcrumb.map((b, i) => ({
            label: b.name,
            to: i < data.breadcrumb.length - 1 ? `/folders/${b.id}` : undefined,
          })),
        ]}
        title={
          <span className="flex items-center gap-3">
            <span className="folder-glyph" style={{ width: 44, height: 44, fontSize: 20 }}>
              <i className="fa-solid fa-folder-open" />
            </span>
            {f.name}
          </span>
        }
        subtitle={f.description ?? undefined}
        actions={
          <>
            {can('ARC.DOCUMENTS.CREATE') && (
              <Link to="/upload" className="btn btn-primary btn-sm">
                <i className="fa-solid fa-cloud-arrow-up" /> Upload
              </Link>
            )}
            {can('ARC.FOLDERS.EDIT') && (
              <button className="btn btn-secondary btn-sm" onClick={() => setEditing(true)}>
                <i className="fa-solid fa-pen" /> Edit
              </button>
            )}
            {can('ARC.FOLDERS.DELETE') && (
              <button className="btn btn-danger-outline btn-sm" onClick={remove}>
                <i className="fa-solid fa-trash-can" /> Delete
              </button>
            )}
          </>
        }
      />

      <div className="grid grid-main-side">
        <div style={{ minWidth: 0 }}>
          {data.subfolders.length > 0 && (
            <div className="card mb-4">
              <div className="card-header">
                <div className="card-title">
                  <i className="fa-solid fa-folder-tree" /> Subfolders
                </div>
              </div>
              <div className="card-body">
                <div className="item-grid">
                  {data.subfolders.map((s) => (
                    <Link key={s.id} to={`/folders/${s.id}`} className="item-tile">
                      <span className="folder-glyph">
                        <i className="fa-solid fa-folder" />
                      </span>
                      <span className="info">
                        <span className="t d-block">{s.name}</span>
                        <span className="s d-block">{s.documents} documents</span>
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          )}
          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <i className="fa-solid fa-file-lines" /> Documents{' '}
                <span className="count-pill">{data.documents.length}</span>
              </div>
            </div>
            {data.documents.length === 0 ? (
              <Empty icon="fa-regular fa-file" title="This folder is empty" />
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Document</th>
                      <th>Status</th>
                      <th>Uploaded by</th>
                      <th>Size</th>
                      <th>Date</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.documents.map((d) => (
                      <tr key={d.id} className="clickable" onClick={() => navigate(`/documents/${d.id}`)}>
                        <td>
                          <div className="file-chip">
                            <FileIcon type={d.fileType} />
                            <div style={{ minWidth: 0 }}>
                              <span className="name">{d.name}</span>
                              <div className="cell-sub">
                                {d.category ?? 'Uncategorized'}
                                {d.isConfidential && (
                                  <>
                                    {' '}
                                    · <ConfidentialBadge />
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <StatusBadge status={d.status} />
                        </td>
                        <td>{d.uploadedBy ?? '—'}</td>
                        <td className="nowrap text-muted">{formatSize(d.sizeBytes)}</td>
                        <td className="nowrap text-muted">{fmtDate(d.uploadedAt)}</td>
                        <td className="actions">
                          <button
                            className="btn btn-ghost btn-icon"
                            onClick={(e) => {
                              e.stopPropagation();
                              openPreview(d.id);
                            }}
                            title="Preview"
                          >
                            <i className="fa-regular fa-eye" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
        <div>
          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <i className="fa-solid fa-circle-info" /> Folder information
              </div>
            </div>
            <div className="card-body">
              <Dl
                rows={[
                  ['Department', f.department.name],
                  ['Default category', f.category?.name],
                  ['Documents', data.documents.length],
                  ['Subfolders', data.subfolders.length],
                  ['Created by', f.createdBy],
                  ['Created', fmtDate(f.createdAt)],
                  ['Last updated', fmtDate(f.updatedAt)],
                ]}
              />
            </div>
          </div>
        </div>
      </div>
      {editing && (
        <FolderForm
          folder={f}
          lookups={lookups.data}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            reload();
          }}
        />
      )}
    </>
  );
}

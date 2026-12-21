import { useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { del, errorMessage, post, put } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Modal, useFeedback } from '../components/Feedback';
import { ColorIcon, Empty, ErrorState, Loading, PageHeader, ReportButtons } from '../components/ui';
import { fmtDate } from '../utils/format';
import { useApi } from '../utils/useApi';
import { FolderForm } from './Folders';
const TABS = [
  {
    key: 'department',
    label: 'Departments',
    icon: 'fa-building',
    view: 'MDM.DEPARTMENTS.VIEW',
    module: 'department',
    screen: 'MDM.DEPARTMENTS',
  },
  {
    key: 'category',
    label: 'Categories',
    icon: 'fa-tags',
    view: 'MDM.CATEGORIES.VIEW',
    module: 'category',
    screen: 'MDM.CATEGORIES',
  },
  {
    key: 'file_type',
    label: 'File Types',
    icon: 'fa-file-lines',
    view: 'MDM.FILE_TYPES.VIEW',
    module: 'filetype',
    screen: 'MDM.FILE_TYPES',
  },
  {
    key: 'folder',
    label: 'Folders',
    icon: 'fa-folder',
    view: 'ARC.FOLDERS.VIEW',
    module: 'folder',
    screen: 'ARC.FOLDERS',
  },
];
const ENDPOINT = {
  department: '/api/master-data/departments',
  category: '/api/master-data/categories',
  file_type: '/api/master-data/file-types',
};
export default function MasterData() {
  const { tab } = useParams();
  const { can, canAny } = useAuth();
  const { toast, confirm } = useFeedback();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  // The Folders tab is for managing folders; browsing lives under /folders.
  const allowed = TABS.filter((t) =>
    t.key === 'folder'
      ? can('ARC.FOLDERS.VIEW') && canAny('ARC.FOLDERS.CREATE', 'ARC.FOLDERS.EDIT', 'ARC.FOLDERS.DELETE')
      : can(t.view),
  );
  const active = allowed.find((t) => t.key === tab) ?? allowed[0];
  const summary = useApi('/api/master-data/summary');
  const lookups = useApi(active?.key === 'folder' ? '/api/documents/lookups' : null);
  const list = useApi(active && active.key !== 'folder' ? ENDPOINT[active.key] : null, { q });
  const folders = useApi(active?.key === 'folder' ? '/api/folders' : null, { search: q, pageSize: 200 });
  const [editing, setEditing] = useState(null);
  if (!active) return <Navigate to="/403" replace />;
  if (tab !== active.key) return <Navigate to={`/master-data/${active.key}`} replace />;
  const rights = {
    create: can(`${active.screen}.CREATE`),
    edit: can(`${active.screen}.EDIT`),
    delete: can(`${active.screen}.DELETE`),
  };
  const reload = () => {
    list.reload();
    folders.reload();
    summary.reload();
  };
  const remove = async (row) => {
    const ok = await confirm({
      title: `Delete ${active.label.toLowerCase().replace(/s$/, '')}?`,
      danger: true,
      confirmLabel: 'Delete',
      message: <>“{row.name}” will be deleted. Items that are still in use cannot be deleted.</>,
    });
    if (!ok) return;
    try {
      const url = active.key === 'folder' ? `/api/folders/${row.id}` : `${ENDPOINT[active.key]}/${row.id}`;
      const r = await del(url);
      toast(r.message, 'success');
      reload();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  const rows = active.key === 'folder' ? (folders.data?.page.items ?? []) : (list.data ?? []);
  const isLoading = active.key === 'folder' ? folders.loading && !folders.data : list.loading && !list.data;
  const err = active.key === 'folder' ? folders.error : list.error;
  const actionsCell = (row) => (
    <td className="actions">
      {rights.edit && (
        <button className="btn btn-ghost btn-icon" title="Edit" onClick={() => setEditing(row)}>
          <i className="fa-solid fa-pen" />
        </button>
      )}
      {rights.delete && (
        <button className="btn btn-ghost btn-icon text-danger" title="Delete" onClick={() => remove(row)}>
          <i className="fa-solid fa-trash-can" />
        </button>
      )}
    </td>
  );
  return (
    <>
      <PageHeader
        title="Master Data"
        subtitle="Reference data used to classify and organise records."
        crumbs={[{ label: 'Administration' }, { label: 'Master Data' }]}
        actions={
          <>
            <ReportButtons
              module={active.module}
              exportCode={`${active.screen}.EXPORT`}
              printCode={`${active.screen}.PRINT`}
              query={{ q }}
            />
            {rights.create && (
              <button className="btn btn-primary btn-sm" onClick={() => setEditing('new')}>
                <i className="fa-solid fa-plus" /> Add{' '}
                {active.label.toLowerCase().replace(/s$/, '').replace('categorie', 'category')}
              </button>
            )}
          </>
        }
      />

      <div className="tabs">
        {allowed.map((t) => (
          <Link key={t.key} to={`/master-data/${t.key}`} className={`tab ${t.key === active.key ? 'active' : ''}`}>
            <i className={`fa-solid ${t.icon}`} /> {t.label}
            {summary.data && <span className="count-pill">{summary.data.counts[t.key]}</span>}
          </Link>
        ))}
      </div>

      <div className="card">
        <div className="filter-bar">
          <div className="input-icon">
            <i className="fa-solid fa-magnifying-glass" />
            <input
              className="form-control"
              placeholder={`Search ${active.label.toLowerCase()}…`}
              defaultValue={q}
              key={active.key}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                const v = e.target.value.trim();
                setParams(v ? { q: v } : {}, { replace: true });
              }}
            />
          </div>
        </div>
        {isLoading ? (
          <Loading />
        ) : err ? (
          <ErrorState error={err} onRetry={reload} />
        ) : rows.length === 0 ? (
          <Empty title={`No ${active.label.toLowerCase()} found`} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              {active.key === 'department' && (
                <>
                  <thead>
                    <tr>
                      <th>Department</th>
                      <th>Head</th>
                      <th>Contact</th>
                      <th>Location</th>
                      <th>Members</th>
                      <th>Folders</th>
                      <th>Documents</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <div className="file-chip">
                            <ColorIcon color={r.color} icon={r.icon} />
                            <div>
                              <div className="cell-main">{r.name}</div>
                              <div className="cell-sub">
                                {r.code}
                                {r.description ? ` · ${r.description}` : ''}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>{r.head ?? '—'}</td>
                        <td>
                          <div>{r.email ?? '—'}</div>
                          <div className="cell-sub">{r.phone}</div>
                        </td>
                        <td>{r.location ?? '—'}</td>
                        <td>{r.members}</td>
                        <td>{r.folders}</td>
                        <td>{r.documents}</td>
                        {actionsCell(r)}
                      </tr>
                    ))}
                  </tbody>
                </>
              )}
              {active.key === 'category' && (
                <>
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>Type</th>
                      <th>Description</th>
                      <th>Documents</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <div className="file-chip">
                            <ColorIcon color={r.color} icon={r.icon} />
                            <span className="cell-main">{r.name}</span>
                          </div>
                        </td>
                        <td>
                          <span className="badge">
                            {summary.data?.categoryTypes.find((t) => t.value === r.categoryType)?.label ??
                              r.categoryType}
                          </span>
                        </td>
                        <td className="text-2">{r.description ?? '—'}</td>
                        <td>{r.documents}</td>
                        {actionsCell(r)}
                      </tr>
                    ))}
                  </tbody>
                </>
              )}
              {active.key === 'file_type' && (
                <>
                  <thead>
                    <tr>
                      <th>File type</th>
                      <th>Extension</th>
                      <th>MIME type</th>
                      <th>Description</th>
                      <th>Documents</th>
                      <th>Added</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <div className="file-chip">
                            <span className="file-icon">
                              <i className={`fa-solid ${r.icon}`} />
                            </span>
                            <span className="cell-main">{r.name}</span>
                          </div>
                        </td>
                        <td>
                          <code>.{r.extension}</code>
                        </td>
                        <td className="text-2">{r.mimeType ?? '—'}</td>
                        <td className="text-2">{r.description ?? '—'}</td>
                        <td>{r.documents}</td>
                        <td className="text-muted">{fmtDate(r.createdAt)}</td>
                        {actionsCell(r)}
                      </tr>
                    ))}
                  </tbody>
                </>
              )}
              {active.key === 'folder' && (
                <>
                  <thead>
                    <tr>
                      <th>Folder</th>
                      <th>Department</th>
                      <th>Category</th>
                      <th>Documents</th>
                      <th>Created</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <div className="file-chip">
                            <span className="folder-glyph">
                              <i className="fa-solid fa-folder" />
                            </span>
                            <div>
                              <Link className="cell-main" to={`/folders/${r.id}`}>
                                {r.name}
                              </Link>
                              <div className="cell-sub">{r.description}</div>
                            </div>
                          </div>
                        </td>
                        <td>{r.department}</td>
                        <td>{r.category ?? '—'}</td>
                        <td>{r.documents}</td>
                        <td className="text-muted">{fmtDate(r.createdAt)}</td>
                        {actionsCell(r)}
                      </tr>
                    ))}
                  </tbody>
                </>
              )}
            </table>
          </div>
        )}
      </div>

      {editing && active.key === 'folder' && (
        <FolderForm
          folder={editing === 'new' ? null : editing}
          lookups={lookups.data}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
      {editing && active.key !== 'folder' && summary.data && (
        <MasterForm
          tab={active.key}
          row={editing === 'new' ? null : editing}
          summary={summary.data}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </>
  );
}
function MasterForm({ tab, row, summary, onClose, onSaved }) {
  const { toast } = useFeedback();
  const [form, setForm] = useState(() => ({
    name: row?.name ?? '',
    code: row?.code ?? '',
    head: row?.head ?? '',
    email: row?.email ?? '',
    phone: row?.phone ?? '',
    location: row?.location ?? '',
    description: row?.description ?? '',
    mimeType: row?.mimeType ?? '',
    icon: row?.icon ?? (tab === 'department' ? 'fa-building' : tab === 'category' ? 'fa-tag' : 'fa-file'),
    color: row?.color ?? '#1a5c9e',
    categoryType: row?.categoryType ?? 'OTHER',
  }));
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const title = { department: 'department', category: 'category', file_type: 'file type' }[tab];
  const save = async () => {
    setBusy(true);
    try {
      const url = ENDPOINT[tab] + (row ? `/${row.id}` : '');
      const r = row ? await put(url, form) : await post(url, form);
      toast(r.message, 'success');
      onSaved();
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  const fileIcons = [
    'fa-file-pdf',
    'fa-file-word',
    'fa-file-excel',
    'fa-file-powerpoint',
    'fa-file-image',
    'fa-file-video',
    'fa-file-audio',
    'fa-file-lines',
    'fa-file-csv',
    'fa-file',
  ];
  const icons = tab === 'file_type' ? fileIcons : summary.icons;
  return (
    <Modal
      open
      title={`${row ? 'Edit' : 'Add'} ${title}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={save} disabled={busy || !String(form.name).trim()}>
            <i className="fa-solid fa-floppy-disk" /> Save
          </button>
        </>
      }
    >
      <div className="form-grid">
        <div className={`form-group ${tab === 'department' ? '' : 'span-2'}`}>
          <label className="form-label">
            {tab === 'file_type' ? 'File type (extension)' : 'Name'}
            <span className="req">*</span>
          </label>
          <input
            className="form-control"
            value={form.name}
            onChange={set('name')}
            autoFocus
            maxLength={tab === 'file_type' ? 50 : 100}
            placeholder={tab === 'file_type' ? 'e.g. PDF' : ''}
          />
        </div>
        {tab === 'department' && (
          <>
            <div className="form-group">
              <label className="form-label">Code</label>
              <input
                className="form-control"
                value={form.code}
                onChange={set('code')}
                maxLength={20}
                placeholder="e.g. FIN"
              />
            </div>
            <div className="form-group">
              <label className="form-label">Head of department</label>
              <input className="form-control" value={form.head} onChange={set('head')} maxLength={100} />
            </div>
            <div className="form-group">
              <label className="form-label">Location</label>
              <input className="form-control" value={form.location} onChange={set('location')} maxLength={200} />
            </div>
            <div className="form-group">
              <label className="form-label">Email</label>
              <input type="email" className="form-control" value={form.email} onChange={set('email')} maxLength={254} />
            </div>
            <div className="form-group">
              <label className="form-label">Phone</label>
              <input className="form-control" value={form.phone} onChange={set('phone')} maxLength={20} />
            </div>
          </>
        )}
        {tab === 'category' && (
          <div className="form-group span-2">
            <label className="form-label">Type</label>
            <select className="form-select" value={form.categoryType} onChange={set('categoryType')}>
              {summary.categoryTypes.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        )}
        {tab === 'file_type' && (
          <div className="form-group span-2">
            <label className="form-label">MIME type</label>
            <input
              className="form-control"
              value={form.mimeType}
              onChange={set('mimeType')}
              placeholder="e.g. application/pdf"
            />
          </div>
        )}
      </div>
      <div className="form-group">
        <label className="form-label">Icon</label>
        <div className="icon-picker">
          {icons.map((i) => (
            <button
              key={i}
              type="button"
              className={`icon-choice ${form.icon === i ? 'selected' : ''}`}
              onClick={() => setForm((f) => ({ ...f, icon: i }))}
              title={i}
            >
              <i className={`fa-solid ${i}`} />
            </button>
          ))}
        </div>
      </div>
      {tab !== 'file_type' && (
        <div className="form-group">
          <label className="form-label">Colour</label>
          <div className="icon-picker">
            {summary.colors.map((c) => (
              <button
                key={c.value}
                type="button"
                className={`color-choice ${form.color === c.value ? 'selected' : ''}`}
                style={{ background: c.value }}
                onClick={() => setForm((f) => ({ ...f, color: c.value }))}
                title={c.label}
                aria-label={c.label}
              />
            ))}
          </div>
        </div>
      )}
      <div className="form-group">
        <label className="form-label">Description</label>
        <textarea className="form-control" value={form.description} onChange={set('description')} maxLength={1000} />
      </div>
    </Modal>
  );
}

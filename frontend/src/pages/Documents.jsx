import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { del, errorMessage } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useFeedback } from '../components/Feedback';
import { usePreview } from '../components/PreviewModal';
import {
  ConfidentialBadge,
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
const FILTER_KEYS = ['q', 'department', 'category', 'folder', 'status', 'fileType', 'dateFrom', 'dateTo'];
export default function Documents() {
  const { can } = useAuth();
  const { openPreview } = usePreview();
  const { toast, confirm } = useFeedback();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const query = paramsToObject(params);
  const view = params.get('view') ?? 'list';
  const sort = params.get('sort') ?? '-date';
  const lookups = useApi('/api/documents/lookups');
  const { data, error, loading, reload } = useApi('/api/documents', {
    ...query,
    view: undefined,
  });
  const patch = (changes) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    if (!('page' in changes)) next.delete('page');
    setParams(next, { replace: true });
  };
  const sortHeader = (key, label) => {
    const active = sort === key || sort === `-${key}`;
    const nextSort = sort === key ? `-${key}` : key;
    return (
      <th>
        <a
          href="#"
          onClick={(e) => {
            e.preventDefault();
            patch({ sort: nextSort });
          }}
        >
          {label}{' '}
          <i
            className={`fa-solid ${!active ? 'fa-sort' : sort.startsWith('-') ? 'fa-sort-down' : 'fa-sort-up'}`}
            style={{ opacity: active ? 1 : 0.35 }}
          />
        </a>
      </th>
    );
  };
  const remove = async (d) => {
    const ok = await confirm({
      title: 'Delete document',
      danger: true,
      confirmLabel: 'Delete',
      message: `Permanently delete “${d.name}”? The file is removed from the archive. This is recorded in the activity log.`,
    });
    if (!ok) return;
    try {
      const r = await del(`/api/documents/${d.id}`);
      toast(r.message, 'success');
      reload();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  const lk = lookups.data;
  const pending = params.get('status') === 'PENDING';
  const page = data?.page;
  const folders =
    lk?.folders.filter((f) => !params.get('department') || String(f.departmentId) === params.get('department')) ?? [];
  const moreActive = ['fileType', 'dateFrom', 'dateTo'].some((k) => params.get(k));
  const [moreOpen, setMoreOpen] = useState(moreActive);
  const nameOf = (list, id) => list?.find((x) => String(x.id) === String(id))?.name ?? id;
  const chips = [
    params.get('q') && ['q', `Search: “${params.get('q')}”`],
    params.get('department') && ['department', nameOf(lk?.departments, params.get('department'))],
    params.get('folder') && ['folder', `Folder: ${nameOf(lk?.folders, params.get('folder'))}`],
    params.get('category') && ['category', nameOf(lk?.categories, params.get('category'))],
    params.get('status') && ['status', lk?.statuses.find((x) => x.value === params.get('status'))?.label ?? params.get('status')],
    params.get('fileType') && ['fileType', `Type: ${params.get('fileType')}`],
    params.get('dateFrom') && ['dateFrom', `From ${params.get('dateFrom')}`],
    params.get('dateTo') && ['dateTo', `To ${params.get('dateTo')}`],
  ].filter(Boolean);
  return (
    <>
      <PageHeader
        title={pending ? 'Approval Queue' : 'Document Register'}
        subtitle={
          pending
            ? 'Documents waiting for a checker. You cannot approve documents you uploaded yourself.'
            : 'Search, filter and open archived records.'
        }
        crumbs={[{ label: 'Workspace' }, { label: 'Documents' }]}
        actions={
          <>
            <ReportButtons
              module="document"
              exportCode="ARC.DOCUMENTS.EXPORT"
              printCode="ARC.DOCUMENTS.PRINT"
              query={{ ...query, view: undefined, page: undefined }}
            />
            {can('ARC.DOCUMENTS.CREATE') && (
              <Link to="/upload" className="btn btn-primary btn-sm">
                <i className="fa-solid fa-cloud-arrow-up" /> Upload
              </Link>
            )}
          </>
        }
      />
      <ScopeBanner notice={data?.scopeNotice ?? lk?.scopeNotice} />

      <div className="card">
        <div className="filter-bar">
          <div className="input-icon">
            <i className="fa-solid fa-magnifying-glass" />
            <input
              className="form-control"
              placeholder="Search name, description, department, category, folder…"
              defaultValue={params.get('q') ?? ''}
              key={params.get('q') ?? ''}
              onKeyDown={(e) => e.key === 'Enter' && patch({ q: e.target.value.trim() })}
            />
          </div>
          <select
            className="form-select"
            value={params.get('department') ?? ''}
            onChange={(e) => patch({ department: e.target.value, folder: null })}
          >
            <option value="">All departments</option>
            {lk?.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <select
            className="form-select"
            value={params.get('folder') ?? ''}
            onChange={(e) => patch({ folder: e.target.value })}
          >
            <option value="">All folders</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <select
            className="form-select"
            value={params.get('category') ?? ''}
            onChange={(e) => patch({ category: e.target.value })}
          >
            <option value="">All categories</option>
            {lk?.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            className="form-select"
            value={params.get('status') ?? ''}
            onChange={(e) => patch({ status: e.target.value })}
          >
            <option value="">All statuses</option>
            {lk?.statuses.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
          <button
            className={`btn btn-secondary btn-sm ${moreOpen || moreActive ? 'active' : ''}`}
            onClick={() => setMoreOpen((o) => !o)}
          >
            <i className="fa-solid fa-sliders" /> More filters
          </button>
          <div className="btn-group ml-auto">
            <button
              className={`btn btn-secondary btn-sm ${view === 'list' ? 'active' : ''}`}
              onClick={() => patch({ view: null, page: params.get('page') })}
              title="List view"
            >
              <i className="fa-solid fa-list" />
            </button>
            <button
              className={`btn btn-secondary btn-sm ${view === 'grid' ? 'active' : ''}`}
              onClick={() => patch({ view: 'grid', page: params.get('page') })}
              title="Grid view"
            >
              <i className="fa-solid fa-grip" />
            </button>
          </div>
        </div>

        {moreOpen && (
          <div className="filter-more">
            <label>File type</label>
            <select
            className="form-select"
            value={params.get('fileType') ?? ''}
            onChange={(e) => patch({ fileType: e.target.value })}
          >
            <option value="">All file types</option>
            <option value="PDF">PDF</option>
            <option value="JPG">Images</option>
            <option value="DOCX">Word</option>
            <option value="XLSX">Excel</option>
            <option value="PPTX">PowerPoint</option>
            <option value="MP4">Video</option>
            <option value="MP3">Audio</option>
            <option value="TXT">Text</option>
            <option value="CSV">CSV</option>
          </select>
          <input
            type="date"
            className="form-control"
            title="Uploaded from"
            value={params.get('dateFrom') ?? ''}
            onChange={(e) => patch({ dateFrom: e.target.value })}
          />
          <input
            type="date"
            className="form-control"
            title="Uploaded to"
            value={params.get('dateTo') ?? ''}
            onChange={(e) => patch({ dateTo: e.target.value })}
          />
          </div>
        )}
        {page && (
          <div className="result-bar">
            <span>
              <strong>{page.total}</strong> document{page.total === 1 ? '' : 's'}
            </span>
            {chips.map(([key, label]) => (
              <span key={key} className="filter-chip">
                {label}
                <button
                  title="Remove filter"
                  onClick={() => patch(key === 'department' ? { department: null, folder: null } : { [key]: null })}
                >
                  <i className="fa-solid fa-xmark" />
                </button>
              </span>
            ))}
            {chips.length > 0 && (
              <button
                className="btn btn-ghost btn-xs"
                onClick={() => setParams(new URLSearchParams(view !== 'list' ? { view } : {}))}
              >
                Clear all
              </button>
            )}
          </div>
        )}
        {loading && !data ? (
          <Loading />
        ) : error ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !page || page.items.length === 0 ? (
          <Empty
            icon="fa-regular fa-file"
            title={data?.filtersActive ? 'No documents match these filters' : 'No documents yet'}
          >
            {data?.filtersActive
              ? 'Try removing a filter.'
              : can('ARC.DOCUMENTS.CREATE') && (
                  <Link to="/upload" className="btn btn-primary btn-sm">
                    <i className="fa-solid fa-cloud-arrow-up" /> Upload documents
                  </Link>
                )}
          </Empty>
        ) : view === 'grid' ? (
          <div className="card-body">
            <div className="item-grid">
              {page.items.map((d) => (
                <button key={d.id} className="item-tile" onClick={() => navigate(`/documents/${d.id}`)}>
                  <FileIcon type={d.fileType} />
                  <span className="info">
                    <span className="t d-block">{d.name}</span>
                    <span className="s d-block">
                      {d.department ?? '—'} · {formatSize(d.sizeBytes)} · {fmtDate(d.uploadedAt)}
                    </span>
                  </span>
                  <StatusBadge status={d.status} />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table doc-table">
              <thead>
                <tr>
                  {sortHeader('name', 'Document')}
                  {sortHeader('department', 'Department / Folder')}
                  <th>Status</th>
                  <th>Uploaded by</th>
                  {sortHeader('date', 'Uploaded')}
                  {sortHeader('size', 'Size')}
                  <th />
                </tr>
              </thead>
              <tbody>
                {page.items.map((d) => (
                  <tr key={d.id} className="clickable" onClick={() => navigate(`/documents/${d.id}`)}>
                    <td>
                      <div className="file-chip">
                        <FileIcon type={d.fileType} />
                        <div style={{ minWidth: 0 }}>
                          <Link className="name" to={`/documents/${d.id}`} onClick={(e) => e.stopPropagation()}>
                            {d.name}
                          </Link>
                          <div className="cell-sub">
                            {d.category ?? 'Uncategorized'}
                            {d.fileType && ` · ${d.fileType}`}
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
                      <div className="loc-main">{d.department ?? '—'}</div>
                      {d.folder && (
                        <div className="loc-sub">
                          <i className="fa-solid fa-folder" /> {d.folder}
                        </div>
                      )}
                    </td>
                    <td>
                      <StatusBadge status={d.status} />
                    </td>
                    <td>{d.uploadedBy ?? '—'}</td>
                    <td className="nowrap text-muted">{fmtDate(d.uploadedAt)}</td>
                    <td className="nowrap text-muted num">{formatSize(d.sizeBytes)}</td>
                    <td className="actions">
                      <button
                        className="btn btn-ghost btn-icon"
                        title="Preview"
                        onClick={(e) => {
                          e.stopPropagation();
                          openPreview(d.id);
                        }}
                      >
                        <i className="fa-regular fa-eye" />
                      </button>
                      {can('ARC.DOCUMENTS.DELETE') && (
                        <button
                          className="btn btn-ghost btn-icon text-danger"
                          title="Delete"
                          onClick={(e) => {
                            e.stopPropagation();
                            remove(d);
                          }}
                        >
                          <i className="fa-solid fa-trash-can" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {page && <Pagination {...page} onPage={(p) => patch({ page: String(p) })} />}
      </div>
    </>
  );
}

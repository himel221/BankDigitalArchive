import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { DocumentItem, Lookups, Page } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { usePreview } from '../components/PreviewModal';
import { ConfidentialBadge, Empty, ErrorState, FileIcon, Loading, PageHeader, Pagination, ReportButtons, ScopeBanner, StatusBadge } from '../components/ui';
import { fmtDate, formatSize } from '../utils/format';
import { paramsToObject, useApi } from '../utils/useApi';

const FILTER_KEYS = ['q', 'department', 'category', 'folder', 'status', 'fileType', 'dateFrom', 'dateTo'];

export default function Documents() {
  const { can } = useAuth();
  const { openPreview } = usePreview();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const query = paramsToObject(params);
  const view = params.get('view') ?? 'list';
  const sort = params.get('sort') ?? '-date';
  const lookups = useApi<Lookups>('/api/documents/lookups');
  const { data, error, loading, reload } = useApi<{ page: Page<DocumentItem>; scopeNotice?: string; filtersActive: boolean }>('/api/documents', {
    ...query,
    view: undefined,
  });

  const patch = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    if (!('page' in changes)) next.delete('page');
    setParams(next, { replace: true });
  };

  const sortHeader = (key: string, label: string) => {
    const active = sort === key || sort === `-${key}`;
    const nextSort = sort === key ? `-${key}` : key;
    return (
      <th>
        <a href="#" onClick={(e) => { e.preventDefault(); patch({ sort: nextSort }); }}>
          {label} <i className={`fa-solid ${!active ? 'fa-sort' : sort.startsWith('-') ? 'fa-sort-down' : 'fa-sort-up'}`} style={{ opacity: active ? 1 : 0.35 }} />
        </a>
      </th>
    );
  };

  const lk = lookups.data;
  const pending = params.get('status') === 'PENDING';
  const page = data?.page;
  const folders = lk?.folders.filter((f) => !params.get('department') || String(f.departmentId) === params.get('department')) ?? [];

  return (
    <>
      <PageHeader
        title={pending ? 'Approval queue' : 'Document register'}
        subtitle={pending ? 'Documents waiting for a checker. You cannot approve documents you uploaded yourself.' : 'Search, filter and open archived records.'}
        crumbs={[{ label: 'Workspace' }, { label: 'Documents' }]}
        actions={
          <>
            <ReportButtons module="document" exportCode="ARC.DOCUMENTS.EXPORT" printCode="ARC.DOCUMENTS.PRINT" query={{ ...query, view: undefined, page: undefined }} />
            {can('ARC.DOCUMENTS.CREATE') && <Link to="/upload" className="btn btn-primary btn-sm"><i className="fa-solid fa-cloud-arrow-up" /> Upload</Link>}
          </>
        }
      />
      <ScopeBanner notice={data?.scopeNotice ?? lk?.scopeNotice} />

      <div className="card">
        <div className="filter-bar">
          <div className="input-icon">
            <i className="fa-solid fa-magnifying-glass" />
            <input className="form-control" placeholder="Search name, description, department, category, folder…" defaultValue={params.get('q') ?? ''}
              key={params.get('q') ?? ''} onKeyDown={(e) => e.key === 'Enter' && patch({ q: (e.target as HTMLInputElement).value.trim() })} />
          </div>
          <select className="form-select" value={params.get('department') ?? ''} onChange={(e) => patch({ department: e.target.value, folder: null })}>
            <option value="">All departments</option>
            {lk?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <select className="form-select" value={params.get('folder') ?? ''} onChange={(e) => patch({ folder: e.target.value })}>
            <option value="">All folders</option>
            {folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
          <select className="form-select" value={params.get('category') ?? ''} onChange={(e) => patch({ category: e.target.value })}>
            <option value="">All categories</option>
            {lk?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select className="form-select" value={params.get('status') ?? ''} onChange={(e) => patch({ status: e.target.value })}>
            <option value="">All statuses</option>
            {lk?.statuses.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <select className="form-select" value={params.get('fileType') ?? ''} onChange={(e) => patch({ fileType: e.target.value })}>
            <option value="">All file types</option>
            <option value="PDF">PDF</option><option value="JPG">Images</option><option value="DOCX">Word</option>
            <option value="XLSX">Excel</option><option value="PPTX">PowerPoint</option><option value="MP4">Video</option>
            <option value="MP3">Audio</option><option value="TXT">Text</option><option value="CSV">CSV</option>
          </select>
          <input type="date" className="form-control" title="Uploaded from" value={params.get('dateFrom') ?? ''} onChange={(e) => patch({ dateFrom: e.target.value })} />
          <input type="date" className="form-control" title="Uploaded to" value={params.get('dateTo') ?? ''} onChange={(e) => patch({ dateTo: e.target.value })} />
          {FILTER_KEYS.some((k) => params.get(k)) && (
            <button className="btn btn-ghost btn-sm" onClick={() => setParams(new URLSearchParams(view !== 'list' ? { view } : {}))}>
              <i className="fa-solid fa-xmark" /> Clear
            </button>
          )}
          <div className="btn-group ml-auto">
            <button className={`btn btn-secondary btn-sm ${view === 'list' ? 'active' : ''}`} onClick={() => patch({ view: null, page: params.get('page') })} title="List view"><i className="fa-solid fa-list" /></button>
            <button className={`btn btn-secondary btn-sm ${view === 'grid' ? 'active' : ''}`} onClick={() => patch({ view: 'grid', page: params.get('page') })} title="Grid view"><i className="fa-solid fa-grip" /></button>
          </div>
        </div>

        {loading && !data ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : !page || page.items.length === 0 ? (
          <Empty icon="fa-regular fa-file" title={data?.filtersActive ? 'No documents match these filters' : 'No documents yet'}>
            {data?.filtersActive ? 'Try removing a filter.' : can('ARC.DOCUMENTS.CREATE') && <Link to="/upload" className="btn btn-primary btn-sm"><i className="fa-solid fa-cloud-arrow-up" /> Upload documents</Link>}
          </Empty>
        ) : view === 'grid' ? (
          <div className="card-body">
            <div className="item-grid">
              {page.items.map((d) => (
                <button key={d.id} className="item-tile" onClick={() => navigate(`/documents/${d.id}`)}>
                  <FileIcon type={d.fileType} />
                  <span className="info">
                    <span className="t d-block">{d.name}</span>
                    <span className="s d-block">{d.department ?? '—'} · {formatSize(d.sizeBytes)} · {fmtDate(d.uploadedAt)}</span>
                  </span>
                  <StatusBadge status={d.status} />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  {sortHeader('name', 'Document')}
                  {sortHeader('department', 'Department')}
                  <th>Folder</th>
                  <th>Status</th>
                  <th>Uploaded by</th>
                  {sortHeader('size', 'Size')}
                  {sortHeader('date', 'Uploaded')}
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
                          <Link className="name" to={`/documents/${d.id}`} onClick={(e) => e.stopPropagation()}>{d.name}</Link>
                          <div className="cell-sub">{d.category ?? 'Uncategorized'}{d.isConfidential && <> · <ConfidentialBadge /></>}</div>
                        </div>
                      </div>
                    </td>
                    <td>{d.department ?? '—'}</td>
                    <td>{d.folder ?? '—'}</td>
                    <td><StatusBadge status={d.status} /></td>
                    <td>{d.uploadedBy ?? '—'}</td>
                    <td className="nowrap text-muted">{formatSize(d.sizeBytes)}</td>
                    <td className="nowrap text-muted">{fmtDate(d.uploadedAt)}</td>
                    <td className="actions">
                      <button className="btn btn-ghost btn-icon" title="Preview" onClick={(e) => { e.stopPropagation(); openPreview(d.id); }}>
                        <i className="fa-regular fa-eye" />
                      </button>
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

import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { errorMessage, get } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Explorer } from '../components/Explorer';
import { useFeedback } from '../components/Feedback';
import { usePreview } from '../components/PreviewModal';
import { Empty, ErrorState, FileIcon, Kpi, Loading, PageHeader, ScopeBanner, StatusBadge } from '../components/ui';
import { ACTION_ICONS, fmtDate, fmtToday, formatSize, greeting, timeAgo } from '../utils/format';
import { useApi } from '../utils/useApi';
export default function Dashboard() {
  const { me, can } = useAuth();
  const { data, error, loading, reload } = useApi('/api/dashboard');
  const { openPreview } = usePreview();
  const navigate = useNavigate();
  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorState error={error} onRetry={reload} />;
  const k = data.kpis;
  return (
    <>
      <PageHeader
        title={`Good ${greeting()}, ${me?.firstName || me?.userName}`}
        subtitle={`${fmtToday()} · Here's what's happening in the archive.`}
        actions={
          <>
            {can('ARC.DOCUMENTS.VIEW') && (
              <Link to="/documents" className="btn btn-secondary">
                <i className="fa-solid fa-list" /> Document register
              </Link>
            )}
            {can('ARC.DOCUMENTS.CREATE') && (
              <Link to="/upload" className="btn btn-primary">
                <i className="fa-solid fa-cloud-arrow-up" /> Upload documents
              </Link>
            )}
          </>
        }
      />
      <ScopeBanner notice={data.scopeNotice} />

      <div className="kpi-grid">
        <Kpi
          icon="fa-file-lines"
          label="Total documents"
          value={k.totalDocuments.toLocaleString()}
          meta={
            k.growth !== null ? (
              <>
                <span className={k.growth >= 0 ? 'trend-up' : 'trend-down'}>
                  <i className={`fa-solid ${k.growth >= 0 ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down'}`} /> {k.growth}
                  %
                </span>{' '}
                vs last month
              </>
            ) : (
              'Archived & indexed'
            )
          }
        />
        <Kpi
          icon="fa-calendar-plus"
          tone="green"
          label="Added this month"
          value={k.thisMonth.toLocaleString()}
          meta="Current calendar month"
        />
        {k.pendingApproval !== null ? (
          <Kpi
            icon="fa-hourglass-half"
            tone="amber"
            label="Awaiting approval"
            value={k.pendingApproval}
            meta={k.pendingApproval > 0 ? 'Review the checker queue →' : 'Queue is clear'}
            to="/documents?status=PENDING"
          />
        ) : (
          <Kpi
            icon="fa-folder-tree"
            tone="amber"
            label="Departments · Folders"
            value={
              <>
                {k.departments}{' '}
                <span className="text-muted" style={{ fontWeight: 500 }}>
                  ·
                </span>{' '}
                {k.folders}
              </>
            }
            meta="Organised structure"
          />
        )}
        <Kpi
          icon="fa-hard-drive"
          tone="purple"
          label="Storage used"
          value={k.storage}
          meta="Across accessible records"
        />
      </div>

      {can('ARC.DOCUMENTS.VIEW') && <QuickSearch departments={data.departments} categories={data.categories} />}

      <div className="grid grid-main-side">
        <div style={{ minWidth: 0 }}>
          {can('ARC.DOCUMENTS.VIEW') && (
            <>
              <Explorer departments={data.departments} />
              <div className="card">
                <div className="card-header">
                  <div className="card-title">
                    <i className="fa-solid fa-clock" /> Recently uploaded
                  </div>
                  <Link to="/documents" className="btn btn-ghost btn-sm">
                    View all <i className="fa-solid fa-arrow-right" />
                  </Link>
                </div>
                {data.recentUploads.length ? (
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Document</th>
                          <th>Department</th>
                          <th>Status</th>
                          <th>Uploaded by</th>
                          <th>Date</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {data.recentUploads.map((d) => (
                          <tr key={d.id} className="clickable" onClick={() => navigate(`/documents/${d.id}`)}>
                            <td>
                              <div className="file-chip">
                                <FileIcon type={d.fileType} />
                                <div style={{ minWidth: 0 }}>
                                  <Link className="name" to={`/documents/${d.id}`} onClick={(e) => e.stopPropagation()}>
                                    {d.name}
                                  </Link>
                                  <div className="cell-sub">
                                    {d.category ?? 'Uncategorized'} · {formatSize(d.sizeBytes)}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td>{d.department ?? '—'}</td>
                            <td>
                              <StatusBadge status={d.status} />
                            </td>
                            <td>{d.uploadedBy ?? '—'}</td>
                            <td className="nowrap text-muted">{fmtDate(d.uploadedAt)}</td>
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
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty icon="fa-regular fa-file" title="No documents yet">
                    {can('ARC.DOCUMENTS.CREATE') && (
                      <Link to="/upload" className="btn btn-primary btn-sm">
                        <i className="fa-solid fa-cloud-arrow-up" /> Upload the first document
                      </Link>
                    )}
                  </Empty>
                )}
              </div>
            </>
          )}
        </div>

        <div style={{ minWidth: 0 }}>
          {data.security && (
            <div className="card mb-4">
              <div className="card-header">
                <div className="card-title">
                  <i className="fa-solid fa-shield-halved" /> Security · last 24h
                </div>
                <Link to="/logs/login" className="btn btn-ghost btn-sm">
                  Login log
                </Link>
              </div>
              <div className="card-body">
                <div className="dl">
                  <div className="dl-row">
                    <dt>Successful sign-ins</dt>
                    <dd className="text-success">{data.security.logins}</dd>
                  </div>
                  <div className="dl-row">
                    <dt>Failed attempts</dt>
                    <dd className={data.security.failed ? 'text-warning' : ''}>{data.security.failed}</dd>
                  </div>
                  <div className="dl-row">
                    <dt>Account lockouts</dt>
                    <dd className={data.security.lockouts ? 'text-danger' : ''}>{data.security.lockouts}</dd>
                  </div>
                  <div className="dl-row">
                    <dt>Active sessions now</dt>
                    <dd>{data.security.activeSessions}</dd>
                  </div>
                </div>
              </div>
            </div>
          )}

          {data.statuses.length > 0 && (
            <div className="card mb-4">
              <div className="card-header">
                <div className="card-title">
                  <i className="fa-solid fa-list-check" /> Records by status
                </div>
              </div>
              <div className="card-body">
                <div className="status-strip">
                  {data.statuses.map((s) => (
                    <Link key={s.status} to={`/documents?status=${s.status}`} className="status-cell">
                      <StatusBadge status={s.status} label={s.label} />
                      <strong>{s.count}</strong>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          )}

          {data.fileTypes.length > 0 && (
            <div className="card mb-4">
              <div className="card-header">
                <div className="card-title">
                  <i className="fa-solid fa-chart-simple" /> Documents by type
                </div>
              </div>
              <div className="card-body">
                <div className="bar-list">
                  {data.fileTypes.map((r) => (
                    <div className="bar-row" key={r.type}>
                      <div className="bar-label">
                        <span>{r.type}</span>
                        <span>
                          {r.count} · {r.pct}%
                        </span>
                      </div>
                      <div className="bar">
                        <span style={{ width: `${r.pct}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <i className="fa-solid fa-clock-rotate-left" />{' '}
                {data.activityScope === 'all' ? 'Recent activity' : 'My recent activity'}
              </div>
              {can('AUD.ACTIVITY_LOG.VIEW') && (
                <Link to="/logs/activity" className="btn btn-ghost btn-sm">
                  View log
                </Link>
              )}
            </div>
            {data.activity.length ? (
              <ul className="feed">
                {data.activity.map((l) => (
                  <li key={l.id}>
                    <span className={`feed-icon act-${l.action}`}>
                      <i className={`fa-solid ${ACTION_ICONS[l.action] ?? 'fa-circle'}`} />
                    </span>
                    <div className="feed-body">
                      <div>
                        <span className="who">{l.userName || 'System'}</span>{' '}
                        <span className="text-2">{l.description}</span>
                      </div>
                      <div className="feed-time">
                        {timeAgo(l.createdAt)}
                        {l.module ? ` · ${l.module}` : ''}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No activity recorded yet" />
            )}
          </div>
        </div>
      </div>
    </>
  );
}
function QuickSearch({ departments, categories }) {
  const { toast } = useFeedback();
  const { can } = useAuth();
  const { openPreview } = usePreview();
  const [params] = useSearchParams();
  const urlQ = params.get('q') ?? '';
  const [q, setQ] = useState(urlQ);
  const [dept, setDept] = useState('');
  const [type, setType] = useState('');
  const [results, setResults] = useState(null);
  const [folders, setFolders] = useState([]);
  const [busy, setBusy] = useState(false);
  void categories;
  const search = async (override) => {
    const term = (typeof override === 'string' ? override : q).trim();
    if (!term && !dept && !type) {
      toast('Enter a search term or choose a filter', 'warning');
      return;
    }
    setBusy(true);
    try {
      const [r, f] = await Promise.all([
        get('/api/documents/search', { q: term, department: dept, fileType: type }),
        // customer name / A/C number folders are found straight from their folder name
        term && can('ARC.FOLDERS.VIEW')
          ? get('/api/folders', { search: term, department: dept, pageSize: 30 })
          : Promise.resolve(null),
      ]);
      setResults(r.documents);
      setFolders(f?.page.items ?? []);
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  // A search typed in the top bar while on the dashboard arrives as ?q=… and runs here.
  useEffect(() => {
    setQ(urlQ);
    if (urlQ) search(urlQ);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlQ]);
  const clear = () => {
    setQ('');
    setDept('');
    setType('');
    setResults(null);
    setFolders([]);
  };
  return (
    <div className="card mb-6">
      <div className="filter-bar" style={{ borderBottom: 0 }}>
        <div className="input-icon">
          <i className="fa-solid fa-magnifying-glass" />
          <input
            className="form-control"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && search()}
            placeholder="Search customer name, A/C number, document, folder, department…"
          />
        </div>
        <select className="form-select" value={dept} onChange={(e) => setDept(e.target.value)}>
          <option value="">All departments</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <select className="form-select" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">All file types</option>
          <option value="PDF">PDF</option>
          <option value="JPG">Images</option>
          <option value="MP4">Video</option>
          <option value="DOCX">Word</option>
          <option value="XLSX">Excel</option>
          <option value="PPTX">PowerPoint</option>
        </select>
        <button className="btn btn-primary btn-sm" onClick={() => search()} disabled={busy}>
          <i className={`fa-solid ${busy ? 'fa-circle-notch spin' : 'fa-magnifying-glass'}`} /> Search
        </button>
        <button className="btn btn-ghost btn-sm" onClick={clear}>
          Clear
        </button>
      </div>
      {results && (
        <div style={{ borderTop: '1px solid var(--border)' }}>
          {folders.length > 0 && (
            <>
              <div className="card-header" style={{ borderBottom: 0, paddingBottom: 0 }}>
                <div className="card-title">
                  <i className="fa-solid fa-folder-tree" /> Customer / A/C &amp; folders
                </div>
                <span className="text-sm text-muted">
                  {folders.length} folder{folders.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="card-body">
                <div className="item-grid">
                  {folders.map((f) => (
                    <Link key={f.id} to={`/folders/${f.id}`} className="item-tile">
                      <span className="folder-glyph">
                        <i className="fa-solid fa-folder" />
                      </span>
                      <span className="info">
                        <span className="t d-block">{f.name}</span>
                        <span className="s d-block">
                          {[f.department, f.parent, `${f.documents} file${f.documents === 1 ? '' : 's'}`]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                      <i className="fa-solid fa-arrow-right chev" />
                    </Link>
                  ))}
                </div>
              </div>
            </>
          )}
          <div className="card-header" style={{ borderBottom: 0, paddingBottom: 0 }}>
            <div className="card-title">
              <i className="fa-solid fa-magnifying-glass" /> Documents
            </div>
            <span className="text-sm text-muted">
              {results.length} result{results.length === 1 ? '' : 's'}
              {results.length >= 200 ? ' (first 200)' : ''}
            </span>
          </div>
          <div className="card-body">
            {results.length === 0 ? (
              <Empty icon="fa-solid fa-magnifying-glass" title="No matching documents">
                Try different keywords or filters.
              </Empty>
            ) : (
              <div className="item-grid">
                {results.map((d) => (
                  <button key={d.id} type="button" className="item-tile" onClick={() => openPreview(d.id)}>
                    <FileIcon type={d.fileType} />
                    <span className="info">
                      <span className="t d-block">{d.name}</span>
                      <span className="s d-block">
                        {[d.department, d.category, d.folder].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <i className="fa-regular fa-eye chev" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

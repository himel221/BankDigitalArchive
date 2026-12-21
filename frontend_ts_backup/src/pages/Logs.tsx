import { Fragment, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Page } from '../api/types';
import { ActionBadge, Empty, ErrorState, Kpi, Loading, PageHeader, Pagination, ReportButtons } from '../components/ui';
import { fmtDateTime } from '../utils/format';
import { paramsToObject, useApi } from '../utils/useApi';

function useFilters() {
  const [params, setParams] = useSearchParams();
  const patch = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    if (k !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };
  return { params, patch, clear: () => setParams({}, { replace: true }), query: paramsToObject(params) };
}

/* ============================================================================ activity log */
interface ActivityRow {
  id: number; userId?: number | null; userName: string; action: string; module: string; entityName?: string | null; entityId?: number | null;
  entityLabel?: string | null; description?: string | null; changesJson?: string | null; status: string; ipAddress?: string | null;
  userAgent?: string | null; requestMethod?: string | null; requestPath?: string | null; createdAt: string;
}

export function ActivityLog() {
  const { params, patch, clear, query } = useFilters();
  const { data, error, loading, reload } = useApi<{
    page: Page<ActivityRow>;
    stats: { today: number; uploads: number; downloads: number; denied: number };
    actions: { value: string; label: string }[];
    modules: string[];
    users: { id: number; userName: string }[];
  }>('/api/logs/activity', query);
  const [open, setOpen] = useState<number | null>(null);
  const filtersActive = ['q', 'user', 'action', 'module', 'status', 'dateFrom', 'dateTo'].some((k) => params.get(k));

  return (
    <>
      <PageHeader title="Activity Log" subtitle="Immutable audit trail of every significant action." crumbs={[{ label: 'Audit & Compliance' }, { label: 'Activity Log' }]}
        actions={<ReportButtons module="activity_log" exportCode="AUD.ACTIVITY_LOG.EXPORT" printCode="AUD.ACTIVITY_LOG.PRINT" query={query} />} />
      {data && (
        <div className="kpi-grid">
          <Kpi icon="fa-bolt" label="Events · last 24h" value={data.stats.today} />
          <Kpi icon="fa-cloud-arrow-up" tone="green" label="Uploads · 24h" value={data.stats.uploads} />
          <Kpi icon="fa-download" tone="amber" label="Downloads · 24h" value={data.stats.downloads} />
          <Kpi icon="fa-ban" tone="red" label="Access denied · 24h" value={data.stats.denied} to="/logs/activity?action=ACCESS_DENIED" />
        </div>
      )}
      <div className="card">
        <div className="filter-bar">
          <div className="input-icon">
            <i className="fa-solid fa-magnifying-glass" />
            <input className="form-control" placeholder="Search description, object, user, IP…" defaultValue={params.get('q') ?? ''} key={params.get('q') ?? ''}
              onKeyDown={(e) => e.key === 'Enter' && patch('q', (e.target as HTMLInputElement).value.trim())} />
          </div>
          <select className="form-select" value={params.get('user') ?? ''} onChange={(e) => patch('user', e.target.value)}>
            <option value="">All users</option>
            {data?.users.map((u) => <option key={u.id} value={u.id}>{u.userName}</option>)}
          </select>
          <select className="form-select" value={params.get('action') ?? ''} onChange={(e) => patch('action', e.target.value)}>
            <option value="">All actions</option>
            {data?.actions.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
          </select>
          <select className="form-select" value={params.get('module') ?? ''} onChange={(e) => patch('module', e.target.value)}>
            <option value="">All modules</option>
            {data?.modules.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <select className="form-select" value={params.get('status') ?? ''} onChange={(e) => patch('status', e.target.value)}>
            <option value="">Any result</option><option value="SUCCESS">Success</option><option value="FAILED">Failed</option>
          </select>
          <input type="date" className="form-control" value={params.get('dateFrom') ?? ''} onChange={(e) => patch('dateFrom', e.target.value)} title="From" />
          <input type="date" className="form-control" value={params.get('dateTo') ?? ''} onChange={(e) => patch('dateTo', e.target.value)} title="To" />
          {filtersActive && <button className="btn btn-ghost btn-sm" onClick={clear}><i className="fa-solid fa-xmark" /> Clear</button>}
        </div>
        {loading && !data ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : !data?.page.items.length ? (
          <Empty icon="fa-solid fa-clock-rotate-left" title="No entries match" />
        ) : (
          <div className="table-wrap">
            <table className="table table-compact">
              <thead><tr><th>Timestamp</th><th>User</th><th>Action</th><th>Module</th><th>Description</th><th>Result</th><th>IP address</th><th /></tr></thead>
              <tbody>
                {data.page.items.map((l) => (
                  <Fragment key={l.id}>
                    <tr className="clickable" onClick={() => setOpen(open === l.id ? null : l.id)}>
                      <td className="nowrap">{fmtDateTime(l.createdAt)}</td>
                      <td className="fw-600">{l.userName || 'System'}</td>
                      <td><ActionBadge action={l.action} /></td>
                      <td>{l.module}</td>
                      <td className="text-2" style={{ maxWidth: 420 }}>{l.description}</td>
                      <td>{l.status === 'SUCCESS' ? <span className="text-success"><i className="fa-solid fa-check" /></span> : <span className="badge badge-danger">Failed</span>}</td>
                      <td><code>{l.ipAddress ?? '—'}</code></td>
                      <td className="actions"><i className={`fa-solid fa-chevron-${open === l.id ? 'up' : 'down'} text-muted`} /></td>
                    </tr>
                    {open === l.id && (
                      <tr className="detail-row">
                        <td colSpan={8}>
                          <div className="log-detail">
                            <div><span className="k">Object</span>{l.entityName ? `${l.entityName} #${l.entityId ?? ''} · ${l.entityLabel ?? ''}` : '—'}</div>
                            <div><span className="k">Request</span><code>{l.requestMethod} {l.requestPath}</code></div>
                            <div><span className="k">Browser</span><span className="text-xs">{l.userAgent || '—'}</span></div>
                            {l.changesJson && <div className="span-all"><span className="k">Changes</span><Changes json={l.changesJson} /></div>}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pagination {...data.page} onPage={(p) => patch('page', String(p))} />}
      </div>
    </>
  );
}

function Changes({ json }: { json: string }) {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(json);
  } catch {
    return <code>{json}</code>;
  }
  return (
    <table className="changes">
      <tbody>
        {Object.entries(parsed).map(([k, v]) => (
          <tr key={k}>
            <td className="fw-600">{k}</td>
            {Array.isArray(v) && v.length === 2 && !['added', 'removed', 'expiryChanged'].includes(k) ? (
              <td><span className="old">{String(v[0] ?? '∅')}</span> <i className="fa-solid fa-arrow-right text-muted" /> <span className="new">{String(v[1] ?? '∅')}</span></td>
            ) : (
              <td>{Array.isArray(v) ? (v.length ? v.join('; ') : '—') : typeof v === 'object' && v ? JSON.stringify(v) : String(v)}</td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* ============================================================================ login log */
interface LoginRow {
  id: number; userName: string; event: string; reason?: string | null; ipAddress?: string | null; browser?: string | null; os?: string | null;
  device?: string | null; userAgent?: string | null; createdAt: string;
}

export function LoginLog() {
  const { params, patch, clear, query } = useFilters();
  const { data, error, loading, reload } = useApi<{
    page: Page<LoginRow>;
    stats: { success: number; failed: number; locked: number; uniqueUsers: number };
    suspiciousIps: { ip: string; count: number }[];
    events: { value: string; label: string }[];
  }>('/api/logs/login', query);
  const filtersActive = ['q', 'event', 'result', 'dateFrom', 'dateTo'].some((k) => params.get(k));

  return (
    <>
      <PageHeader title="Login Log" subtitle="Sign-ins, sign-outs, failures, lockouts and session timeouts." crumbs={[{ label: 'Audit & Compliance' }, { label: 'Login Log' }]}
        actions={<ReportButtons module="login_log" exportCode="AUD.LOGIN_LOG.EXPORT" printCode="AUD.LOGIN_LOG.PRINT" query={query} />} />
      {data && (
        <div className="kpi-grid">
          <Kpi icon="fa-right-to-bracket" tone="green" label="Successful · 24h" value={data.stats.success} />
          <Kpi icon="fa-triangle-exclamation" tone="amber" label="Failed · 24h" value={data.stats.failed} to="/logs/login?result=failed" />
          <Kpi icon="fa-lock" tone="red" label="Lockouts · 24h" value={data.stats.locked} />
          <Kpi icon="fa-users" label="Unique users · 24h" value={data.stats.uniqueUsers} />
        </div>
      )}
      {data && data.suspiciousIps.length > 0 && (
        <div className="alert alert-warning">
          <i className="fa-solid fa-user-secret" />
          <div className="alert-body">
            <strong>Suspicious sources (3+ failed sign-ins in 24h):</strong>{' '}
            {data.suspiciousIps.map((s, i) => (
              <span key={s.ip}>{i > 0 && ', '}<button className="btn btn-ghost btn-xs" onClick={() => patch('q', s.ip)}><code>{s.ip}</code> ({s.count})</button></span>
            ))}
          </div>
        </div>
      )}
      <div className="card">
        <div className="filter-bar">
          <div className="input-icon">
            <i className="fa-solid fa-magnifying-glass" />
            <input className="form-control" placeholder="Search username, IP, browser, reason…" defaultValue={params.get('q') ?? ''} key={params.get('q') ?? ''}
              onKeyDown={(e) => e.key === 'Enter' && patch('q', (e.target as HTMLInputElement).value.trim())} />
          </div>
          <select className="form-select" value={params.get('event') ?? ''} onChange={(e) => patch('event', e.target.value)}>
            <option value="">All events</option>
            {data?.events.map((ev) => <option key={ev.value} value={ev.value}>{ev.label}</option>)}
          </select>
          <select className="form-select" value={params.get('result') ?? ''} onChange={(e) => patch('result', e.target.value)}>
            <option value="">Any result</option><option value="success">Successful sign-ins</option><option value="failed">Failures &amp; lockouts</option>
          </select>
          <input type="date" className="form-control" value={params.get('dateFrom') ?? ''} onChange={(e) => patch('dateFrom', e.target.value)} />
          <input type="date" className="form-control" value={params.get('dateTo') ?? ''} onChange={(e) => patch('dateTo', e.target.value)} />
          {filtersActive && <button className="btn btn-ghost btn-sm" onClick={clear}><i className="fa-solid fa-xmark" /> Clear</button>}
        </div>
        {loading && !data ? <Loading /> : error ? <ErrorState error={error} onRetry={reload} /> : !data?.page.items.length ? (
          <Empty icon="fa-solid fa-right-to-bracket" title="No entries match" />
        ) : (
          <div className="table-wrap">
            <table className="table table-compact">
              <thead><tr><th>Timestamp</th><th>Username</th><th>Event</th><th>Reason</th><th>IP address</th><th>Browser</th><th>OS</th><th>Device</th></tr></thead>
              <tbody>
                {data.page.items.map((l) => (
                  <tr key={l.id}>
                    <td className="nowrap">{fmtDateTime(l.createdAt)}</td>
                    <td className="fw-600">{l.userName}</td>
                    <td><ActionBadge action={l.event} /></td>
                    <td className="text-2">{l.reason ?? ''}</td>
                    <td><code>{l.ipAddress ?? '—'}</code></td>
                    <td>{l.browser}</td><td>{l.os}</td><td>{l.device}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pagination {...data.page} onPage={(p) => patch('page', String(p))} />}
      </div>
    </>
  );
}

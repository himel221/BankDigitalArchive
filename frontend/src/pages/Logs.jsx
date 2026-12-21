import { Fragment, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { del, errorMessage, post } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useFeedback } from '../components/Feedback';
import { ActionBadge, Empty, ErrorState, Kpi, Loading, PageHeader, Pagination, ReportButtons } from '../components/ui';
import { fmtDateTime } from '../utils/format';
import { paramsToObject, useApi } from '../utils/useApi';
function useFilters() {
  const [params, setParams] = useSearchParams();
  const patch = (k, v) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };
  return { params, patch, clear: () => setParams({}, { replace: true }), query: paramsToObject(params) };
}
/** Ticking rows and deleting them in one go (or every entry matching the current filters). */
function useBulk(kind, query, items, total, reload) {
  const { toast, confirm } = useFeedback();
  const [selected, setSelected] = useState(() => new Set());
  const filterKey = JSON.stringify(query);
  useEffect(() => setSelected(new Set()), [filterKey]);
  const ids = items.map((l) => l.id);
  const allOnPage = ids.length > 0 && ids.every((id) => selected.has(id));
  const toggle = (id) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const togglePage = () => setSelected(allOnPage ? new Set() : new Set(ids));
  const run = async (all) => {
    const count = all ? total : selected.size;
    const ok = await confirm({
      title: all ? `Delete all ${count} matching entries` : `Delete ${count} selected entr${count === 1 ? 'y' : 'ies'}`,
      danger: true,
      confirmLabel: `Delete ${count}`,
      message: all
        ? `Permanently delete all ${count} entries that match the current filters, on every page? This cannot be undone. The deletion itself will be recorded in the activity log.`
        : `Permanently delete the ${count} selected entr${count === 1 ? 'y' : 'ies'}? This cannot be undone. The deletion itself will be recorded in the activity log.`,
    });
    if (!ok) return;
    try {
      const r = await post(`/api/logs/${kind}/bulk-delete?${new URLSearchParams(query)}`, { ids: [...selected], all });
      toast(r.message, 'success');
      setSelected(new Set());
      reload();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  return { selected, toggle, togglePage, allOnPage, run, clear: () => setSelected(new Set()) };
}
function BulkBar({ bulk, total, pageCount }) {
  if (bulk.selected.size === 0) return null;
  return (
    <div className="result-bar" style={{ background: 'var(--primary-soft)', color: 'var(--text)' }}>
      <span>
        <strong>{bulk.selected.size}</strong> selected
      </span>
      {bulk.allOnPage && total > pageCount && (
        <button className="btn btn-ghost btn-xs" onClick={() => bulk.run(true)}>
          Delete all {total} matching entries (every page)
        </button>
      )}
      <button className="btn btn-danger btn-xs" onClick={() => bulk.run(false)}>
        <i className="fa-solid fa-trash-can" /> Delete selected
      </button>
      <button className="btn btn-ghost btn-xs" onClick={bulk.clear}>
        Clear selection
      </button>
    </div>
  );
}
function useDeleteEntry(kind, reload) {
  const { toast, confirm } = useFeedback();
  return async (id, summary) => {
    const ok = await confirm({
      title: 'Delete log entry',
      danger: true,
      confirmLabel: 'Delete',
      message: `Permanently delete this entry (${summary})? The deletion itself will be recorded in the activity log.`,
    });
    if (!ok) return;
    try {
      const r = await del(`/api/logs/${kind}/${id}`);
      toast(r.message, 'success');
      reload();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
}
export function ActivityLog() {
  const { params, patch, clear, query } = useFilters();
  const { data, error, loading, reload } = useApi('/api/logs/activity', query);
  const { can } = useAuth();
  const removeEntry = useDeleteEntry('activity', reload);
  const bulk = useBulk('activity', query, data?.page.items ?? [], data?.page.total ?? 0, reload);
  const canDelete = can('AUD.ACTIVITY_LOG.DELETE');
  const [open, setOpen] = useState(null);
  const filtersActive = ['q', 'user', 'action', 'module', 'status', 'dateFrom', 'dateTo'].some((k) => params.get(k));
  return (
    <>
      <PageHeader
        title="Activity Log"
        subtitle="Immutable audit trail of every significant action."
        crumbs={[{ label: 'Audit & Compliance' }, { label: 'Activity Log' }]}
        actions={
          <ReportButtons
            module="activity_log"
            exportCode="AUD.ACTIVITY_LOG.EXPORT"
            printCode="AUD.ACTIVITY_LOG.PRINT"
            query={query}
          />
        }
      />
      {data && (
        <div className="kpi-grid">
          <Kpi icon="fa-bolt" label="Events · last 24h" value={data.stats.today} />
          <Kpi icon="fa-cloud-arrow-up" tone="green" label="Uploads · 24h" value={data.stats.uploads} />
          <Kpi icon="fa-download" tone="amber" label="Downloads · 24h" value={data.stats.downloads} />
          <Kpi
            icon="fa-ban"
            tone="red"
            label="Access denied · 24h"
            value={data.stats.denied}
            to="/logs/activity?action=ACCESS_DENIED"
          />
        </div>
      )}
      <div className="card">
        <div className="filter-bar">
          <div className="input-icon">
            <i className="fa-solid fa-magnifying-glass" />
            <input
              className="form-control"
              placeholder="Search description, object, user, IP…"
              defaultValue={params.get('q') ?? ''}
              key={params.get('q') ?? ''}
              onKeyDown={(e) => e.key === 'Enter' && patch('q', e.target.value.trim())}
            />
          </div>
          <select
            className="form-select"
            value={params.get('user') ?? ''}
            onChange={(e) => patch('user', e.target.value)}
          >
            <option value="">All users</option>
            {data?.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.userName}
              </option>
            ))}
          </select>
          <select
            className="form-select"
            value={params.get('action') ?? ''}
            onChange={(e) => patch('action', e.target.value)}
          >
            <option value="">All actions</option>
            {data?.actions.map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
          </select>
          <select
            className="form-select"
            value={params.get('module') ?? ''}
            onChange={(e) => patch('module', e.target.value)}
          >
            <option value="">All modules</option>
            {data?.modules.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <select
            className="form-select"
            value={params.get('status') ?? ''}
            onChange={(e) => patch('status', e.target.value)}
          >
            <option value="">Any result</option>
            <option value="SUCCESS">Success</option>
            <option value="FAILED">Failed</option>
          </select>
          <input
            type="date"
            className="form-control"
            value={params.get('dateFrom') ?? ''}
            onChange={(e) => patch('dateFrom', e.target.value)}
            title="From"
          />
          <input
            type="date"
            className="form-control"
            value={params.get('dateTo') ?? ''}
            onChange={(e) => patch('dateTo', e.target.value)}
            title="To"
          />
          {filtersActive && (
            <button className="btn btn-ghost btn-sm" onClick={clear}>
              <i className="fa-solid fa-xmark" /> Clear
            </button>
          )}
        </div>
        {loading && !data ? (
          <Loading />
        ) : error ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !data?.page.items.length ? (
          <Empty icon="fa-solid fa-clock-rotate-left" title="No entries match" />
        ) : (
          <div className="table-wrap">
            {canDelete && <BulkBar bulk={bulk} total={data.page.total} pageCount={data.page.items.length} />}
            <table className="table table-compact">
              <thead>
                <tr>
                  {canDelete && (
                    <th style={{ width: 36 }}>
                      <input type="checkbox" checked={bulk.allOnPage} onChange={bulk.togglePage} aria-label="Select all on this page" />
                    </th>
                  )}
                  <th>Timestamp</th>
                  <th>User</th>
                  <th>Action</th>
                  <th>Module</th>
                  <th>Description</th>
                  <th>Result</th>
                  <th>IP address</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.page.items.map((l) => (
                  <Fragment key={l.id}>
                    <tr className="clickable" onClick={() => setOpen(open === l.id ? null : l.id)}>
                      {canDelete && (
                        <td onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={bulk.selected.has(l.id)}
                            onChange={() => bulk.toggle(l.id)}
                            aria-label="Select entry"
                          />
                        </td>
                      )}
                      <td className="nowrap">{fmtDateTime(l.createdAt)}</td>
                      <td className="fw-600">{l.userName || 'System'}</td>
                      <td>
                        <ActionBadge action={l.action} />
                      </td>
                      <td>{l.module}</td>
                      <td className="text-2" style={{ maxWidth: 420 }}>
                        {l.description}
                      </td>
                      <td>
                        {l.status === 'SUCCESS' ? (
                          <span className="text-success">
                            <i className="fa-solid fa-check" />
                          </span>
                        ) : (
                          <span className="badge badge-danger">Failed</span>
                        )}
                      </td>
                      <td>
                        <code>{l.ipAddress ?? '—'}</code>
                      </td>
                      <td className="actions">
                        {can('AUD.ACTIVITY_LOG.DELETE') && (
                          <button
                            className="btn btn-ghost btn-icon text-danger"
                            title="Delete entry"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeEntry(l.id, `${l.action} · ${l.userName || 'System'} · ${fmtDateTime(l.createdAt)}`);
                            }}
                          >
                            <i className="fa-solid fa-trash-can" />
                          </button>
                        )}
                        <i className={`fa-solid fa-chevron-${open === l.id ? 'up' : 'down'} text-muted`} />
                      </td>
                    </tr>
                    {open === l.id && (
                      <tr className="detail-row">
                        <td colSpan={canDelete ? 9 : 8}>
                          <div className="log-detail">
                            <div>
                              <span className="k">Object</span>
                              {l.entityName ? `${l.entityName} #${l.entityId ?? ''} · ${l.entityLabel ?? ''}` : '—'}
                            </div>
                            <div>
                              <span className="k">Request</span>
                              <code>
                                {l.requestMethod} {l.requestPath}
                              </code>
                            </div>
                            <div>
                              <span className="k">Browser</span>
                              <span className="text-xs">{l.userAgent || '—'}</span>
                            </div>
                            {l.changesJson && (
                              <div className="span-all">
                                <span className="k">Changes</span>
                                <Changes json={l.changesJson} />
                              </div>
                            )}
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
function Changes({ json }) {
  let parsed;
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
              <td>
                <span className="old">{String(v[0] ?? '∅')}</span> <i className="fa-solid fa-arrow-right text-muted" />{' '}
                <span className="new">{String(v[1] ?? '∅')}</span>
              </td>
            ) : (
              <td>
                {Array.isArray(v)
                  ? v.length
                    ? v.join('; ')
                    : '—'
                  : typeof v === 'object' && v
                    ? JSON.stringify(v)
                    : String(v)}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
export function LoginLog() {
  const { params, patch, clear, query } = useFilters();
  const { data, error, loading, reload } = useApi('/api/logs/login', query);
  const { can } = useAuth();
  const removeEntry = useDeleteEntry('login', reload);
  const bulk = useBulk('login', query, data?.page.items ?? [], data?.page.total ?? 0, reload);
  const canDelete = can('AUD.LOGIN_LOG.DELETE');
  const filtersActive = ['q', 'event', 'result', 'dateFrom', 'dateTo'].some((k) => params.get(k));
  return (
    <>
      <PageHeader
        title="Login Log"
        subtitle="Sign-ins, sign-outs, failures, lockouts and session timeouts."
        crumbs={[{ label: 'Audit & Compliance' }, { label: 'Login Log' }]}
        actions={
          <ReportButtons
            module="login_log"
            exportCode="AUD.LOGIN_LOG.EXPORT"
            printCode="AUD.LOGIN_LOG.PRINT"
            query={query}
          />
        }
      />
      {data && (
        <div className="kpi-grid">
          <Kpi icon="fa-right-to-bracket" tone="green" label="Successful · 24h" value={data.stats.success} />
          <Kpi
            icon="fa-triangle-exclamation"
            tone="amber"
            label="Failed · 24h"
            value={data.stats.failed}
            to="/logs/login?result=failed"
          />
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
              <span key={s.ip}>
                {i > 0 && ', '}
                <button className="btn btn-ghost btn-xs" onClick={() => patch('q', s.ip)}>
                  <code>{s.ip}</code> ({s.count})
                </button>
              </span>
            ))}
          </div>
        </div>
      )}
      <div className="card">
        <div className="filter-bar">
          <div className="input-icon">
            <i className="fa-solid fa-magnifying-glass" />
            <input
              className="form-control"
              placeholder="Search username, IP, browser, reason…"
              defaultValue={params.get('q') ?? ''}
              key={params.get('q') ?? ''}
              onKeyDown={(e) => e.key === 'Enter' && patch('q', e.target.value.trim())}
            />
          </div>
          <select
            className="form-select"
            value={params.get('event') ?? ''}
            onChange={(e) => patch('event', e.target.value)}
          >
            <option value="">All events</option>
            {data?.events.map((ev) => (
              <option key={ev.value} value={ev.value}>
                {ev.label}
              </option>
            ))}
          </select>
          <select
            className="form-select"
            value={params.get('result') ?? ''}
            onChange={(e) => patch('result', e.target.value)}
          >
            <option value="">Any result</option>
            <option value="success">Successful sign-ins</option>
            <option value="failed">Failures &amp; lockouts</option>
          </select>
          <input
            type="date"
            className="form-control"
            value={params.get('dateFrom') ?? ''}
            onChange={(e) => patch('dateFrom', e.target.value)}
          />
          <input
            type="date"
            className="form-control"
            value={params.get('dateTo') ?? ''}
            onChange={(e) => patch('dateTo', e.target.value)}
          />
          {filtersActive && (
            <button className="btn btn-ghost btn-sm" onClick={clear}>
              <i className="fa-solid fa-xmark" /> Clear
            </button>
          )}
        </div>
        {loading && !data ? (
          <Loading />
        ) : error ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !data?.page.items.length ? (
          <Empty icon="fa-solid fa-right-to-bracket" title="No entries match" />
        ) : (
          <div className="table-wrap">
            {canDelete && <BulkBar bulk={bulk} total={data.page.total} pageCount={data.page.items.length} />}
            <table className="table table-compact">
              <thead>
                <tr>
                  {canDelete && (
                    <th style={{ width: 36 }}>
                      <input type="checkbox" checked={bulk.allOnPage} onChange={bulk.togglePage} aria-label="Select all on this page" />
                    </th>
                  )}
                  <th>Timestamp</th>
                  <th>Username</th>
                  <th>Event</th>
                  <th>Reason</th>
                  <th>IP address</th>
                  <th>Browser</th>
                  <th>OS</th>
                  <th>Device</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.page.items.map((l) => (
                  <tr key={l.id}>
                    {canDelete && (
                      <td>
                        <input
                          type="checkbox"
                          checked={bulk.selected.has(l.id)}
                          onChange={() => bulk.toggle(l.id)}
                          aria-label="Select entry"
                        />
                      </td>
                    )}
                    <td className="nowrap">{fmtDateTime(l.createdAt)}</td>
                    <td className="fw-600">{l.userName}</td>
                    <td>
                      <ActionBadge action={l.event} />
                    </td>
                    <td className="text-2">{l.reason ?? ''}</td>
                    <td>
                      <code>{l.ipAddress ?? '—'}</code>
                    </td>
                    <td>{l.browser}</td>
                    <td>{l.os}</td>
                    <td>{l.device}</td>
                    <td className="actions">
                      {can('AUD.LOGIN_LOG.DELETE') && (
                        <button
                          className="btn btn-ghost btn-icon text-danger"
                          title="Delete entry"
                          onClick={() => removeEntry(l.id, `${l.event} · ${l.userName} · ${fmtDateTime(l.createdAt)}`)}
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
        {data && <Pagination {...data.page} onPage={(p) => patch('page', String(p))} />}
      </div>
    </>
  );
}

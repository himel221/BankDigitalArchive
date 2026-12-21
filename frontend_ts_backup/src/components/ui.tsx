import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { downloadFile, errorMessage, type Query } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { ACTION_ICONS, actionLabel, initials } from '../utils/format';
import { useFeedback } from './Feedback';

/* ---------------------------------------------------------------- file icons */
const FILE_KINDS: Record<string, [string, string]> = {
  pdf: ['pdf', 'fa-file-pdf'], jpg: ['image', 'fa-file-image'], jpeg: ['image', 'fa-file-image'], png: ['image', 'fa-file-image'],
  gif: ['image', 'fa-file-image'], webp: ['image', 'fa-file-image'], mp4: ['video', 'fa-file-video'], mp3: ['audio', 'fa-file-audio'],
  doc: ['word', 'fa-file-word'], docx: ['word', 'fa-file-word'], xls: ['excel', 'fa-file-excel'], xlsx: ['excel', 'fa-file-excel'],
  ppt: ['ppt', 'fa-file-powerpoint'], pptx: ['ppt', 'fa-file-powerpoint'], txt: ['text', 'fa-file-lines'], csv: ['text', 'fa-file-csv'],
};

export function FileIcon({ type, size }: { type?: string | null; size?: 'lg' }) {
  const ext = String(type ?? '').split('.').pop()!.toLowerCase();
  const [kind, icon] = FILE_KINDS[ext] ?? ['', 'fa-file'];
  return (
    <span className={`file-icon ${kind} ${size ?? ''}`}>
      <i className={`fa-solid ${icon}`} />
    </span>
  );
}

export function ColorIcon({ color, icon, size }: { color: string; icon: string; size?: number }) {
  return (
    <span className="file-icon" style={{ background: color, color: '#fff', width: size, height: size }}>
      <i className={`fa-solid ${icon}`} />
    </span>
  );
}

export function Avatar({ name, url, size }: { name?: string | null; url?: string | null; size?: 'sm' | 'lg' | 'xl' }) {
  return (
    <span className={`avatar ${size ? `avatar-${size}` : ''}`}>
      {url ? <img src={url} alt="" /> : initials(name)}
    </span>
  );
}

/* ---------------------------------------------------------------- badges */
const STATUS_CLASS: Record<string, string> = {
  APPROVED: 'badge-success', PENDING: 'badge-warning', REJECTED: 'badge-danger', ARCHIVED: 'badge-purple', DRAFT: '',
  Active: 'badge-success', Pending: 'badge-warning', Deactivated: 'badge-danger',
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return <span className={`badge badge-dot ${STATUS_CLASS[status] ?? ''}`}>{label ?? actionLabel(status)}</span>;
}

export function ActionBadge({ action }: { action: string }) {
  return (
    <span className={`act act-${action}`}>
      <i className={`fa-solid ${ACTION_ICONS[action] ?? 'fa-circle'}`} /> {actionLabel(action)}
    </span>
  );
}

export function ConfidentialBadge() {
  return (
    <span className="badge badge-danger" title="Confidential">
      <i className="fa-solid fa-lock" /> Confidential
    </span>
  );
}

/* ---------------------------------------------------------------- layout pieces */
export function PageHeader({ title, subtitle, actions, crumbs }: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  crumbs?: { label: string; to?: string }[];
}) {
  return (
    <div className="page-header">
      <div style={{ minWidth: 0 }}>
        {crumbs && (
          <nav className="breadcrumb" aria-label="Breadcrumb">
            {crumbs.map((c, i) => (
              <span key={i} className="flex items-center gap-2">
                {i > 0 && <i className="fa-solid fa-chevron-right sep" />}
                {c.to ? <Link to={c.to}>{c.label}</Link> : <span className="current">{c.label}</span>}
              </span>
            ))}
          </nav>
        )}
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function ScopeBanner({ notice }: { notice?: string | null }) {
  if (!notice) return null;
  return (
    <div className="scope-banner">
      <i className="fa-solid fa-circle-info" /> {notice}
    </div>
  );
}

export function Empty({ icon = 'fa-regular fa-folder-open', title, children }: { icon?: string; title?: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon"><i className={icon} /></div>
      {title && <h3>{title}</h3>}
      {children && <div className="text-sm">{children}</div>}
    </div>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="empty">
      <i className="fa-solid fa-circle-notch spin" style={{ fontSize: 22, color: 'var(--primary)' }} />
      <p className="mt-3">{label}</p>
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="empty">
      <div className="empty-icon" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>
        <i className="fa-solid fa-triangle-exclamation" />
      </div>
      <h3>Could not load this page</h3>
      <p>{errorMessage(error)}</p>
      {onRetry && <button className="btn btn-secondary btn-sm" onClick={onRetry}><i className="fa-solid fa-rotate" /> Try again</button>}
    </div>
  );
}

export function Pagination({ page, totalPages, total, pageSize, onPage }: {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  onPage: (p: number) => void;
}) {
  if (total === 0) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const pages: (number | '…')[] = [];
  for (let p = 1; p <= totalPages; p++) {
    if (p === 1 || p === totalPages || Math.abs(p - page) <= 1) pages.push(p);
    else if (pages[pages.length - 1] !== '…') pages.push('…');
  }
  return (
    <div className="pagination">
      <span>
        Showing <strong>{from}</strong>–<strong>{to}</strong> of <strong>{total}</strong>
      </span>
      {totalPages > 1 && (
        <div className="pages">
          <button className={`page-link ${page <= 1 ? 'disabled' : ''}`} onClick={() => onPage(page - 1)} aria-label="Previous page">
            <i className="fa-solid fa-chevron-left" />
          </button>
          {pages.map((p, i) =>
            p === '…' ? (
              <span key={`e${i}`} className="page-link disabled">…</span>
            ) : (
              <button key={p} className={`page-link ${p === page ? 'active' : ''}`} onClick={() => onPage(p)}>{p}</button>
            ),
          )}
          <button className={`page-link ${page >= totalPages ? 'disabled' : ''}`} onClick={() => onPage(page + 1)} aria-label="Next page">
            <i className="fa-solid fa-chevron-right" />
          </button>
        </div>
      )}
    </div>
  );
}

/** "Download CSV" and "Print" for a module list; each button shows only with its right. */
export function ReportButtons({ module, exportCode, printCode, query }: {
  module: string;
  exportCode: string;
  printCode: string;
  query?: Query;
}) {
  const { can } = useAuth();
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const params = new URLSearchParams();
  Object.entries(query ?? {}).forEach(([k, v]) => v !== undefined && v !== null && v !== '' && params.set(k, String(v)));
  return (
    <>
      {can(exportCode) && (
        <button className="btn btn-secondary btn-sm" disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await downloadFile(`/api/reports/${module}/csv`, query, `${module}.csv`);
            } catch (e) {
              toast(errorMessage(e), 'error');
            } finally {
              setBusy(false);
            }
          }}>
          <i className={`fa-solid ${busy ? 'fa-circle-notch spin' : 'fa-file-csv'}`} /> Download CSV
        </button>
      )}
      {can(printCode) && (
        <Link className="btn btn-secondary btn-sm" to={`/print/${module}?${params}`}>
          <i className="fa-solid fa-print" /> Print
        </Link>
      )}
    </>
  );
}

export function Kpi({ icon, tone, label, value, meta, to }: {
  icon: string;
  tone?: 'green' | 'amber' | 'purple' | 'red';
  label: string;
  value: ReactNode;
  meta?: ReactNode;
  to?: string;
}) {
  const body = (
    <>
      <div className={`kpi-icon ${tone ?? ''}`}><i className={`fa-solid ${icon}`} /></div>
      <div style={{ minWidth: 0 }}>
        <div className="kpi-label">{label}</div>
        <div className="kpi-value">{value}</div>
        {meta && <div className="kpi-meta">{meta}</div>}
      </div>
    </>
  );
  return to ? <Link to={to} className="card kpi kpi-link">{body}</Link> : <div className="card kpi">{body}</div>;
}

export function Dl({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="dl" style={{ margin: 0 }}>
      {rows.map(([k, v], i) => (
        <div className="dl-row" key={i}>
          <dt>{k}</dt>
          <dd>{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

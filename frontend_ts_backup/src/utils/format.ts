export function formatSize(bytes?: number | null): string {
  let n = Math.max(0, bytes ?? 0);
  const units = ['B', 'KB', 'MB', 'GB'];
  for (const unit of units) {
    if (n < 1024 || unit === 'GB') return unit === 'B' ? `${n.toFixed(0)} B` : `${n.toFixed(1)} ${unit}`;
    n /= 1024;
  }
  return `${n.toFixed(1)} TB`;
}

const dateFmt = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const fullFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export const fmtDate = (iso?: string | null) => (iso ? dateFmt.format(new Date(iso)) : '—');
export const fmtDateTime = (iso?: string | null) => (iso ? dateTimeFmt.format(new Date(iso)) : '—');
export const fmtToday = () => fullFmt.format(new Date());

export function timeAgo(iso?: string | null): string {
  if (!iso) return '—';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return 'just now';
  const steps: [number, string][] = [
    [60, 'minute'],
    [3600, 'hour'],
    [86400, 'day'],
    [604800, 'week'],
    [2629800, 'month'],
    [31557600, 'year'],
  ];
  let unit = 'minute';
  let value = 1;
  for (let i = steps.length - 1; i >= 0; i--) {
    if (s >= steps[i][0]) {
      unit = steps[i][1];
      value = Math.floor(s / steps[i][0]);
      break;
    }
  }
  return `${value} ${unit}${value === 1 ? '' : 's'} ago`;
}

export function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
}

export const initials = (name?: string | null) =>
  (name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase() || '?';

/** Local yyyy-mm-dd → ISO instant at the end of that local day (role expiry). */
export function endOfLocalDayIso(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, 23, 59, 59).toISOString();
}

export function isoToLocalDay(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const ACTION_ICONS: Record<string, string> = {
  CREATE: 'fa-plus', UPDATE: 'fa-pen', DELETE: 'fa-trash-can', VIEW: 'fa-eye', DOWNLOAD: 'fa-download', UPLOAD: 'fa-cloud-arrow-up',
  LOGIN: 'fa-right-to-bracket', LOGOUT: 'fa-right-from-bracket', EXPORT: 'fa-file-export', PRINT: 'fa-print', APPROVE: 'fa-circle-check',
  REJECT: 'fa-circle-xmark', ACTIVATE: 'fa-toggle-on', DEACTIVATE: 'fa-toggle-off', PASSWORD_CHANGE: 'fa-key', PASSWORD_RESET: 'fa-key',
  PERMISSION_CHANGE: 'fa-user-shield', ACCESS_DENIED: 'fa-ban', SEARCH: 'fa-magnifying-glass', SESSION_REVOKE: 'fa-plug-circle-xmark',
  LOGIN_SUCCESS: 'fa-right-to-bracket', LOGIN_FAILED: 'fa-triangle-exclamation', LOCKED_OUT: 'fa-lock', INACTIVE: 'fa-user-slash',
  SESSION_TIMEOUT: 'fa-hourglass-end', FORCED_LOGOUT: 'fa-plug-circle-xmark',
};

export const actionLabel = (a: string) =>
  a
    .toLowerCase()
    .split('_')
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');

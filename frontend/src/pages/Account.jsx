import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, del, errorMessage, post, put } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useFeedback } from '../components/Feedback';
import { MenuPreview, PermissionMatrix } from '../components/PermissionMatrix';
import { ActionBadge, Avatar, Dl, Empty, ErrorState, Loading, PageHeader, Pagination } from '../components/ui';
import { fmtDate, fmtDateTime, timeAgo } from '../utils/format';
import { useApi } from '../utils/useApi';
import { PasswordMeter } from './AuthPages';
const TABS = [
  ['profile', 'Profile', 'fa-user'],
  ['security', 'Security', 'fa-shield-halved'],
  ['access', 'My access', 'fa-key'],
  ['activity', 'My activity', 'fa-clock-rotate-left'],
];
export default function Account() {
  const { refresh, registry, logout } = useAuth();
  const { toast } = useFeedback();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'profile';
  const { data, error, loading, reload } = useApi('/api/account');
  const [profile, setProfile] = useState({ firstName: '', lastName: '', email: '', phone: '' });
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const fileInput = useRef(null);
  useEffect(() => {
    if (data)
      setProfile({
        firstName: data.profile.firstName,
        lastName: data.profile.lastName,
        email: data.profile.email,
        phone: data.profile.phone ?? '',
      });
  }, [data]);
  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorState error={error} onRetry={reload} />;
  const p = data.profile;
  const run = async (fn, after) => {
    try {
      const r = await fn();
      toast(r.message, 'success');
      reload();
      refresh();
      after?.();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  const uploadAvatar = (file) => {
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    run(() => api('/api/account/avatar', { method: 'POST', body: form }));
  };
  return (
    <>
      <PageHeader
        title="My Account"
        subtitle="Your profile, security settings and access."
        crumbs={[{ label: 'Account' }, { label: 'My Account' }]}
      />
      <div className="card mb-6">
        <div className="card-body flex items-center gap-3 wrap">
          <Avatar name={p.displayName} url={p.avatarUrl} size="xl" />
          <div style={{ flex: 1, minWidth: 200 }}>
            <h2 style={{ fontSize: 20 }}>{p.displayName}</h2>
            <div className="text-muted">
              @{p.userName} · {p.designation ?? 'No designation'} · {p.department ?? 'No department'}
            </div>
            <div className="flex wrap gap-2 mt-2">
              {data.roles.map((r) => (
                <span key={r.name} className={`badge ${r.active ? 'badge-primary' : 'badge-outline'}`}>
                  {r.name}
                </span>
              ))}
            </div>
          </div>
          <div className="flex gap-2">
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/gif,image/webp"
              hidden
              onChange={(e) => {
                uploadAvatar(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button className="btn btn-secondary btn-sm" onClick={() => fileInput.current?.click()}>
              <i className="fa-solid fa-camera" /> Change picture
            </button>
            {p.avatarUrl && (
              <button className="btn btn-ghost btn-sm" onClick={() => run(() => del('/api/account/avatar'))}>
                Remove
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="tabs">
        {TABS.map(([key, label, icon]) => (
          <button
            key={key}
            className={`tab ${tab === key ? 'active' : ''}`}
            onClick={() => setParams({ tab: key }, { replace: true })}
          >
            <i className={`fa-solid ${icon}`} /> {label}
          </button>
        ))}
      </div>

      {tab === 'profile' && (
        <div className="grid grid-main-side">
          <div className="card">
            <div className="card-header">
              <div>
                <div className="card-title">Personal information</div>
                <div className="card-subtitle">Visible to administrators and in audit records.</div>
              </div>
            </div>
            <div className="card-body">
              <div className="form-grid">
                <div className="form-group">
                  <label className="form-label">
                    First name<span className="req">*</span>
                  </label>
                  <input
                    className="form-control"
                    value={profile.firstName}
                    onChange={(e) => setProfile({ ...profile, firstName: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Last name</label>
                  <input
                    className="form-control"
                    value={profile.lastName}
                    onChange={(e) => setProfile({ ...profile, lastName: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">
                    Email<span className="req">*</span>
                  </label>
                  <input
                    type="email"
                    className="form-control"
                    value={profile.email}
                    onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Phone</label>
                  <input
                    className="form-control"
                    value={profile.phone}
                    onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Employee ID</label>
                  <input className="form-control" value={p.employeeId ?? ''} disabled />
                </div>
                <div className="form-group">
                  <label className="form-label">Department</label>
                  <input className="form-control" value={p.department ?? 'Not assigned'} disabled />
                </div>
              </div>
              <p className="form-hint">Employee ID, designation and department are maintained by your administrator.</p>
            </div>
            <div className="card-footer flex" style={{ justifyContent: 'flex-end' }}>
              <button className="btn btn-primary" onClick={() => run(() => put('/api/account/profile', profile))}>
                <i className="fa-solid fa-floppy-disk" /> Save changes
              </button>
            </div>
          </div>
          <div className="card">
            <div className="card-header">
              <div className="card-title">Account</div>
            </div>
            <div className="card-body">
              <Dl
                rows={[
                  ['Username', p.userName],
                  ['Member since', fmtDate(p.dateJoined)],
                  ['Last sign-in', fmtDateTime(p.lastLogin)],
                  ['Password changed', fmtDate(p.passwordChangedAt)],
                ]}
              />
            </div>
          </div>
        </div>
      )}

      {tab === 'security' && (
        <div className="grid grid-2">
          <div className="card">
            <div className="card-header">
              <div>
                <div className="card-title">Change password</div>
                <div className="card-subtitle">Other sessions are signed out when you change it.</div>
              </div>
            </div>
            <div className="card-body">
              <div className="form-group">
                <label className="form-label">Current password</label>
                <input
                  type="password"
                  className="form-control"
                  autoComplete="current-password"
                  value={pw.currentPassword}
                  onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })}
                />
              </div>
              <div className="form-group">
                <label className="form-label">New password</label>
                <input
                  type="password"
                  className="form-control"
                  autoComplete="new-password"
                  value={pw.newPassword}
                  onChange={(e) => setPw({ ...pw, newPassword: e.target.value })}
                />
                <PasswordMeter value={pw.newPassword} />
                <div className="form-hint">{data.passwordPolicy}</div>
              </div>
              <div className="form-group">
                <label className="form-label">Confirm new password</label>
                <input
                  type="password"
                  className="form-control"
                  autoComplete="new-password"
                  value={pw.confirmPassword}
                  onChange={(e) => setPw({ ...pw, confirmPassword: e.target.value })}
                />
              </div>
            </div>
            <div className="card-footer flex" style={{ justifyContent: 'flex-end' }}>
              <button
                className="btn btn-primary"
                onClick={() =>
                  run(
                    () => post('/api/account/password', pw),
                    () => setPw({ currentPassword: '', newPassword: '', confirmPassword: '' }),
                  )
                }
              >
                <i className="fa-solid fa-key" /> Change password
              </button>
            </div>
          </div>
          <div>
            <div className="card">
              <div className="card-header">
                <div>
                  <div className="card-title">Active sessions</div>
                  <div className="card-subtitle">End any session you do not recognise.</div>
                </div>
                <button className="btn btn-ghost btn-sm" onClick={() => logout()}>
                  Sign out here
                </button>
              </div>
              <div className="card-body p-0">
                {data.sessions.map((s) => (
                  <div key={s.id} className="session-row">
                    <i className={`fa-solid ${s.device === 'Mobile' ? 'fa-mobile-screen' : 'fa-desktop'}`} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="fw-600 text-sm">
                        {s.browser} · {s.os} {s.current && <span className="badge badge-success">This session</span>}
                      </div>
                      <div className="text-xs text-muted">
                        {s.ipAddress} · signed in {fmtDateTime(s.createdAt)} · active {timeAgo(s.lastActivityAt)}
                      </div>
                    </div>
                    {!s.current && (
                      <button
                        className="btn btn-ghost btn-xs text-danger"
                        onClick={() => run(() => del(`/api/account/sessions/${s.id}`))}
                      >
                        End
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
            <div className="card">
              <div className="card-header">
                <div>
                  <div className="card-title">Recent sign-in activity</div>
                  <div className="card-subtitle">
                    If you don't recognise an entry, change your password and inform IT security.
                  </div>
                </div>
              </div>
              <div className="table-wrap">
                <table className="table table-compact">
                  <tbody>
                    {data.loginHistory.map((l) => (
                      <tr key={l.id}>
                        <td className="nowrap">{fmtDateTime(l.createdAt)}</td>
                        <td>
                          <ActionBadge action={l.event} />
                        </td>
                        <td>
                          <code>{l.ipAddress}</code>
                        </td>
                        <td className="text-xs">
                          {l.browser} · {l.os}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === 'access' && registry && (
        <div className="grid grid-main-side">
          <div className="card">
            <div className="card-header">
              <div>
                <div className="card-title">
                  <i className="fa-solid fa-table-cells" /> What you can do
                </div>
                <div className="card-subtitle">
                  {data.permissions.length} rights from your active roles. Ask an administrator if you need more.
                </div>
              </div>
            </div>
            <PermissionMatrix registry={registry} value={new Set(data.permissions)} compact />
          </div>
          <div>
            <div className="card">
              <div className="card-header">
                <div className="card-title">
                  <i className="fa-solid fa-user-shield" /> Your roles
                </div>
              </div>
              <div className="card-body p-0">
                {data.roles.length === 0 ? (
                  <Empty title="No roles assigned" />
                ) : (
                  data.roles.map((r) => (
                    <div key={r.name} className="session-row">
                      <i className="fa-solid fa-user-tag" />
                      <div style={{ flex: 1 }}>
                        <div className="fw-600 text-sm">
                          {r.name} {!r.active && <span className="badge badge-danger">Inactive</span>}
                        </div>
                        <div className="text-xs text-muted">
                          {r.description}
                          {r.expiresAt && ` · valid until ${fmtDate(r.expiresAt)}`}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
            <div className="card">
              <div className="card-header">
                <div className="card-title">
                  <i className="fa-solid fa-bars" /> Your menu
                </div>
              </div>
              <MenuPreview registry={registry} codes={new Set(data.permissions)} />
            </div>
          </div>
        </div>
      )}

      {tab === 'activity' && (
        <div className="card">
          <div className="card-header">
            <div className="card-title">My recent actions</div>
          </div>
          {data.activity.length === 0 ? (
            <Empty title="No activity yet" />
          ) : (
            <div className="table-wrap">
              <table className="table table-compact">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Action</th>
                    <th>Module</th>
                    <th>Description</th>
                  </tr>
                </thead>
                <tbody>
                  {data.activity.map((l) => (
                    <tr key={l.id}>
                      <td className="nowrap">{fmtDateTime(l.createdAt)}</td>
                      <td>
                        <ActionBadge action={l.action} />
                      </td>
                      <td>{l.module}</td>
                      <td className="text-2">{l.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </>
  );
}
export function Notifications() {
  const { setUnread } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const unread = params.get('unread') === '1';
  const page = Number(params.get('page') ?? 1);
  const { data, error, loading, reload } = useApi('/api/notifications', { unread, page });
  useEffect(() => {
    if (data) setUnread(data.unreadCount);
  }, [data]);
  const markAll = async () => {
    await post('/api/notifications/read-all');
    reload();
  };
  const open = async (n) => {
    if (!n.isRead) await post(`/api/notifications/${n.id}/read`).catch(() => undefined);
    if (n.link) navigate(n.link);
    else reload();
  };
  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle="Approvals, access changes and security alerts."
        crumbs={[{ label: 'Account' }, { label: 'Notifications' }]}
        actions={
          <button className="btn btn-secondary btn-sm" onClick={markAll}>
            <i className="fa-solid fa-check-double" /> Mark all as read
          </button>
        }
      />
      <div className="tabs">
        <button className={`tab ${!unread ? 'active' : ''}`} onClick={() => setParams({})}>
          All
        </button>
        <button className={`tab ${unread ? 'active' : ''}`} onClick={() => setParams({ unread: '1' })}>
          Unread <span className="count-pill">{data?.unreadCount ?? 0}</span>
        </button>
      </div>
      <div className="card">
        {loading && !data ? (
          <Loading />
        ) : error ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !data?.page.items.length ? (
          <Empty icon="fa-regular fa-bell-slash" title="You're all caught up" />
        ) : (
          <div>
            {data.page.items.map((n) => (
              <button key={n.id} className={`notif-item wide ${n.isRead ? '' : 'unread'}`} onClick={() => open(n)}>
                <span className={`notif-dot ${n.type.toLowerCase()}`}>
                  <i
                    className={`fa-solid ${n.type === 'WARNING' || n.type === 'ERROR' ? 'fa-triangle-exclamation' : n.type === 'SUCCESS' ? 'fa-check' : 'fa-info'}`}
                  />
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span className="msg d-block">{n.message}</span>
                  <span className="time d-block">
                    {fmtDateTime(n.createdAt)} · {timeAgo(n.createdAt)}
                  </span>
                </span>
                {!n.isRead && <span className="badge badge-primary">New</span>}
              </button>
            ))}
          </div>
        )}
        {data && (
          <Pagination
            {...data.page}
            onPage={(p) => setParams({ ...(unread ? { unread: '1' } : {}), page: String(p) })}
          />
        )}
      </div>
    </>
  );
}

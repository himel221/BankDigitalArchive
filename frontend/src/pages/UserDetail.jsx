import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { del, errorMessage, post, put } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Modal, useFeedback } from '../components/Feedback';
import { MenuPreview, PermissionMatrix, SodWarnings } from '../components/PermissionMatrix';
import { ActionBadge, Avatar, Dl, Empty, ErrorState, Loading, PageHeader, StatusBadge } from '../components/ui';
import { endOfLocalDayIso, fmtDate, fmtDateTime, isoToLocalDay, timeAgo } from '../utils/format';
import { useApi } from '../utils/useApi';
import { RoleAssignmentEditor } from './Users';
const TABS = [
  ['profile', 'Profile', 'fa-id-card'],
  ['access', 'Roles & access', 'fa-user-shield'],
  ['sessions', 'Sessions', 'fa-display'],
  ['history', 'Sign-in history', 'fa-right-to-bracket'],
  ['activity', 'Activity', 'fa-clock-rotate-left'],
];
export default function UserDetail() {
  const { id } = useParams();
  const { registry, can, refresh, me } = useAuth();
  const { toast, confirm } = useFeedback();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'profile';
  const { data, error, loading, reload } = useApi(`/api/users/${id}`);
  const options = useApi('/api/users/options');
  const [profile, setProfile] = useState({});
  const [assignments, setAssignments] = useState([]);
  const [secret, setSecret] = useState(null);
  useEffect(() => {
    if (!data) return;
    const u = data.user;
    setProfile({
      firstName: u.firstName,
      lastName: u.lastName,
      email: u.email,
      employeeId: u.employeeId ?? '',
      designation: u.designation ?? '',
      phone: u.phone ?? '',
      departmentId: u.departmentId ? String(u.departmentId) : '',
    });
    setAssignments(data.roles.map((r) => ({ roleId: r.roleId, expires: isoToLocalDay(r.expiresAt) })));
  }, [data]);
  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorState error={error} onRetry={reload} />;
  const u = data.user;
  const a = data.access;
  const run = async (fn, after) => {
    try {
      const r = await fn();
      toast(r.message, 'success');
      if (r.temporaryPassword) setSecret(r.temporaryPassword);
      after ? after() : reload();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  const status = async (action, title, message, danger = true) => {
    if (!(await confirm({ title, message, danger, confirmLabel: title }))) return;
    await run(
      () => post(`/api/users/${u.id}/status`, { action }),
      action === 'reject' ? () => navigate('/users?status=pending') : undefined,
    );
  };
  const saveProfile = () =>
    run(() =>
      put(`/api/users/${u.id}`, {
        ...profile,
        departmentId: profile.departmentId ? Number(profile.departmentId) : null,
      }),
    );
  const saveRoles = async () => {
    const ok = await confirm({
      title: 'Save role assignments?',
      confirmLabel: 'Save',
      danger: false,
      icon: 'fa-user-shield',
      message:
        'The change applies immediately: the user’s menu and rights change on their next action. The change is recorded in the activity log and the user is notified.',
    });
    if (!ok) return;
    await run(
      () =>
        put(`/api/users/${u.id}/roles`, {
          roles: assignments.map((x) => ({
            roleId: x.roleId,
            expiresAt: x.expires ? endOfLocalDayIso(x.expires) : null,
          })),
        }),
      () => {
        reload();
        if (u.id === me?.id) refresh();
      },
    );
  };
  const effective = new Set(data.effectivePermissions);
  return (
    <>
      <PageHeader
        crumbs={[{ label: 'Users', to: '/users' }, { label: u.displayName }]}
        title={
          <span className="flex items-center gap-3">
            <Avatar name={u.displayName} url={u.avatarUrl} size="lg" />
            <span>
              <span className="d-block">{u.displayName}</span>
              <span className="page-subtitle d-block" style={{ fontWeight: 400, fontSize: 14 }}>
                @{u.userName} · {u.designation ?? 'No designation'} · {u.department ?? 'No department'}
              </span>
              <span className="flex gap-2 mt-2 wrap">
                <StatusBadge status={u.status} label={u.status} />
                {u.isSuperUser && <span className="badge badge-danger">Superuser</span>}
                {u.mustChangePassword && (
                  <span className="badge badge-warning">
                    <i className="fa-solid fa-key" /> Must change password
                  </span>
                )}
                {data.privilegedCount > 0 && (
                  <span className="badge badge-warning" title="Sensitive rights held">
                    <i className="fa-solid fa-triangle-exclamation" /> {data.privilegedCount} sensitive rights
                  </span>
                )}
                {a.isSelf && <span className="badge badge-primary">You</span>}
              </span>
            </span>
          </span>
        }
        actions={
          <>
            {a.canApprove && (
              <>
                <button
                  className="btn btn-success btn-sm"
                  onClick={() => status('approve', 'Approve', `Activate the account of ${u.displayName}?`, false)}
                >
                  <i className="fa-solid fa-check" /> Approve
                </button>
                <button
                  className="btn btn-danger-outline btn-sm"
                  onClick={() =>
                    status('reject', 'Reject', `Reject and remove the account request of ${u.displayName}?`)
                  }
                >
                  <i className="fa-solid fa-xmark" /> Reject
                </button>
              </>
            )}
            {a.canResetPassword && (
              <button
                className="btn btn-secondary btn-sm"
                onClick={async () => {
                  if (
                    await confirm({
                      title: 'Reset password',
                      confirmLabel: 'Reset password',
                      message: `A temporary password is generated, every session of ${u.userName} ends, and they must set a new password at next sign-in.`,
                    })
                  )
                    run(() => post(`/api/users/${u.id}/reset-password`));
                }}
              >
                <i className="fa-solid fa-key" /> Reset password
              </button>
            )}
            {a.canEndSessions && data.sessions.length > 0 && !a.isSelf && (
              <button
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  status(
                    'force_logout',
                    'Sign out everywhere',
                    `End all ${data.sessions.length} active session(s) of ${u.userName}?`,
                  )
                }
              >
                <i className="fa-solid fa-plug-circle-xmark" /> Sign out everywhere
              </button>
            )}
            {a.canDeactivate && u.isActive && (
              <button
                className="btn btn-danger-outline btn-sm"
                onClick={() =>
                  status(
                    'deactivate',
                    'Deactivate',
                    `${u.displayName} will be signed out everywhere and cannot sign in until reactivated.`,
                  )
                }
              >
                <i className="fa-solid fa-user-slash" /> Deactivate
              </button>
            )}
            {a.canEdit && !u.isActive && u.approvedAt && (
              <button
                className="btn btn-success btn-sm"
                onClick={() => status('activate', 'Reactivate', `Allow ${u.displayName} to sign in again?`, false)}
              >
                <i className="fa-solid fa-user-check" /> Reactivate
              </button>
            )}
            {a.canDelete && (
              <button
                className="btn btn-ghost btn-sm text-danger"
                onClick={async () => {
                  if (
                    await confirm({
                      title: 'Delete user',
                      danger: true,
                      confirmLabel: 'Delete permanently',
                      message: `Delete the account ${u.userName}? Their documents and log entries are kept. Consider deactivating instead.`,
                    })
                  )
                    run(
                      () => del(`/api/users/${u.id}`),
                      () => navigate('/users'),
                    );
                }}
              >
                <i className="fa-solid fa-trash-can" /> Delete
              </button>
            )}
          </>
        }
      />

      {!a.manageable && !a.isSelf && (
        <div className="scope-banner">
          <i className="fa-solid fa-lock" /> This account holds rights you do not have, so you can view it but not
          change it.
        </div>
      )}

      <div className="tabs">
        {TABS.map(([key, label, icon]) => (
          <button
            key={key}
            className={`tab ${tab === key ? 'active' : ''}`}
            onClick={() => setParams({ tab: key }, { replace: true })}
          >
            <i className={`fa-solid ${icon}`} /> {label}
            {key === 'sessions' && <span className="count-pill">{data.sessions.length}</span>}
          </button>
        ))}
      </div>

      {tab === 'profile' && (
        <div className="grid grid-main-side">
          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <i className="fa-solid fa-id-card" /> Profile &amp; data scope
              </div>
            </div>
            <div className="card-body">
              <div className="form-grid">
                {['firstName', 'lastName', 'email', 'employeeId', 'designation', 'phone'].map((k) => (
                  <div className="form-group" key={k}>
                    <label className="form-label">
                      {
                        {
                          firstName: 'First name',
                          lastName: 'Last name',
                          email: 'Email',
                          employeeId: 'Employee ID',
                          designation: 'Designation',
                          phone: 'Phone',
                        }[k]
                      }
                    </label>
                    <input
                      className="form-control"
                      value={profile[k] ?? ''}
                      disabled={!a.canEdit}
                      onChange={(e) => setProfile((p) => ({ ...p, [k]: e.target.value }))}
                    />
                  </div>
                ))}
                <div className="form-group span-2">
                  <label className="form-label">Department (data scope)</label>
                  <select
                    className="form-select"
                    value={profile.departmentId ?? ''}
                    disabled={!a.canEdit}
                    onChange={(e) => setProfile((p) => ({ ...p, departmentId: e.target.value }))}
                  >
                    <option value="">Not assigned — no records visible</option>
                    {options.data?.departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <div className="form-hint">
                    {effective.has('ARC.DOCUMENTS.VIEW_ALL')
                      ? 'This user has “All departments”, so the department does not limit what they see.'
                      : 'The user only sees records of this department.'}
                  </div>
                </div>
              </div>
            </div>
            {a.canEdit && (
              <div className="card-footer flex" style={{ justifyContent: 'flex-end' }}>
                <button className="btn btn-primary" onClick={saveProfile}>
                  <i className="fa-solid fa-floppy-disk" /> Save profile
                </button>
              </div>
            )}
          </div>
          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <i className="fa-solid fa-circle-info" /> Account
              </div>
            </div>
            <div className="card-body">
              <Dl
                rows={[
                  ['Joined', fmtDate(u.dateJoined)],
                  [
                    'Approved',
                    u.approvedAt ? `${fmtDate(u.approvedAt)}${u.approvedBy ? ` by ${u.approvedBy}` : ''}` : 'Pending',
                  ],
                  ['Last sign-in', u.lastLogin ? fmtDateTime(u.lastLogin) : 'Never'],
                  ['Password changed', u.passwordChangedAt ? fmtDate(u.passwordChangedAt) : '—'],
                  ['Active sessions', data.sessions.length],
                ]}
              />
            </div>
          </div>
        </div>
      )}

      {tab === 'access' && (
        <div className="grid grid-main-side">
          <div style={{ minWidth: 0 }}>
            <div className="card">
              <div className="card-header">
                <div>
                  <div className="card-title">
                    <i className="fa-solid fa-user-shield" /> Role assignments
                  </div>
                  <div className="card-subtitle">
                    The user's rights are the union of their active roles. Rights are edited per role under Roles &amp;
                    Permissions.
                  </div>
                </div>
              </div>
              <div className="card-body">
                {a.canChangeRoles && options.data ? (
                  <RoleAssignmentEditor options={options.data.roles} value={assignments} onChange={setAssignments} />
                ) : (
                  <>
                    {a.isSelf && (
                      <p className="text-sm text-muted mb-3">
                        <i className="fa-solid fa-lock" /> You cannot change your own roles.
                      </p>
                    )}
                    <div className="role-assign">
                      {data.roles.length === 0 && <Empty title="No roles assigned" />}
                      {data.roles.map((r) => (
                        <div key={r.roleId} className="ra-row on locked">
                          <div className="ra-main">
                            <span>
                              <span className="fw-600">{r.name}</span>
                              <span className="d-block text-xs text-muted">{r.description}</span>
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
              {a.canChangeRoles && (
                <div className="card-footer flex justify-between items-center">
                  <span className="text-sm text-muted">Role assignments take effect immediately.</span>
                  <button className="btn btn-primary" onClick={saveRoles}>
                    <i className="fa-solid fa-floppy-disk" /> Save roles
                  </button>
                </div>
              )}
            </div>
            <div className="card">
              <div className="card-header">
                <div>
                  <div className="card-title">
                    <i className="fa-solid fa-table-cells" /> Effective permissions
                  </div>
                  <div className="card-subtitle">
                    What this user can do right now ({data.effectivePermissions.length} rights).
                  </div>
                </div>
              </div>
              {registry ? <PermissionMatrix registry={registry} value={effective} compact /> : <Loading />}
            </div>
          </div>
          <div style={{ minWidth: 0 }}>
            <div className="card">
              <div className="card-header">
                <div className="card-title">
                  <i className="fa-solid fa-list-ul" /> Assignment details
                </div>
              </div>
              <div className="card-body p-0">
                {data.roles.length === 0 ? (
                  <Empty title="No roles" />
                ) : (
                  <table className="table table-compact">
                    <tbody>
                      {data.roles.map((r) => (
                        <tr key={r.roleId}>
                          <td>
                            <div className="cell-main">
                              {r.name}{' '}
                              {!r.active && (
                                <span className="badge badge-danger">{r.roleActive ? 'Expired' : 'Role disabled'}</span>
                              )}
                            </div>
                            <div className="cell-sub">
                              Assigned {fmtDate(r.assignedAt)}
                              {r.assignedBy ? ` by ${r.assignedBy}` : ''}
                            </div>
                          </td>
                          <td className="nowrap text-sm">
                            {r.expiresAt ? (
                              <span className="badge badge-warning">
                                <i className="fa-regular fa-clock" /> until {fmtDate(r.expiresAt)}
                              </span>
                            ) : (
                              <span className="text-muted">Permanent</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
            {registry && (
              <>
                <div className="card">
                  <div className="card-header">
                    <div className="card-title">
                      <i className="fa-solid fa-scale-balanced" /> Segregation of duties
                    </div>
                  </div>
                  <div className="card-body">
                    <SodWarnings registry={registry} codes={effective} />
                  </div>
                </div>
                <div className="card">
                  <div className="card-header">
                    <div className="card-title">
                      <i className="fa-solid fa-bars" /> Menu of this user
                    </div>
                  </div>
                  <MenuPreview registry={registry} codes={effective} />
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'sessions' && (
        <div className="card">
          <div className="card-header">
            <div>
              <div className="card-title">
                <i className="fa-solid fa-display" /> Active sessions
              </div>
              <div className="card-subtitle">
                Sessions end after inactivity, at expiry, on sign-out, or when ended here.
              </div>
            </div>
          </div>
          {data.sessions.length === 0 ? (
            <Empty icon="fa-solid fa-display" title="No active sessions" />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Device</th>
                    <th>IP address</th>
                    <th>Signed in</th>
                    <th>Last activity</th>
                    <th>Expires</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.sessions.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <i
                          className={`fa-solid ${s.device === 'Mobile' ? 'fa-mobile-screen' : s.device === 'Tablet' ? 'fa-tablet-screen-button' : 'fa-desktop'} text-muted`}
                        />{' '}
                        {s.browser} · {s.os}
                      </td>
                      <td>
                        <code>{s.ipAddress ?? '—'}</code>
                      </td>
                      <td>{fmtDateTime(s.createdAt)}</td>
                      <td>{timeAgo(s.lastActivityAt)}</td>
                      <td>{fmtDateTime(s.expiresAt)}</td>
                      <td className="actions">
                        {a.canEndSessions && (
                          <button
                            className="btn btn-ghost btn-xs text-danger"
                            onClick={() => run(() => del(`/api/users/${u.id}/sessions/${s.id}`))}
                          >
                            <i className="fa-solid fa-plug-circle-xmark" /> End
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'history' && (
        <div className="card">
          <div className="card-header">
            <div className="card-title">
              <i className="fa-solid fa-right-to-bracket" /> Sign-in history
            </div>
          </div>
          {data.loginHistory.length === 0 ? (
            <Empty title="No sign-in events" />
          ) : (
            <div className="table-wrap">
              <table className="table table-compact">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Event</th>
                    <th>IP address</th>
                    <th>Browser</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {data.loginHistory.map((l) => (
                    <tr key={l.id}>
                      <td className="nowrap">{fmtDateTime(l.createdAt)}</td>
                      <td>
                        <ActionBadge action={l.event} />
                      </td>
                      <td>
                        <code>{l.ipAddress ?? '—'}</code>
                      </td>
                      <td>
                        {l.browser} · {l.os} · {l.device}
                      </td>
                      <td className="text-2">{l.reason ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'activity' && (
        <div className="card">
          <div className="card-header">
            <div className="card-title">
              <i className="fa-solid fa-clock-rotate-left" /> Recent activity
            </div>
            {can('AUD.ACTIVITY_LOG.VIEW') && (
              <button className="btn btn-ghost btn-sm" onClick={() => navigate(`/logs/activity?user=${u.id}`)}>
                Full log
              </button>
            )}
          </div>
          {data.activity.length === 0 ? (
            <Empty title="No recorded activity" />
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

      <Modal
        open={!!secret}
        size="sm"
        title="Temporary password"
        onClose={() => setSecret(null)}
        footer={
          <button className="btn btn-primary" onClick={() => setSecret(null)}>
            I have noted it
          </button>
        }
      >
        <p className="text-2">
          Share this through a secure channel. It will not be shown again, and the user must change it at sign-in.
        </p>
        <code className="secret mt-3">{secret}</code>
      </Modal>
    </>
  );
}

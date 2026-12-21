import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { del, errorMessage, get, post } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Modal, useFeedback } from '../components/Feedback';
import { MenuPreview, PermissionMatrix, SodWarnings } from '../components/PermissionMatrix';
import {
  Avatar,
  Empty,
  ErrorState,
  Loading,
  PageHeader,
  Pagination,
  ReportButtons,
  StatusBadge,
} from '../components/ui';
import { endOfLocalDayIso, fmtDate, timeAgo } from '../utils/format';
import { paramsToObject, useApi } from '../utils/useApi';
export function RoleChips({ roles }) {
  if (!roles.length) return <span className="text-muted text-sm">No role</span>;
  return (
    <span className="flex wrap gap-2">
      {roles.map((r) => (
        <span
          key={r.id}
          className={`badge ${r.active ? 'badge-primary' : 'badge-outline'}`}
          title={r.expiresAt ? `Expires ${fmtDate(r.expiresAt)}` : 'Permanent'}
        >
          {r.name}
          {r.expiresAt && <i className="fa-regular fa-clock" />}
          {!r.active && ' (inactive)'}
        </span>
      ))}
    </span>
  );
}
/* ============================================================================ directory */
export default function Users() {
  const { can } = useAuth();
  const { toast, confirm } = useFeedback();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const query = paramsToObject(params);
  const options = useApi('/api/users/options');
  const remove = async (u) => {
    const ok = await confirm({
      title: 'Delete user',
      danger: true,
      confirmLabel: 'Delete permanently',
      message: `Delete the account ${u.userName}? Their documents and log entries are kept. Consider deactivating instead.`,
    });
    if (!ok) return;
    try {
      const r = await del(`/api/users/${u.id}`);
      toast(r.message, 'success');
      reload();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  const { data, error, loading, reload } = useApi('/api/users', query);
  const patch = (k, v) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };
  const status = params.get('status') ?? '';
  const s = data?.stats;
  const approve = async (u) => {
    try {
      const r = await post(`/api/users/${u.id}/status`, { action: 'approve' });
      toast(r.message + ' Assign a department and check the roles.', 'success');
      navigate(`/users/${u.id}?tab=access`);
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  return (
    <>
      <PageHeader
        title="Users"
        subtitle="Accounts, their roles and their lifecycle."
        crumbs={[{ label: 'Identity & Access' }, { label: 'Users' }]}
        actions={
          <>
            <ReportButtons module="user" exportCode="SEC.USERS.EXPORT" printCode="SEC.USERS.PRINT" query={query} />
            {can('SEC.USERS.CREATE') && (
              <Link to="/users/new" className="btn btn-primary btn-sm">
                <i className="fa-solid fa-user-plus" /> New user
              </Link>
            )}
          </>
        }
      />

      <div className="tabs">
        {[
          ['', 'All', s?.total],
          ['active', 'Active', s?.active],
          ['pending', 'Pending approval', s?.pending],
          ['inactive', 'Deactivated', s?.inactive],
        ].map(([key, label, count]) => (
          <button
            key={String(key)}
            className={`tab ${status === key ? 'active' : ''}`}
            onClick={() => patch('status', String(key))}
          >
            {label}{' '}
            <span className={`count-pill ${key === 'pending' && Number(count) > 0 ? 'attention' : ''}`}>
              {count ?? '–'}
            </span>
          </button>
        ))}
      </div>

      <div className="card">
        <div className="filter-bar">
          <div className="input-icon">
            <i className="fa-solid fa-magnifying-glass" />
            <input
              className="form-control"
              placeholder="Search name, username, email, employee ID…"
              defaultValue={params.get('q') ?? ''}
              onKeyDown={(e) => e.key === 'Enter' && patch('q', e.target.value.trim())}
            />
          </div>
          <select
            className="form-select"
            value={params.get('role') ?? ''}
            onChange={(e) => patch('role', e.target.value)}
          >
            <option value="">All roles</option>
            {options.data?.roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <select
            className="form-select"
            value={params.get('department') ?? ''}
            onChange={(e) => patch('department', e.target.value)}
          >
            <option value="">All departments</option>
            {options.data?.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
        {loading && !data ? (
          <Loading />
        ) : error ? (
          <ErrorState error={error} onRetry={reload} />
        ) : !data?.page.items.length ? (
          <Empty icon="fa-solid fa-users" title="No users found" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Employee ID</th>
                  <th>Department</th>
                  <th>Roles</th>
                  <th>Status</th>
                  <th>Last sign-in</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.page.items.map((u) => (
                  <tr key={u.id} className="clickable" onClick={() => navigate(`/users/${u.id}`)}>
                    <td>
                      <div className="file-chip">
                        <Avatar name={u.displayName} url={u.avatarUrl} />
                        <div style={{ minWidth: 0 }}>
                          <div className="cell-main">
                            {u.displayName} {u.isSuperUser && <span className="badge badge-danger">Superuser</span>}
                          </div>
                          <div className="cell-sub">
                            @{u.userName} · {u.email}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>{u.employeeId ?? '—'}</td>
                    <td>
                      {u.department ?? (
                        <span className="text-warning text-sm">
                          <i className="fa-solid fa-triangle-exclamation" /> Not assigned
                        </span>
                      )}
                    </td>
                    <td>
                      <RoleChips roles={u.roles} />
                    </td>
                    <td>
                      <StatusBadge status={u.status} label={u.status} />
                    </td>
                    <td className="nowrap text-muted">{u.lastLogin ? timeAgo(u.lastLogin) : 'Never'}</td>
                    <td className="actions" onClick={(e) => e.stopPropagation()}>
                      {u.status === 'Pending' && u.manageable && can('SEC.USERS.APPROVE') && (
                        <button className="btn btn-success btn-xs" onClick={() => approve(u)}>
                          <i className="fa-solid fa-check" /> Approve
                        </button>
                      )}
                      {u.manageable && can('SEC.USERS.DELETE') && (
                        <button className="btn btn-ghost btn-icon text-danger" title="Delete user" onClick={() => remove(u)}>
                          <i className="fa-solid fa-trash-can" />
                        </button>
                      )}
                      {!u.manageable && (
                        <i
                          className="fa-solid fa-lock text-muted"
                          title="This account has rights you do not hold: view only"
                        />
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
export function RoleAssignmentEditor({ options, value, onChange, disabled }) {
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="role-assign">
      {options.map((r) => {
        const a = value.find((x) => x.roleId === r.id);
        const locked = disabled || (!r.assignable && !a);
        return (
          <div key={r.id} className={`ra-row ${a ? 'on' : ''} ${locked ? 'locked' : ''}`}>
            <label className="ra-main">
              <input
                type="checkbox"
                checked={!!a}
                disabled={locked}
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? [...value, { roleId: r.id, expires: '' }]
                      : value.filter((x) => x.roleId !== r.id),
                  )
                }
              />
              <span>
                <span className="fw-600">{r.name}</span> {!r.isActive && <span className="badge">Disabled</span>}
                <span className="d-block text-xs text-muted">
                  {r.description ?? `${r.permissionCount} rights`}
                  {!r.assignable && r.reason ? ` · ${r.reason}` : ''}
                </span>
              </span>
            </label>
            {a && (
              <div className="ra-expiry">
                <label className="text-xs text-muted">Valid until</label>
                <input
                  type="date"
                  className="form-control form-control-sm"
                  min={today}
                  value={a.expires}
                  disabled={disabled || !r.assignable}
                  onChange={(e) =>
                    onChange(value.map((x) => (x.roleId === r.id ? { ...x, expires: e.target.value } : x)))
                  }
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
/** Union of the permissions of the selected roles (for the live preview). */
export function useCombinedPermissions(roleIds) {
  const [cache, setCache] = useState({});
  const key = roleIds
    .slice()
    .sort((a, b) => a - b)
    .join(',');
  useEffect(() => {
    key
      .split(',')
      .filter(Boolean)
      .map(Number)
      .filter((id) => !(id in cache))
      .forEach((id) =>
        get(`/api/roles/${id}`)
          .then((r) => setCache((c) => ({ ...c, [id]: r.permissions })))
          .catch(() => setCache((c) => ({ ...c, [id]: [] }))),
      );
  }, [key, cache]);
  return useMemo(
    () =>
      new Set(
        key
          .split(',')
          .filter(Boolean)
          .flatMap((id) => cache[Number(id)] ?? []),
      ),
    [key, cache],
  );
}
/* ============================================================================ create */
export function UserCreate() {
  const { registry, can } = useAuth();
  const { toast } = useFeedback();
  const navigate = useNavigate();
  const options = useApi('/api/users/options');
  const [form, setForm] = useState({
    userName: '',
    email: '',
    firstName: '',
    lastName: '',
    employeeId: '',
    designation: '',
    phone: '',
    departmentId: '',
    password: '',
  });
  const [roles, setRoles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState([]);
  const [created, setCreated] = useState(null);
  const combined = useCombinedPermissions(can('SEC.ROLES.VIEW') ? roles.map((r) => r.roleId) : []);
  if (options.loading && !options.data) return <Loading />;
  if (options.error || !options.data) return <ErrorState error={options.error} onRetry={options.reload} />;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = async () => {
    setBusy(true);
    setErrors([]);
    try {
      const r = await post('/api/users', {
        ...form,
        departmentId: form.departmentId ? Number(form.departmentId) : null,
        password: form.password || null,
        roles: roles.map((a) => ({ roleId: a.roleId, expiresAt: a.expires ? endOfLocalDayIso(a.expires) : null })),
      });
      toast(r.message, 'success');
      if (r.temporaryPassword) setCreated({ id: r.id, userName: form.userName, password: r.temporaryPassword });
      else navigate(`/users/${r.id}`);
    } catch (e) {
      const ex = e;
      setErrors(ex.errors?.length ? ex.errors : [errorMessage(e)]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHeader
        title="New user"
        subtitle="Create an account, choose its department (data scope) and roles."
        crumbs={[{ label: 'Users', to: '/users' }, { label: 'New user' }]}
      />
      {errors.length > 0 && (
        <div className="alert alert-error">
          <i className="fa-solid fa-circle-exclamation" />
          <div className="alert-body">
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {errors.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
      <div className="grid grid-main-side">
        <div style={{ minWidth: 0 }}>
          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <i className="fa-solid fa-id-card" /> Person
              </div>
            </div>
            <div className="card-body">
              <div className="form-grid">
                <div className="form-group">
                  <label className="form-label">
                    First name<span className="req">*</span>
                  </label>
                  <input className="form-control" value={form.firstName} onChange={set('firstName')} maxLength={150} />
                </div>
                <div className="form-group">
                  <label className="form-label">Last name</label>
                  <input className="form-control" value={form.lastName} onChange={set('lastName')} maxLength={150} />
                </div>
                <div className="form-group">
                  <label className="form-label">
                    Username<span className="req">*</span>
                  </label>
                  <input
                    className="form-control"
                    value={form.userName}
                    onChange={set('userName')}
                    maxLength={150}
                    autoComplete="off"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">
                    Email<span className="req">*</span>
                  </label>
                  <input
                    type="email"
                    className="form-control"
                    value={form.email}
                    onChange={set('email')}
                    autoComplete="off"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Employee ID</label>
                  <input className="form-control" value={form.employeeId} onChange={set('employeeId')} maxLength={30} />
                </div>
                <div className="form-group">
                  <label className="form-label">Designation</label>
                  <input
                    className="form-control"
                    value={form.designation}
                    onChange={set('designation')}
                    maxLength={100}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Phone</label>
                  <input className="form-control" value={form.phone} onChange={set('phone')} maxLength={20} />
                </div>
                <div className="form-group">
                  <label className="form-label">Department (data scope)</label>
                  <select className="form-select" value={form.departmentId} onChange={set('departmentId')}>
                    <option value="">Not assigned</option>
                    {options.data.departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  <div className="form-hint">
                    Without “All departments”, the user only sees this department's records.
                  </div>
                </div>
                <div className="form-group span-2">
                  <label className="form-label">Initial password</label>
                  <input
                    type="password"
                    className="form-control"
                    value={form.password}
                    onChange={set('password')}
                    autoComplete="new-password"
                    placeholder="Leave empty to generate a strong temporary password"
                  />
                  <div className="form-hint">The user must change it at first sign-in.</div>
                </div>
              </div>
            </div>
          </div>
          <div className="card">
            <div className="card-header">
              <div>
                <div className="card-title">
                  <i className="fa-solid fa-user-shield" /> Roles
                </div>
                <div className="card-subtitle">
                  Access is the union of all selected roles. Optionally limit a role with an end date (temporary
                  access).
                </div>
              </div>
            </div>
            <div className="card-body">
              <RoleAssignmentEditor options={options.data.roles} value={roles} onChange={setRoles} />
            </div>
            <div className="card-footer flex justify-between items-center">
              <span className="text-sm text-muted">
                {roles.length} role{roles.length === 1 ? '' : 's'} selected
              </span>
              <div className="flex gap-2">
                <Link to="/users" className="btn btn-secondary">
                  Cancel
                </Link>
                <button className="btn btn-primary" onClick={submit} disabled={busy}>
                  <i className="fa-solid fa-user-plus" /> Create user
                </button>
              </div>
            </div>
          </div>
        </div>
        <div style={{ minWidth: 0 }}>
          {registry && can('SEC.ROLES.VIEW') && (
            <>
              <div className="card">
                <div className="card-header">
                  <div className="card-title">
                    <i className="fa-solid fa-bars" /> Menu this user will see
                  </div>
                </div>
                <MenuPreview registry={registry} codes={combined} />
              </div>
              <div className="card">
                <div className="card-header">
                  <div className="card-title">
                    <i className="fa-solid fa-scale-balanced" /> Segregation of duties
                  </div>
                </div>
                <div className="card-body">
                  <SodWarnings registry={registry} codes={combined} />
                </div>
              </div>
            </>
          )}
        </div>
      </div>
      <Modal
        open={!!created}
        size="sm"
        title="User created"
        onClose={() => navigate(`/users/${created?.id}`)}
        footer={
          <button className="btn btn-primary" onClick={() => navigate(`/users/${created?.id}`)}>
            I have noted it
          </button>
        }
      >
        <p className="text-2">
          Temporary password for <strong>{created?.userName}</strong>. Share it through a secure channel; it will not be
          shown again.
        </p>
        <code className="secret mt-3">{created?.password}</code>
      </Modal>
    </>
  );
}
export function PermissionsPreview({ registry, codes }) {
  return <PermissionMatrix registry={registry} value={codes} compact />;
}

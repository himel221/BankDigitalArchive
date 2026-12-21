import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { del, errorMessage, post, put } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { Modal, useFeedback } from '../components/Feedback';
import { MenuPreview, PermissionMatrix, SodWarnings } from '../components/PermissionMatrix';
import { Empty, ErrorState, Loading, PageHeader, ReportButtons } from '../components/ui';
import { fmtDate, fmtDateTime } from '../utils/format';
import { useApi } from '../utils/useApi';
export default function Roles() {
  const { id } = useParams();
  const { can, registry } = useAuth();
  const navigate = useNavigate();
  const list = useApi('/api/roles');
  const [creating, setCreating] = useState(false);
  const selectedId = id ? Number(id) : list.data?.[0]?.id;
  useEffect(() => {
    if (!id && list.data?.length) navigate(`/roles/${list.data[0].id}`, { replace: true });
  }, [id, list.data, navigate]);
  return (
    <>
      <PageHeader
        title="Roles & Permissions"
        subtitle="Define what each role can see and do. Changes apply immediately to every member."
        crumbs={[{ label: 'Identity & Access' }, { label: 'Roles & Permissions' }]}
        actions={
          <>
            <ReportButtons module="role" exportCode="SEC.ROLES.EXPORT" printCode="SEC.ROLES.PRINT" />
            {can('SEC.ROLES.CREATE') && (
              <button className="btn btn-primary btn-sm" onClick={() => setCreating(true)}>
                <i className="fa-solid fa-plus" /> New role
              </button>
            )}
          </>
        }
      />

      <div className="grid grid-side-main">
        <div className="card" style={{ alignSelf: 'start' }}>
          <div className="card-header">
            <div className="card-title">
              <i className="fa-solid fa-user-shield" /> Roles{' '}
              <span className="count-pill">{list.data?.length ?? 0}</span>
            </div>
          </div>
          {list.loading && !list.data ? (
            <Loading />
          ) : list.error ? (
            <ErrorState error={list.error} onRetry={list.reload} />
          ) : (
            <div className="role-list">
              {list.data.map((r) => (
                <Link key={r.id} to={`/roles/${r.id}`} className={`role-item ${r.id === selectedId ? 'active' : ''}`}>
                  <span className={`role-badge ${r.isActive ? '' : 'off'}`}>
                    <i
                      className={`fa-solid ${r.code === 'SUPER_ADMIN' ? 'fa-crown' : r.isSystem ? 'fa-shield-halved' : 'fa-user-tag'}`}
                    />
                  </span>
                  <span style={{ minWidth: 0, flex: 1 }}>
                    <span className="r-name d-block truncate">{r.name}</span>
                    <span className="r-sub d-block">
                      {r.members} user{r.members === 1 ? '' : 's'} · {r.permissions} rights · {r.screens} screens
                    </span>
                  </span>
                  <span className="flex gap-2" style={{ flexDirection: 'column', alignItems: 'flex-end' }}>
                    {!r.isActive && <span className="badge">Disabled</span>}
                    {r.sodConflicts > 0 && (
                      <span className="badge badge-warning" title="Segregation-of-duties conflicts">
                        <i className="fa-solid fa-triangle-exclamation" /> {r.sodConflicts}
                      </span>
                    )}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>
        <div style={{ minWidth: 0 }}>
          {selectedId && registry ? (
            <RoleEditor key={selectedId} id={selectedId} onChanged={list.reload} />
          ) : !list.data?.length && !list.loading ? (
            <Empty title="No roles yet" />
          ) : (
            <Loading />
          )}
        </div>
      </div>

      {creating && list.data && (
        <CreateRole
          roles={list.data}
          onClose={() => setCreating(false)}
          onCreated={(newId) => {
            setCreating(false);
            list.reload();
            navigate(`/roles/${newId}`);
          }}
        />
      )}
    </>
  );
}
function RoleEditor({ id, onChanged }) {
  const { registry, refresh, me } = useAuth();
  const { toast, confirm } = useFeedback();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'permissions';
  const { data, error, loading, reload } = useApi(`/api/roles/${id}`);
  const [codes, setCodes] = useState(new Set());
  const [details, setDetails] = useState({ name: '', description: '' });
  const [editingDetails, setEditingDetails] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!data) return;
    setCodes(new Set(data.permissions));
    setDetails({ name: data.role.name, description: data.role.description ?? '' });
  }, [data]);
  const original = useMemo(() => new Set(data?.permissions ?? []), [data]);
  const added = [...codes].filter((c) => !original.has(c));
  const removed = [...original].filter((c) => !codes.has(c));
  const dirty = added.length + removed.length > 0;
  if (loading && !data) return <Loading />;
  if (error || !data || !registry) return <ErrorState error={error} onRetry={reload} />;
  const r = data.role;
  const ed = data.editor;
  const editable = ed.canEdit && !ed.lockedReason;
  const isMember = data.members.some((m) => m.userId === me?.id);
  const after = () => {
    reload();
    onChanged();
    if (isMember) refresh();
  };
  const savePermissions = async () => {
    const ok = await confirm({
      title: 'Save permissions?',
      danger: false,
      icon: 'fa-user-shield',
      confirmLabel: 'Save and apply',
      message: (
        <>
          <p>
            This changes the access of <strong>{data.members.length} user(s)</strong> holding “{r.name}”, immediately.
          </p>
          {added.length > 0 && (
            <p className="mt-2 text-success">
              <strong>Adds:</strong> {added.map((c) => registry.labels[c]).join('; ')}
            </p>
          )}
          {removed.length > 0 && (
            <p className="mt-2 text-danger">
              <strong>Removes:</strong> {removed.map((c) => registry.labels[c]).join('; ')}
            </p>
          )}
        </>
      ),
    });
    if (!ok) return;
    setSaving(true);
    try {
      const res = await put(`/api/roles/${id}/permissions`, { permissions: [...codes] });
      toast(res.message, 'success');
      res.data?.sodWarnings?.forEach((w) => toast(`Segregation of duties: ${w}`, 'warning'));
      after();
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setSaving(false);
    }
  };
  const saveDetails = async () => {
    try {
      const res = await put(`/api/roles/${id}`, details);
      toast(res.message, 'success');
      setEditingDetails(false);
      after();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  const toggle = async () => {
    const disabling = r.isActive;
    if (
      !(await confirm({
        title: disabling ? 'Disable role?' : 'Enable role?',
        danger: disabling,
        confirmLabel: disabling ? 'Disable' : 'Enable',
        message: disabling
          ? `The ${data.members.length} member(s) of “${r.name}” lose its permissions until it is enabled again.`
          : `Members of “${r.name}” regain its permissions.`,
      }))
    )
      return;
    try {
      const res = await post(`/api/roles/${id}/toggle`);
      toast(res.message, 'success');
      after();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  const remove = async () => {
    if (
      !(await confirm({
        title: 'Delete role?',
        danger: true,
        confirmLabel: 'Delete',
        message: `Delete the role “${r.name}”? This cannot be undone.`,
      }))
    )
      return;
    try {
      const res = await del(`/api/roles/${id}`);
      toast(res.message, 'success');
      onChanged();
      navigate('/roles');
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  return (
    <>
      <div className="card">
        <div className="card-body role-head">
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="flex items-center gap-2 wrap">
              <h2 style={{ fontSize: 18 }}>{r.name}</h2>
              <code className="text-muted">{r.code}</code>
              {r.isSystem && (
                <span className="badge badge-primary">
                  <i className="fa-solid fa-shield-halved" /> System role
                </span>
              )}
              <span className={`badge badge-dot ${r.isActive ? 'badge-success' : 'badge-danger'}`}>
                {r.isActive ? 'Active' : 'Disabled'}
              </span>
            </div>
            <p className="text-2 mt-1">{r.description || <span className="text-muted">No description.</span>}</p>
            <p className="text-xs text-muted mt-2">
              Created {fmtDate(r.createdAt)} · last changed {fmtDateTime(r.updatedAt)}
            </p>
          </div>
          <div className="flex gap-2 wrap" style={{ alignItems: 'flex-start' }}>
            {ed.canEdit && (
              <button className="btn btn-secondary btn-sm" onClick={() => setEditingDetails(true)}>
                <i className="fa-solid fa-pen" /> Rename
              </button>
            )}
            {ed.canEdit && r.code !== 'SUPER_ADMIN' && (
              <button className="btn btn-secondary btn-sm" onClick={toggle}>
                <i className={`fa-solid ${r.isActive ? 'fa-toggle-off' : 'fa-toggle-on'}`} />{' '}
                {r.isActive ? 'Disable' : 'Enable'}
              </button>
            )}
            {ed.canDelete && (
              <button className="btn btn-danger-outline btn-sm" onClick={remove}>
                <i className="fa-solid fa-trash-can" />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="tabs" style={{ marginTop: 20 }}>
        <button
          className={`tab ${tab === 'permissions' ? 'active' : ''}`}
          onClick={() => setParams({ tab: 'permissions' }, { replace: true })}
        >
          <i className="fa-solid fa-table-cells" /> Permissions <span className="count-pill">{original.size}</span>
        </button>
        <button
          className={`tab ${tab === 'members' ? 'active' : ''}`}
          onClick={() => setParams({ tab: 'members' }, { replace: true })}
        >
          <i className="fa-solid fa-users" /> Members <span className="count-pill">{data.members.length}</span>
        </button>
        <button
          className={`tab ${tab === 'review' ? 'active' : ''}`}
          onClick={() => setParams({ tab: 'review' }, { replace: true })}
        >
          <i className="fa-solid fa-scale-balanced" /> Risk review{' '}
          {data.sodConflicts.length > 0 && <span className="count-pill attention">{data.sodConflicts.length}</span>}
        </button>
      </div>

      {tab === 'permissions' && (
        <div className="card">
          {ed.lockedReason && (
            <div className="lock-note">
              <i className="fa-solid fa-lock" /> {ed.lockedReason}
            </div>
          )}
          {editable && ed.isOwnRole && (
            <div className="lock-note warn">
              <i className="fa-solid fa-triangle-exclamation" /> You hold this role. You cannot remove permission
              editing from it.
            </div>
          )}
          {editable && ed.assignable.length < registry.all.length && (
            <div className="lock-note">
              <i className="fa-solid fa-circle-info" /> Rights you do not hold yourself are greyed out: you can neither
              give nor remove them.
            </div>
          )}
          <PermissionMatrix
            registry={registry}
            value={codes}
            onChange={editable ? setCodes : undefined}
            allowed={editable ? new Set(ed.assignable) : undefined}
          />
          {editable && (
            <div className={`save-bar ${dirty ? 'dirty' : ''}`}>
              <span className="text-sm">
                {dirty ? (
                  <>
                    <strong>Unsaved changes:</strong> <span className="text-success">+{added.length}</span> /{' '}
                    <span className="text-danger">−{removed.length}</span> rights
                  </>
                ) : (
                  <span className="text-muted">No unsaved changes</span>
                )}
              </span>
              <div className="flex gap-2">
                <button
                  className="btn btn-secondary btn-sm"
                  disabled={!dirty}
                  onClick={() => setCodes(new Set(original))}
                >
                  Discard
                </button>
                <button className="btn btn-primary btn-sm" disabled={!dirty || saving} onClick={savePermissions}>
                  <i className="fa-solid fa-floppy-disk" /> Save permissions
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'members' && (
        <div className="card">
          <div className="card-header">
            <div>
              <div className="card-title">
                <i className="fa-solid fa-users" /> Members
              </div>
              <div className="card-subtitle">Assign roles to people from their user page.</div>
            </div>
          </div>
          {data.members.length === 0 ? (
            <Empty icon="fa-solid fa-users" title="Nobody holds this role" />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Department</th>
                    <th>Assigned</th>
                    <th>Valid until</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.members.map((m) => (
                    <tr key={m.userId} className="clickable" onClick={() => navigate(`/users/${m.userId}?tab=access`)}>
                      <td>
                        <div className="cell-main">{m.name || m.userName}</div>
                        <div className="cell-sub">
                          @{m.userName}
                          {!m.isActive && ' · inactive account'}
                        </div>
                      </td>
                      <td>{m.department ?? '—'}</td>
                      <td>
                        {fmtDate(m.assignedAt)}
                        {m.assignedBy && <div className="cell-sub">by {m.assignedBy}</div>}
                      </td>
                      <td>
                        {m.expiresAt ? (
                          <span className={`badge ${m.expired ? 'badge-danger' : 'badge-warning'}`}>
                            {m.expired ? 'Expired ' : ''}
                            {fmtDate(m.expiresAt)}
                          </span>
                        ) : (
                          <span className="text-muted">Permanent</span>
                        )}
                      </td>
                      <td className="actions">
                        <i className="fa-solid fa-chevron-right text-muted" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'review' && (
        <div className="grid grid-2">
          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <i className="fa-solid fa-scale-balanced" /> Segregation of duties
              </div>
            </div>
            <div className="card-body">
              <SodWarnings registry={registry} codes={original} />
            </div>
            <div className="card-body" style={{ borderTop: '1px solid var(--border)' }}>
              <div className="text-sm fw-600 mb-2">Sensitive rights in this role</div>
              <div className="flex wrap gap-2">
                {registry.privileged
                  .filter((c) => original.has(c))
                  .map((c) => (
                    <span key={c} className="perm-chip on">
                      <i className="fa-solid fa-triangle-exclamation" /> {registry.labels[c]}
                    </span>
                  ))}
                {!registry.privileged.some((c) => original.has(c)) && <span className="text-muted text-sm">None</span>}
              </div>
            </div>
          </div>
          <div className="card">
            <div className="card-header">
              <div className="card-title">
                <i className="fa-solid fa-bars" /> Menu of a member
              </div>
            </div>
            <MenuPreview registry={registry} codes={original} />
          </div>
        </div>
      )}

      <Modal
        open={editingDetails}
        title="Role details"
        onClose={() => setEditingDetails(false)}
        footer={
          <>
            <button className="btn btn-secondary" onClick={() => setEditingDetails(false)}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={saveDetails}>
              <i className="fa-solid fa-floppy-disk" /> Save
            </button>
          </>
        }
      >
        <div className="form-group">
          <label className="form-label">
            Name<span className="req">*</span>
          </label>
          <input
            className="form-control"
            value={details.name}
            maxLength={100}
            onChange={(e) => setDetails({ ...details, name: e.target.value })}
          />
        </div>
        <div className="form-group">
          <label className="form-label">Description</label>
          <textarea
            className="form-control"
            value={details.description}
            maxLength={500}
            onChange={(e) => setDetails({ ...details, description: e.target.value })}
          />
        </div>
      </Modal>
    </>
  );
}
function CreateRole({ roles, onClose, onCreated }) {
  const { toast } = useFeedback();
  const [form, setForm] = useState({ name: '', description: '', copyFromRoleId: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const r = await post('/api/roles', {
        ...form,
        copyFromRoleId: form.copyFromRoleId ? Number(form.copyFromRoleId) : null,
      });
      toast(r.message, 'success');
      onCreated(r.data.id);
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      title="New role"
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy || !form.name.trim()} onClick={save}>
            <i className="fa-solid fa-plus" /> Create role
          </button>
        </>
      }
    >
      <div className="form-group">
        <label className="form-label">
          Name<span className="req">*</span>
        </label>
        <input
          className="form-control"
          value={form.name}
          maxLength={100}
          autoFocus
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          placeholder="e.g. Branch Records Supervisor"
        />
      </div>
      <div className="form-group">
        <label className="form-label">Description</label>
        <textarea
          className="form-control"
          value={form.description}
          maxLength={500}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          placeholder="Who should hold this role and why"
        />
      </div>
      <div className="form-grid">
        <div className="form-group">
          <label className="form-label">Start from</label>
          <select
            className="form-select"
            value={form.copyFromRoleId}
            onChange={(e) => setForm({ ...form, copyFromRoleId: e.target.value })}
          >
            <option value="">Dashboard only (minimum)</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                Copy of {r.name}
              </option>
            ))}
          </select>
          <div className="form-hint">Only rights you hold yourself are copied.</div>
        </div>
      </div>
    </Modal>
  );
}

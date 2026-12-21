import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { errorMessage, post } from '../api/client';
import { homeRoute, setFlash, takeFlash, useAuth } from '../auth/AuthContext';
import { Modal } from '../components/Feedback';
function Alert({ flash, onClose }) {
  if (!flash) return null;
  const icon = {
    success: 'fa-circle-check',
    error: 'fa-circle-exclamation',
    warning: 'fa-triangle-exclamation',
    info: 'fa-circle-info',
  }[flash.type];
  return (
    <div className={`alert alert-${flash.type}`} role="alert">
      <i className={`fa-solid ${icon}`} />
      <div className="alert-body">{flash.message}</div>
      {onClose && (
        <button className="alert-close" onClick={onClose} aria-label="Dismiss">
          ×
        </button>
      )}
    </div>
  );
}
export function AuthShell({ children, wide }) {
  const { config } = useAuth();
  return (
    <div className="auth">
      <aside className="auth-aside">
        <div className="brand">
          <span className="brand-mark">
            <i className="fa-solid fa-building-columns" />
          </span>
          <span className="brand-text">
            <span className="brand-name">{config?.brandName}</span>
            <span className="brand-org" style={{ color: '#8ea0bb' }}>
              {config?.orgName}
            </span>
          </span>
        </div>
        <div>
          <h2>Secure, compliant records management for regulated institutions.</h2>
          <p className="lead">
            Centralise, classify and retrieve institutional documents with complete accountability.
          </p>
          <ul className="auth-features">
            <li>
              <i className="fa-solid fa-user-shield" />
              <span>
                <strong style={{ color: '#fff' }}>Role-based access control</strong>
                <br />
                Module × action permissions, department data scope and time-bound roles.
              </span>
            </li>
            <li>
              <i className="fa-solid fa-scale-balanced" />
              <span>
                <strong style={{ color: '#fff' }}>Maker-checker &amp; segregation of duties</strong>
                <br />
                Uploads are approved by a second person; conflicting rights are flagged.
              </span>
            </li>
            <li>
              <i className="fa-solid fa-clock-rotate-left" />
              <span>
                <strong style={{ color: '#fff' }}>Complete audit trail</strong>
                <br />
                Every view, upload, download, permission change and sign-in is logged.
              </span>
            </li>
            <li>
              <i className="fa-solid fa-lock" />
              <span>
                <strong style={{ color: '#fff' }}>Hardened authentication</strong>
                <br />
                Lockout protection, idle timeouts and administrator-controlled sessions.
              </span>
            </li>
          </ul>
        </div>
        <p className="legal">
          Authorised use only. Activity on this system is monitored and recorded in accordance with institutional
          policy.
        </p>
      </aside>
      <main className="auth-main">
        <div className={`auth-card ${wide ? 'wide' : ''}`}>
          <div className="auth-mobile-brand">
            <span className="brand-mark">
              <i className="fa-solid fa-building-columns" />
            </span>
            <span className="brand-name" style={{ fontWeight: 700, fontSize: 16 }}>
              {config?.brandName}
            </span>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
function PasswordInput({ value, onChange, autoComplete, id, autoFocus }) {
  const [show, setShow] = useState(false);
  return (
    <div className="input-icon">
      <i className="fa-solid fa-lock" />
      <input
        id={id}
        type={show ? 'text' : 'password'}
        className="form-control"
        value={value}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        required
      />
      <button
        type="button"
        className="input-action"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? 'Hide password' : 'Show password'}
      >
        <i className={`fa-regular ${show ? 'fa-eye-slash' : 'fa-eye'}`} />
      </button>
    </div>
  );
}
export function PasswordMeter({ value }) {
  let s = 0;
  if (value.length >= 10) s++;
  if (/[A-Z]/.test(value) && /[a-z]/.test(value)) s++;
  if (/\d/.test(value)) s++;
  if (/[^A-Za-z0-9]/.test(value) && value.length >= 12) s++;
  const colors = ['var(--danger)', 'var(--warning)', '#c9a227', 'var(--success)'];
  return (
    <div className="pw-meter">
      {[0, 1, 2, 3].map((i) => (
        <span key={i} style={{ background: i < s ? colors[s - 1] : undefined }} />
      ))}
    </div>
  );
}
/* ============================================================================ login */
export function LoginPage() {
  const { me, login, config } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [userName, setUserName] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [flash, setFlashState] = useState(() => takeFlash());
  const [forgot, setForgot] = useState(false);
  if (me) return <Navigate to={me.mustChangePassword ? '/change-password' : homeRoute(me)} replace />;
  const submit = async (e) => {
    e.preventDefault();
    if (!userName.trim() || !password) {
      setFlashState({ type: 'error', message: 'Please enter both username and password.' });
      return;
    }
    setBusy(true);
    try {
      const m = await login(userName.trim(), password, remember);
      if (m.mustChangePassword) navigate('/change-password', { replace: true });
      else {
        setFlash('success', `Welcome back, ${m.displayName}.`);
        const from = location.state?.from;
        navigate(from && from !== '/login' ? from : homeRoute(m), { replace: true });
      }
    } catch (err) {
      setFlashState({ type: 'error', message: errorMessage(err) });
      setPassword('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthShell>
      <h1>Sign in</h1>
      <p className="sub">Use your institutional credentials to access the archive.</p>
      <Alert flash={flash} onClose={() => setFlashState(null)} />
      <form onSubmit={submit} noValidate>
        <div className="form-group">
          <label className="form-label" htmlFor="username">
            Username
          </label>
          <div className="input-icon">
            <i className="fa-regular fa-user" />
            <input
              id="username"
              className="form-control"
              value={userName}
              onChange={(e) => setUserName(e.target.value)}
              autoComplete="username"
              autoFocus
              required
            />
          </div>
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="password">
            Password
          </label>
          <PasswordInput id="password" value={password} onChange={setPassword} autoComplete="current-password" />
        </div>
        <div className="flex items-center justify-between mb-6">
          <label className="check">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Keep me signed
            in on this device
          </label>
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => setForgot(true)}>
            Forgot password?
          </button>
        </div>
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>
          <i className={`fa-solid ${busy ? 'fa-circle-notch spin' : 'fa-right-to-bracket'}`} />{' '}
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
      {config?.allowRegistration && (
        <div className="auth-foot">
          New staff member? <Link to="/register">Request an account</Link>
        </div>
      )}
      <div className="security-note">
        <i className="fa-solid fa-shield-halved" /> Accounts are locked for {config?.lockoutMinutes} minutes after{' '}
        {config?.lockoutThreshold} failed attempts.
      </div>
      <Modal
        open={forgot}
        size="sm"
        title="Forgot your password?"
        onClose={() => setForgot(false)}
        footer={
          <button className="btn btn-primary" onClick={() => setForgot(false)}>
            Understood
          </button>
        }
      >
        <p className="text-2">For security reasons, passwords can only be reset by a system administrator.</p>
        <p className="text-2 mt-3">
          Contact your IT service desk or archive administrator with your username. You will receive a temporary
          password and must set a new one at your next sign-in.
        </p>
      </Modal>
    </AuthShell>
  );
}
/* ============================================================================ register */
export function RegisterPage() {
  const { me, config } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    userName: '',
    email: '',
    employeeId: '',
    designation: '',
    password: '',
    confirmPassword: '',
    agreeTerms: false,
  });
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState([]);
  if (me) return <Navigate to={homeRoute(me)} replace />;
  if (config && !config.allowRegistration) {
    setFlash('info', 'Self-registration is disabled. Please contact your system administrator.');
    return <Navigate to="/login" replace />;
  }
  const field = (k) => (e) =>
    setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErrors([]);
    try {
      const r = await post('/api/auth/register', form);
      setFlash('success', r.message);
      navigate('/login');
    } catch (err) {
      const ex = err;
      setErrors(ex.errors?.length ? ex.errors : [errorMessage(err)]);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthShell wide>
      <h1>Request an account</h1>
      <p className="sub">Your request is reviewed by an administrator, who assigns your role and department.</p>
      {errors.length > 0 && (
        <div className="alert alert-error">
          <i className="fa-solid fa-circle-exclamation" />
          <div className="alert-body">
            {errors.length === 1 ? (
              errors[0]
            ) : (
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {errors.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
      <form onSubmit={submit}>
        <div className="form-grid">
          <div className="form-group">
            <label className="form-label">
              First name<span className="req">*</span>
            </label>
            <input
              className="form-control"
              value={form.firstName}
              onChange={field('firstName')}
              required
              maxLength={150}
              autoFocus
            />
          </div>
          <div className="form-group">
            <label className="form-label">Last name</label>
            <input className="form-control" value={form.lastName} onChange={field('lastName')} maxLength={150} />
          </div>
          <div className="form-group">
            <label className="form-label">
              Username<span className="req">*</span>
            </label>
            <input
              className="form-control"
              value={form.userName}
              onChange={field('userName')}
              required
              minLength={3}
              maxLength={150}
              autoComplete="username"
            />
          </div>
          <div className="form-group">
            <label className="form-label">
              Work email<span className="req">*</span>
            </label>
            <input
              type="email"
              className="form-control"
              value={form.email}
              onChange={field('email')}
              required
              autoComplete="email"
            />
          </div>
          <div className="form-group">
            <label className="form-label">Employee ID</label>
            <input className="form-control" value={form.employeeId} onChange={field('employeeId')} maxLength={30} />
          </div>
          <div className="form-group">
            <label className="form-label">Designation</label>
            <input
              className="form-control"
              value={form.designation}
              onChange={field('designation')}
              maxLength={100}
              placeholder="e.g. Senior Officer"
            />
          </div>
          <div className="form-group">
            <label className="form-label">
              Password<span className="req">*</span>
            </label>
            <input
              type="password"
              className="form-control"
              value={form.password}
              onChange={field('password')}
              required
              autoComplete="new-password"
            />
            <PasswordMeter value={form.password} />
            <div className="form-hint">{config?.passwordPolicy}</div>
          </div>
          <div className="form-group">
            <label className="form-label">
              Confirm password<span className="req">*</span>
            </label>
            <input
              type="password"
              className="form-control"
              value={form.confirmPassword}
              onChange={field('confirmPassword')}
              required
              autoComplete="new-password"
            />
          </div>
        </div>
        <div className="form-group">
          <label className="check">
            <input type="checkbox" checked={form.agreeTerms} onChange={field('agreeTerms')} required /> I agree to use
            this system only for authorised business purposes and accept that my activity is monitored.
          </label>
        </div>
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>
          <i className={`fa-solid ${busy ? 'fa-circle-notch spin' : 'fa-paper-plane'}`} />{' '}
          {busy ? 'Submitting…' : 'Submit request'}
        </button>
      </form>
      <div className="auth-foot">
        Already have an account? <Link to="/login">Sign in</Link>
      </div>
    </AuthShell>
  );
}
/* ============================================================================ forced password change */
export function ChangePasswordPage() {
  const { me, config, refresh, logout } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [busy, setBusy] = useState(false);
  const [flash, setFlashState] = useState({
    type: 'info',
    message: 'For your security, please set a new password before continuing.',
  });
  useEffect(() => {
    if (me && !me.mustChangePassword) navigate(homeRoute(me), { replace: true });
  }, [me, navigate]);
  if (!me) return <Navigate to="/login" replace />;
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await post('/api/account/password', form);
      setFlash('success', 'Your password was changed.');
      await refresh();
    } catch (err) {
      setFlashState({ type: 'error', message: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthShell>
      <h1>Set a new password</h1>
      <p className="sub">
        Signed in as <strong>{me.userName}</strong>. A new password is required for this account.
      </p>
      <Alert flash={flash} />
      <form onSubmit={submit}>
        <div className="form-group">
          <label className="form-label">Current (temporary) password</label>
          <PasswordInput
            value={form.currentPassword}
            onChange={(v) => setForm((f) => ({ ...f, currentPassword: v }))}
            autoComplete="current-password"
            autoFocus
          />
        </div>
        <div className="form-group">
          <label className="form-label">New password</label>
          <PasswordInput
            value={form.newPassword}
            onChange={(v) => setForm((f) => ({ ...f, newPassword: v }))}
            autoComplete="new-password"
          />
          <PasswordMeter value={form.newPassword} />
          <div className="form-hint">{config?.passwordPolicy}</div>
        </div>
        <div className="form-group">
          <label className="form-label">Confirm new password</label>
          <PasswordInput
            value={form.confirmPassword}
            onChange={(v) => setForm((f) => ({ ...f, confirmPassword: v }))}
            autoComplete="new-password"
          />
        </div>
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>
          <i className={`fa-solid ${busy ? 'fa-circle-notch spin' : 'fa-key'}`} /> Change password and continue
        </button>
      </form>
      <div className="auth-foot">
        <button className="btn btn-ghost btn-sm" onClick={() => logout()}>
          Sign out instead
        </button>
      </div>
    </AuthShell>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { get, post } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { timeAgo } from '../utils/format';
import { Avatar } from './ui';
import { PreviewProvider } from './PreviewModal';
function useTheme() {
  const [theme, setTheme] = useState(() => document.documentElement.getAttribute('data-theme') ?? 'light');
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem('archive-theme', next);
    } catch {
      /* ignore */
    }
    setTheme(next);
  };
  return [theme, toggle];
}
function Dropdown({ button, children, className }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const location = useLocation();
  useEffect(() => setOpen(false), [location]);
  useEffect(() => {
    if (!open) return;
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className={`dropdown ${open ? 'open' : ''}`} ref={ref}>
      {button(() => setOpen((o) => !o))}
      <div className={`dropdown-menu ${className ?? ''}`}>{children}</div>
    </div>
  );
}
/** Where the top-bar search applies, so a search never throws the user onto another page. */
function searchScope(pathname) {
  const rules = [
    ['/folders', '/folders', 'search', 'Search folders, customer names, A/C numbers…'],
    ['/documents', '/documents', 'q', 'Search documents…'],
    ['/dashboard', '/dashboard', 'q', 'Search customer name, A/C number, documents…'],
    ['/users', '/users', 'q', 'Search users…'],
    ['/logs/activity', '/logs/activity', 'q', 'Search the activity log…'],
    ['/logs/login', '/logs/login', 'q', 'Search the login log…'],
    ['/master-data', pathname, 'q', 'Search master data…'],
  ];
  const r = rules.find(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  return r ? { to: r[1], param: r[2], placeholder: r[3] } : null;
}
export default function Layout() {
  const { me, config, can, canAny, logout, setUnread } = useAuth();
  const [theme, toggleTheme] = useTheme();
  const [navOpen, setNavOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const [search, setSearch] = useState('');
  const searchRef = useRef(null);
  useEffect(() => setNavOpen(false), [location]);
  const scope = searchScope(location.pathname);
  useEffect(() => {
    setSearch(scope ? (params.get(scope.param) ?? '') : '');
  }, [scope?.to, scope?.param, params]); // eslint-disable-line react-hooks/exhaustive-deps
  const loadNotifications = useCallback(() => {
    get('/api/notifications/recent', undefined, true)
      .then((r) => {
        setNotifications(r.items);
        setUnread(r.unreadCount);
      })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    loadNotifications();
    const t = setInterval(loadNotifications, 60_000);
    return () => clearInterval(t);
  }, [loadNotifications]);
  // "/" focuses the global search
  useEffect(() => {
    const onKey = (e) => {
      const tag = e.target.tagName;
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  if (!me) return null;
  const onSearch = (e) => {
    e.preventDefault();
    const term = search.trim();
    // Search inside the page the user is on; only pages without a search of their own fall back to Documents.
    const target = scope ?? { to: '/documents', param: 'q' };
    navigate(`${target.to}${term ? `?${target.param}=${encodeURIComponent(term)}` : ''}`);
  };
  const markAll = async () => {
    await post('/api/notifications/read-all').catch(() => undefined);
    loadNotifications();
  };
  const openNotification = async (n) => {
    if (!n.isRead) await post(`/api/notifications/${n.id}/read`).catch(() => undefined);
    loadNotifications();
    navigate(n.link || '/notifications');
  };
  const masterData = canAny(
    'MDM.DEPARTMENTS.VIEW',
    'MDM.CATEGORIES.VIEW',
    'MDM.FILE_TYPES.VIEW',
    'ARC.FOLDERS.CREATE',
    'ARC.FOLDERS.EDIT',
    'ARC.FOLDERS.DELETE',
  );
  const link = (to, icon, label, extra) => (
    <NavLink to={to} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
      <i className={`fa-solid ${icon}`} /> {label}
      {extra}
    </NavLink>
  );
  const unread = me.unreadNotifications;
  const roleLabel = me.isSuperUser ? 'Superuser' : me.roleNames || 'No role assigned';
  return (
    <PreviewProvider>
      <div className={`app ${collapsed ? 'nav-collapsed' : ''}`}>
        <aside className={`sidebar ${navOpen ? 'open' : ''}`} aria-label="Main navigation">
          <Link className="sidebar-brand" to="/">
            <span className="brand-mark">
              <i className="fa-solid fa-building-columns" />
            </span>
            <span className="brand-text">
              <span className="brand-name">{config?.brandName}</span>
              <span className="brand-org">{config?.orgName}</span>
            </span>
          </Link>

          <nav className="sidebar-nav">
            <div className="nav-section">
              <div className="nav-heading">Workspace</div>
              {can('ARC.DASHBOARD.VIEW') && link('/dashboard', 'fa-gauge-high', 'Dashboard')}
              {can('ARC.DOCUMENTS.VIEW') && link('/documents', 'fa-file-lines', 'Documents')}
              {can('ARC.FOLDERS.VIEW') && link('/folders', 'fa-folder-tree', 'Folders')}
              {can('ARC.DOCUMENTS.CREATE') && link('/upload', 'fa-cloud-arrow-up', 'Upload')}
            </div>

            {masterData && (
              <div className="nav-section">
                <div className="nav-heading">Administration</div>
                {link('/master-data', 'fa-sliders', 'Master Data')}
              </div>
            )}

            {canAny('SEC.USERS.VIEW', 'SEC.ROLES.VIEW') && (
              <div className="nav-section">
                <div className="nav-heading">Identity &amp; Access</div>
                {can('SEC.USERS.VIEW') && link('/users', 'fa-users', 'Users')}
                {can('SEC.ROLES.VIEW') && link('/roles', 'fa-user-shield', 'Roles & Permissions')}
              </div>
            )}

            {canAny('AUD.ACTIVITY_LOG.VIEW', 'AUD.LOGIN_LOG.VIEW') && (
              <div className="nav-section">
                <div className="nav-heading">Audit &amp; Compliance</div>
                {can('AUD.ACTIVITY_LOG.VIEW') && link('/logs/activity', 'fa-clock-rotate-left', 'Activity Log')}
                {can('AUD.LOGIN_LOG.VIEW') && link('/logs/login', 'fa-right-to-bracket', 'Login Log')}
              </div>
            )}

            <div className="nav-section">
              <div className="nav-heading">Account</div>
              {link(
                '/notifications',
                'fa-bell',
                'Notifications',
                unread > 0 ? <span className="nav-badge">{unread}</span> : null,
              )}
              {link('/account', 'fa-user-gear', 'My Account')}
            </div>
          </nav>

          <div className="sidebar-footer">
            <Avatar name={me.displayName} url={me.avatarUrl} />
            <div className="user-meta">
              <span className="user-name truncate">{me.displayName}</span>
              <span className="user-role truncate">{roleLabel}</span>
            </div>
            <button className="icon-btn" title="Sign out" onClick={() => logout()}>
              <i className="fa-solid fa-right-from-bracket" />
            </button>
          </div>
        </aside>
        <div className={`sidebar-backdrop ${navOpen ? 'open' : ''}`} onClick={() => setNavOpen(false)} />

        <div className="main">
          <div className="classification-bar">
            <i className="fa-solid fa-lock" /> INTERNAL USE ONLY · Authorised personnel · All activity is monitored and
            recorded
          </div>
          <header className="topbar">
            <button
              className="icon-btn"
              title="Show or hide the menu"
              aria-label="Show or hide the menu"
              onClick={() => (window.innerWidth > 1024 ? setCollapsed((c) => !c) : setNavOpen((o) => !o))}
            >
              <i className="fa-solid fa-bars" />
            </button>

            {can('ARC.DOCUMENTS.VIEW') && (
              <form className="topbar-search" onSubmit={onSearch} role="search">
                <i className="fa-solid fa-magnifying-glass" />
                <input
                  ref={searchRef}
                  type="search"
                  placeholder={scope?.placeholder ?? 'Search documents, folders, departments…'}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  autoComplete="off"
                />
                <kbd title="Search (shortcut: /)">/</kbd>
              </form>
            )}

            <div className="topbar-actions">
              {me.department && (
                <span className="scope-chip" title="Your data scope">
                  <i className="fa-solid fa-building" />{' '}
                  {can('ARC.DOCUMENTS.VIEW_ALL') ? 'All departments' : me.department.name}
                </span>
              )}
              <button className="icon-btn" onClick={toggleTheme} title="Toggle light / dark theme">
                <i className={`fa-solid ${theme === 'dark' ? 'fa-sun' : 'fa-moon'}`} />
              </button>

              <Dropdown
                className="notif-menu"
                button={(toggle) => (
                  <button
                    className="icon-btn"
                    onClick={() => {
                      toggle();
                      loadNotifications();
                    }}
                    title="Notifications"
                    aria-label="Notifications"
                  >
                    <i className="fa-regular fa-bell" />
                    {unread > 0 && <span className="dot-count">{unread > 99 ? '99+' : unread}</span>}
                  </button>
                )}
              >
                <div className="notif-head">
                  <strong>Notifications</strong>
                  <button className="btn btn-ghost btn-xs" onClick={markAll}>
                    Mark all as read
                  </button>
                </div>
                <div className="notif-list">
                  {notifications.length === 0 && (
                    <div className="empty" style={{ padding: '32px 16px' }}>
                      <div className="empty-icon">
                        <i className="fa-regular fa-bell-slash" />
                      </div>
                      <p>You're all caught up.</p>
                    </div>
                  )}
                  {notifications.map((n) => (
                    <button
                      key={n.id}
                      className={`notif-item ${n.isRead ? '' : 'unread'}`}
                      onClick={() => openNotification(n)}
                    >
                      <span className={`notif-dot ${n.type.toLowerCase()}`}>
                        <i
                          className={`fa-solid ${n.type === 'WARNING' || n.type === 'ERROR' ? 'fa-triangle-exclamation' : n.type === 'SUCCESS' ? 'fa-check' : 'fa-info'}`}
                        />
                      </span>
                      <span style={{ minWidth: 0 }}>
                        <span className="msg d-block">{n.message}</span>
                        <span className="time d-block">{timeAgo(n.createdAt)}</span>
                      </span>
                    </button>
                  ))}
                </div>
                <div className="notif-foot">
                  <Link to="/notifications">View all notifications</Link>
                </div>
              </Dropdown>

              <Dropdown
                button={(toggle) => (
                  <button className="icon-btn account-btn" onClick={toggle} aria-label="Account menu">
                    <Avatar name={me.displayName} url={me.avatarUrl} size="sm" />
                    <i className="fa-solid fa-chevron-down text-muted" style={{ fontSize: 10 }} />
                  </button>
                )}
              >
                <div className="dropdown-header">
                  <div className="fw-600">{me.displayName}</div>
                  <div className="text-xs text-muted">{me.email || me.userName}</div>
                  <div className="mt-2 flex wrap gap-2">
                    <span className="badge badge-primary">{roleLabel}</span>
                  </div>
                </div>
                <Link className="dropdown-item" to="/account">
                  <i className="fa-solid fa-user" /> My profile
                </Link>
                <Link className="dropdown-item" to="/account?tab=security">
                  <i className="fa-solid fa-shield-halved" /> Security &amp; sessions
                </Link>
                <Link className="dropdown-item" to="/account?tab=access">
                  <i className="fa-solid fa-key" /> My access
                </Link>
                <div className="dropdown-divider" />
                <button className="dropdown-item danger" onClick={() => logout()}>
                  <i className="fa-solid fa-right-from-bracket" /> Sign out
                </button>
              </Dropdown>
            </div>
          </header>

          <main className="content" id="content">
            <Outlet />
          </main>

          <footer className="app-footer">
            <span>
              <i className="fa-solid fa-shield-halved" /> {config?.brandName} · v{config?.version} · All activity on
              this system is monitored and recorded.
            </span>
            <span>
              © {new Date().getFullYear()} {config?.orgName}
            </span>
          </footer>
        </div>
      </div>
    </PreviewProvider>
  );
}

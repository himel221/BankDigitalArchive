import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, homeRoute, useAuth } from './auth/AuthContext';
import { FeedbackProvider } from './components/Feedback';
import Layout from './components/Layout';
import { FlashToast } from './components/FlashToast';
import Account, { Notifications } from './pages/Account';
import { ChangePasswordPage, LoginPage, RegisterPage } from './pages/AuthPages';
import Dashboard from './pages/Dashboard';
import DocumentDetail from './pages/DocumentDetail';
import Documents from './pages/Documents';
import { Forbidden, NotFound } from './pages/ErrorPages';
import Folders, { FolderDetail } from './pages/Folders';
import { ActivityLog, LoginLog } from './pages/Logs';
import MasterData from './pages/MasterData';
import PrintReport from './pages/PrintReport';
import Roles from './pages/Roles';
import Upload from './pages/Upload';
import UserDetail from './pages/UserDetail';
import Users, { UserCreate } from './pages/Users';
function Splash() {
  return (
    <div className="splash">
      <span className="brand-mark">
        <i className="fa-solid fa-building-columns" />
      </span>
      <i className="fa-solid fa-circle-notch spin" />
    </div>
  );
}
/** Signed in, password up to date. */
function RequireAuth({ children }) {
  const { me, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Splash />;
  if (!me) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (me.mustChangePassword) return <Navigate to="/change-password" replace />;
  return <>{children}</>;
}
/** Hides screens the role does not include. The API enforces the same rule on every request. */
function Perm({ any, children }) {
  const { canAny } = useAuth();
  return canAny(...any) ? <>{children}</> : <Forbidden />;
}
function Home() {
  const { me } = useAuth();
  return <Navigate to={homeRoute(me)} replace />;
}
function AppRoutes() {
  const { loading } = useAuth();
  if (loading) return <Splash />;
  const MASTER = [
    'MDM.DEPARTMENTS.VIEW',
    'MDM.CATEGORIES.VIEW',
    'MDM.FILE_TYPES.VIEW',
    'ARC.FOLDERS.CREATE',
    'ARC.FOLDERS.EDIT',
    'ARC.FOLDERS.DELETE',
  ];
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/change-password" element={<ChangePasswordPage />} />
      <Route
        path="/print/:module"
        element={
          <RequireAuth>
            <PrintReport />
          </RequireAuth>
        }
      />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<Home />} />
        <Route
          path="dashboard"
          element={
            <Perm any={['ARC.DASHBOARD.VIEW']}>
              <Dashboard />
            </Perm>
          }
        />
        <Route
          path="documents"
          element={
            <Perm any={['ARC.DOCUMENTS.VIEW']}>
              <Documents />
            </Perm>
          }
        />
        <Route
          path="documents/:id"
          element={
            <Perm any={['ARC.DOCUMENTS.VIEW']}>
              <DocumentDetail />
            </Perm>
          }
        />
        <Route
          path="upload"
          element={
            <Perm any={['ARC.DOCUMENTS.CREATE']}>
              <Upload />
            </Perm>
          }
        />
        <Route
          path="folders"
          element={
            <Perm any={['ARC.FOLDERS.VIEW']}>
              <Folders />
            </Perm>
          }
        />
        <Route
          path="folders/:id"
          element={
            <Perm any={['ARC.FOLDERS.VIEW']}>
              <FolderDetail />
            </Perm>
          }
        />
        <Route
          path="master-data"
          element={
            <Perm any={MASTER}>
              <MasterData />
            </Perm>
          }
        />
        <Route
          path="master-data/:tab"
          element={
            <Perm any={MASTER}>
              <MasterData />
            </Perm>
          }
        />
        <Route
          path="users"
          element={
            <Perm any={['SEC.USERS.VIEW']}>
              <Users />
            </Perm>
          }
        />
        <Route
          path="users/new"
          element={
            <Perm any={['SEC.USERS.CREATE']}>
              <UserCreate />
            </Perm>
          }
        />
        <Route
          path="users/:id"
          element={
            <Perm any={['SEC.USERS.VIEW']}>
              <UserDetail />
            </Perm>
          }
        />
        <Route
          path="roles"
          element={
            <Perm any={['SEC.ROLES.VIEW']}>
              <Roles />
            </Perm>
          }
        />
        <Route
          path="roles/:id"
          element={
            <Perm any={['SEC.ROLES.VIEW']}>
              <Roles />
            </Perm>
          }
        />
        <Route
          path="logs/activity"
          element={
            <Perm any={['AUD.ACTIVITY_LOG.VIEW']}>
              <ActivityLog />
            </Perm>
          }
        />
        <Route
          path="logs/login"
          element={
            <Perm any={['AUD.LOGIN_LOG.VIEW']}>
              <LoginLog />
            </Perm>
          }
        />
        <Route path="account" element={<Account />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="403" element={<Forbidden />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <FeedbackProvider>
          <FlashToast />
          <AppRoutes />
        </FeedbackProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

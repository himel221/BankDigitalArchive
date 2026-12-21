import { Link } from 'react-router-dom';
import { homeRoute, useAuth } from '../auth/AuthContext';
export function ErrorPage({ code, title, message }) {
  const { me } = useAuth();
  return (
    <div className="error-page">
      <div>
        <div className="error-code">{code}</div>
        <h1>{title}</h1>
        <p>{message}</p>
        <div className="flex gap-2 mt-6" style={{ justifyContent: 'center' }}>
          <Link to={homeRoute(me)} className="btn btn-primary">
            <i className="fa-solid fa-house" /> Go to my start page
          </Link>
          <Link to="/account?tab=access" className="btn btn-secondary">
            <i className="fa-solid fa-key" /> View my access
          </Link>
        </div>
      </div>
    </div>
  );
}
export const Forbidden = () => (
  <ErrorPage
    code="403"
    title="Access denied"
    message="Your role does not include this screen. If you need access, ask your administrator to review your role."
  />
);
export const NotFound = () => (
  <ErrorPage
    code="404"
    title="Page not found"
    message="The page you are looking for does not exist or has been moved."
  />
);

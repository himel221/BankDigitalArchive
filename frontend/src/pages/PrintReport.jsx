import { useEffect } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { ErrorState, Loading } from '../components/ui';
import { fmtDateTime } from '../utils/format';
import { paramsToObject, useApi } from '../utils/useApi';
/** Printable list of a module (needs the module's Print right; the server records the print). */
export default function PrintReport() {
  const { module } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { config } = useAuth();
  const { data, error, loading, reload } = useApi(`/api/reports/${module}/print`, paramsToObject(params));
  useEffect(() => {
    if (!data) return;
    document.title = `${data.title} · ${config?.brandName ?? ''}`;
    const t = setTimeout(() => window.print(), 400);
    return () => clearTimeout(t);
  }, [data, config]);
  if (loading && !data) return <Loading label="Preparing the print view…" />;
  if (error || !data)
    return (
      <div className="print-page">
        <ErrorState error={error} onRetry={reload} />
      </div>
    );
  return (
    <div className="print-page">
      <div className="print-toolbar no-print">
        <button className="btn btn-secondary btn-sm" onClick={() => navigate(-1)}>
          <i className="fa-solid fa-arrow-left" /> Back
        </button>
        <button className="btn btn-primary btn-sm" onClick={() => window.print()}>
          <i className="fa-solid fa-print" /> Print
        </button>
      </div>
      <header className="print-head">
        <div>
          <div className="print-brand">
            <i className="fa-solid fa-building-columns" /> {config?.brandName}
          </div>
          <h1>{data.title}</h1>
          <div className="print-meta">
            {data.rows.length} of {data.total} row(s){data.truncated && ` (first ${data.limit})`} · printed{' '}
            {fmtDateTime(data.printedAt)} by {data.printedBy}
            {params.toString() && <> · filters: {params.toString().replace(/&/g, ', ')}</>}
          </div>
        </div>
        <div className="print-class">
          CONFIDENTIAL
          <br />
          <span>Internal use only</span>
        </div>
      </header>
      <table className="print-table">
        <thead>
          <tr>
            {data.columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => {
                // Folder report: show Department / Folder / Customer once per group instead of on every file row.
                const grouped = module === 'folder' && j < 3;
                const repeated = grouped && i > 0 && data.rows[i - 1].slice(0, j + 1).every((x, k) => x === r[k]);
                if (repeated) return <td key={j} />;
                const href = j === data.linkColumn ? data.links?.[i] : null;
                return (
                  <td key={j}>
                    {href && v ? (
                      <a href={href} target="_blank" rel="noreferrer">
                        {v}
                      </a>
                    ) : v === true ? (
                      'Yes'
                    ) : v === false ? (
                      'No'
                    ) : (
                      (v ?? '')
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <footer className="print-foot">{config?.orgName} · This printout is recorded in the activity log.</footer>
    </div>
  );
}

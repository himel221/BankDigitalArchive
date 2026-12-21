import { useState } from 'react';
import { Link } from 'react-router-dom';
import { errorMessage, get } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { formatSize } from '../utils/format';
import { useFeedback } from './Feedback';
import { usePreview } from './PreviewModal';
import { Empty, FileIcon } from './ui';
/** Department → Category → Folder → Documents drill-down. */
export function Explorer({ departments }) {
  const { can } = useAuth();
  const { toast } = useFeedback();
  const { openPreview } = usePreview();
  const [level, setLevel] = useState({ kind: 'root' });
  const [busy, setBusy] = useState(false);
  const openDept = async (dept) => {
    setBusy(true);
    try {
      const data = await get(`/api/documents/explorer/${dept.id}`);
      setLevel({ kind: 'department', dept, data });
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  const openFolder = async (folder) => {
    if (level.kind !== 'category') return;
    setBusy(true);
    try {
      const r = await get('/api/documents', {
        folder: folder.id,
        category: level.category.id ?? undefined,
        pageSize: 200,
      });
      const docs = level.category.id === null ? r.page.items.filter((d) => d.categoryId == null) : r.page.items;
      setLevel({ ...level, kind: 'folder', folder, docs });
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  const back = () => {
    if (level.kind === 'folder')
      setLevel({ kind: 'category', dept: level.dept, data: level.data, category: level.category });
    else if (level.kind === 'category') setLevel({ kind: 'department', dept: level.dept, data: level.data });
    else setLevel({ kind: 'root' });
  };
  const crumbs = [{ label: 'All departments', go: () => setLevel({ kind: 'root' }) }];
  if (level.kind !== 'root')
    crumbs.push({
      label: level.dept.name,
      go: () => setLevel({ kind: 'department', dept: level.dept, data: level.data }),
    });
  if (level.kind === 'category' || level.kind === 'folder')
    crumbs.push({
      label: level.category.name,
      go: () => setLevel({ kind: 'category', dept: level.dept, data: level.data, category: level.category }),
    });
  if (level.kind === 'folder') crumbs.push({ label: level.folder.name });
  let body;
  if (level.kind === 'root') {
    body =
      departments.length === 0 ? (
        <Empty icon="fa-solid fa-building" title="No departments in your scope">
          Ask an administrator to assign you to a department.
        </Empty>
      ) : (
        <div className="tile-grid">
          {departments.map((d) => (
            <button key={d.id} type="button" className="dept-tile" onClick={() => openDept(d)}>
              <span className="head">
                <span className="swatch" style={{ background: d.color || '#1a5c9e' }}>
                  <i className={`fa-solid ${d.icon || 'fa-building'}`} />
                </span>
                <span style={{ minWidth: 0 }}>
                  <span className="title d-block truncate">{d.name}</span>
                  <span className="sub d-block truncate">{[d.code, d.description].filter(Boolean).join(' · ')}</span>
                </span>
              </span>
              <span className="stats">
                <span>
                  <strong>{d.documents}</strong>Documents
                </span>
                <span>
                  <strong>{d.folders}</strong>Folders
                </span>
              </span>
              {d.categories && d.categories.length > 0 && (
                <span className="tags">
                  {d.categories.map((c) => (
                    <span key={c.name} className="badge">
                      {c.name} · {c.count}
                    </span>
                  ))}
                </span>
              )}
              <span className="foot">
                Explore <i className="fa-solid fa-arrow-right" />
              </span>
            </button>
          ))}
        </div>
      );
  } else if (level.kind === 'department') {
    body =
      level.data.categories.length === 0 ? (
        <Empty icon="fa-regular fa-file" title="No documents in this department yet">
          {can('ARC.DOCUMENTS.CREATE') && (
            <Link to="/upload" className="btn btn-primary btn-sm">
              <i className="fa-solid fa-cloud-arrow-up" /> Upload documents
            </Link>
          )}
        </Empty>
      ) : (
        <div className="item-grid">
          {level.data.categories.map((c) => (
            <button
              key={c.id ?? 'none'}
              type="button"
              className="item-tile"
              onClick={() => setLevel({ ...level, kind: 'category', category: c })}
            >
              <span className="cat-glyph">
                <i className="fa-solid fa-tag" />
              </span>
              <span className="info">
                <span className="t d-block">{c.name}</span>
                <span className="s d-block">
                  {c.count} document{c.count === 1 ? '' : 's'}
                </span>
              </span>
              <i className="fa-solid fa-chevron-right chev" />
            </button>
          ))}
        </div>
      );
  } else if (level.kind === 'category') {
    const folders = level.data.folders.filter((f) => f.categories.includes(level.category.id));
    body =
      folders.length === 0 ? (
        <Empty title="No folders hold documents of this category" />
      ) : (
        <div className="item-grid">
          {folders.map((f) => (
            <button key={f.id} type="button" className="item-tile" onClick={() => openFolder(f)}>
              <span className="folder-glyph">
                <i className="fa-solid fa-folder" />
              </span>
              <span className="info">
                <span className="t d-block">{f.name}</span>
                <span className="s d-block">
                  {f.count} document{f.count === 1 ? '' : 's'} in folder
                </span>
              </span>
              <i className="fa-solid fa-chevron-right chev" />
            </button>
          ))}
        </div>
      );
  } else {
    body =
      level.docs.length === 0 ? (
        <Empty title="No documents" />
      ) : (
        <div className="item-grid">
          {level.docs.map((d) => (
            <button key={d.id} type="button" className="item-tile" onClick={() => openPreview(d.id)}>
              <FileIcon type={d.fileType} />
              <span className="info">
                <span className="t d-block">{d.name}</span>
                <span className="s d-block">
                  {formatSize(d.sizeBytes)} · {d.uploadedBy ?? '—'}
                </span>
              </span>
              <i className="fa-regular fa-eye chev" />
            </button>
          ))}
        </div>
      );
  }
  return (
    <div className="card mb-6">
      <div className="card-header">
        <div>
          <div className="card-title">
            <i className="fa-solid fa-sitemap" /> Archive Explorer
          </div>
          <nav className="breadcrumb" style={{ margin: '6px 0 0' }} aria-label="Explorer location">
            {crumbs.map((c, i) => (
              <span key={i} className="flex items-center gap-2">
                {i > 0 && <i className="fa-solid fa-chevron-right sep" />}
                {c.go && i < crumbs.length - 1 ? (
                  <button onClick={c.go}>{c.label}</button>
                ) : (
                  <span className="current">{c.label}</span>
                )}
              </span>
            ))}
          </nav>
        </div>
        <div className="flex gap-2">
          {busy && <i className="fa-solid fa-circle-notch spin text-muted" />}
          {level.kind !== 'root' && (
            <button className="btn btn-secondary btn-sm" onClick={back}>
              <i className="fa-solid fa-arrow-left" /> Back
            </button>
          )}
          {level.kind === 'root' && can('MDM.DEPARTMENTS.CREATE') && (
            <Link to="/master-data/department" className="btn btn-ghost btn-sm">
              <i className="fa-solid fa-plus" /> Department
            </Link>
          )}
        </div>
      </div>
      <div className="card-body">{body}</div>
    </div>
  );
}

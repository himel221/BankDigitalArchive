import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { errorMessage, post, uploadWithProgress } from '../api/client';
import type { Lookups } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { useFeedback } from '../components/Feedback';
import { Empty, ErrorState, FileIcon, Loading, PageHeader, ScopeBanner } from '../components/ui';
import { formatSize } from '../utils/format';
import { useApi } from '../utils/useApi';

interface QueueItem {
  file: File;
  name: string;
  progress: number;
  state: 'waiting' | 'uploading' | 'ok' | 'fail';
  message?: string;
  documentId?: number;
}

const STEPS = ['Department', 'Folder', 'Category', 'Files'];

export default function Upload() {
  const { can } = useAuth();
  const { toast } = useFeedback();
  const { data: lk, error, loading, reload } = useApi<Lookups>('/api/documents/lookups');
  const [step, setStep] = useState(1);
  const [deptId, setDeptId] = useState<number | null>(null);
  const [folderId, setFolderId] = useState<number | null>(null);
  const [newFolder, setNewFolder] = useState('');
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [description, setDescription] = useState('');
  const [confidential, setConfidential] = useState(false);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  if (loading && !lk) return <Loading />;
  if (error || !lk) return <ErrorState error={error} onRetry={reload} />;

  const dept = lk.departments.find((d) => d.id === deptId);
  const folders = lk.folders.filter((f) => f.departmentId === deptId);
  const folder = folders.find((f) => f.id === folderId);
  const folderLabel = folder?.name ?? (newFolder.trim() ? `${newFolder.trim()} (new)` : '');
  const category = lk.categories.find((c) => c.id === categoryId);
  const maxBytes = lk.maxUploadMb * 1024 * 1024;

  const addFiles = (files: FileList | null) => {
    if (!files) return;
    const items: QueueItem[] = [];
    Array.from(files).forEach((f) => {
      const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
      if (!lk.allowedExtensions.includes(ext)) toast(`"${f.name}": .${ext} files are not permitted.`, 'warning');
      else if (f.size > maxBytes) toast(`"${f.name}" exceeds the ${lk.maxUploadMb} MB limit.`, 'warning');
      else items.push({ file: f, name: f.name, progress: 0, state: 'waiting' });
    });
    setQueue((q) => [...q, ...items]);
  };

  const canNext = step === 1 ? !!deptId : step === 2 ? !!folderId || !!newFolder.trim() : step === 3 ? !!categoryId : queue.length > 0;

  const start = async () => {
    setRunning(true);
    let currentFolderId = folderId;
    let folderName = folder?.name ?? newFolder.trim();
    let ok = 0;
    let failed = 0;
    for (let i = 0; i < queue.length; i++) {
      if (queue[i].state === 'ok') continue;
      const update = (patch: Partial<QueueItem>) => setQueue((q) => q.map((x, j) => (j === i ? { ...x, ...patch } : x)));
      update({ state: 'uploading', progress: 0, message: undefined });
      const form = new FormData();
      form.append('file', queue[i].file);
      form.append('departmentId', String(deptId));
      if (currentFolderId) form.append('folderId', String(currentFolderId));
      else form.append('folderName', folderName);
      form.append('categoryId', String(categoryId));
      form.append('name', queue[i].name.trim() || queue[i].file.name);
      if (description.trim()) form.append('description', description.trim());
      form.append('isConfidential', String(confidential));
      try {
        const r = await uploadWithProgress<{ documentId: number; folderId: number; folderName: string }>('/api/documents', form, (pct) => update({ progress: pct }));
        currentFolderId = r.folderId; // a new folder is created by the first file; the rest go into it
        folderName = r.folderName;
        update({ state: 'ok', progress: 100, documentId: r.documentId });
        ok++;
      } catch (e) {
        update({ state: 'fail', message: errorMessage(e) });
        failed++;
      }
    }
    if (ok) await post('/api/documents/upload-complete', { count: ok, failed, folder: folderName }).catch(() => undefined);
    setFolderId(currentFolderId);
    setNewFolder('');
    setRunning(false);
    setDone(true);
    toast(failed ? `${ok} uploaded, ${failed} failed.` : `${ok} document(s) uploaded to "${folderName}".`, failed ? 'warning' : 'success');
    reload();
  };

  const reset = () => {
    setQueue([]);
    setDescription('');
    setConfidential(false);
    setDone(false);
    setStep(4);
  };

  return (
    <>
      <PageHeader title="Upload documents" subtitle="Choose where the records belong, then add the files."
        crumbs={[{ label: 'Workspace' }, { label: 'Upload' }]} />
      <ScopeBanner notice={lk.scopeNotice} />
      {lk.makerChecker && (
        <div className="scope-banner"><i className="fa-solid fa-scale-balanced" /> Maker-checker is on: uploaded documents stay <strong>Pending</strong> until another authorised person approves them.</div>
      )}

      <div className="card">
        <div className="card-body">
          <div className="stepper">
            {STEPS.map((label, i) => (
              <div key={label} className={`st ${step === i + 1 ? 'active' : ''} ${step > i + 1 ? 'done' : ''}`}>
                <span className="num">{step > i + 1 ? <i className="fa-solid fa-check" /> : i + 1}</span>
                <span className="lbl">{label}</span>
              </div>
            ))}
          </div>

          {step > 1 && (
            <div className="summary-box">
              <div><div className="k">Department</div><div className="v">{dept?.name ?? '—'}</div></div>
              <div><div className="k">Folder</div><div className="v">{folderLabel || '—'}</div></div>
              <div><div className="k">Category</div><div className="v">{category?.name ?? '—'}</div></div>
            </div>
          )}

          {step === 1 && (
            lk.departments.length === 0 ? <Empty icon="fa-solid fa-building" title="No department in your scope">Ask an administrator to assign you to a department.</Empty> : (
              <div className="choice-grid">
                {lk.departments.map((d) => (
                  <button key={d.id} type="button" className={`choice ${deptId === d.id ? 'selected' : ''}`}
                    onClick={() => { setDeptId(d.id); setFolderId(null); setNewFolder(''); }}>
                    <span className="swatch" style={{ background: d.color }}><i className={`fa-solid ${d.icon}`} /></span>
                    <span><span className="t d-block">{d.name}</span><span className="s d-block">{d.documents} documents · {d.folders} folders</span></span>
                  </button>
                ))}
              </div>
            )
          )}

          {step === 2 && (
            <>
              {folders.length > 0 && (
                <div className="choice-grid mb-4">
                  {folders.map((f) => (
                    <button key={f.id} type="button" className={`choice ${folderId === f.id ? 'selected' : ''}`} onClick={() => { setFolderId(f.id); setNewFolder(''); }}>
                      <span className="folder-glyph"><i className="fa-solid fa-folder" /></span>
                      <span className="t">{f.name}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="form-group" style={{ maxWidth: 460 }}>
                <label className="form-label">{folders.length ? 'Or create a new folder' : 'Create the first folder of this department'}</label>
                <div className="input-icon">
                  <i className="fa-solid fa-folder-plus" />
                  <input className="form-control" value={newFolder} maxLength={200} placeholder="e.g. Loan files 2026"
                    onChange={(e) => { setNewFolder(e.target.value); setFolderId(null); }} />
                </div>
                <div className="form-hint">The folder is created together with the first uploaded file.</div>
              </div>
            </>
          )}

          {step === 3 && (
            <div className="choice-grid">
              {lk.categories.map((c) => (
                <button key={c.id} type="button" className={`choice ${categoryId === c.id ? 'selected' : ''}`} onClick={() => setCategoryId(c.id)}>
                  <span className="swatch" style={{ background: c.color }}><i className={`fa-solid ${c.icon}`} /></span>
                  <span className="t">{c.name}</span>
                </button>
              ))}
            </div>
          )}

          {step === 4 && (
            <>
              {!done && (
                <div className={`dropzone ${over ? 'over' : ''}`} onClick={() => input.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
                  onDrop={(e) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files); }}>
                  <div className="dz-icon"><i className="fa-solid fa-cloud-arrow-up" /></div>
                  <div className="dz-title">Drop files here or click to browse</div>
                  <div className="dz-sub">Up to {lk.maxUploadMb} MB each · {lk.allowedExtensions.map((e) => e.toUpperCase()).join(', ')}</div>
                  <input ref={input} type="file" multiple hidden accept={lk.allowedExtensions.map((e) => `.${e}`).join(',')}
                    onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
                </div>
              )}

              {queue.length > 0 && (
                <div className="file-queue">
                  <div className="q-head"><span>{queue.length} file{queue.length === 1 ? '' : 's'}</span><span>{formatSize(queue.reduce((s, q) => s + q.file.size, 0))}</span></div>
                  {queue.map((q, i) => (
                    <div key={i} className={`file-row ${q.state === 'ok' ? 'ok' : q.state === 'fail' ? 'fail' : ''}`}>
                      <FileIcon type={q.file.name} />
                      <div className="fr-main">
                        {q.state === 'waiting' && !running ? (
                          <input className="form-control form-control-sm" value={q.name} maxLength={255} aria-label="Document name"
                            onChange={(e) => setQueue((all) => all.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                        ) : <div className="fr-name">{q.name}</div>}
                        <div className="fr-sub">
                          {formatSize(q.file.size)}
                          {q.state === 'ok' && <> · <span className="text-success">Uploaded</span>{q.documentId && <> · <Link to={`/documents/${q.documentId}`}>Open</Link></>}</>}
                          {q.state === 'fail' && <> · <span className="text-danger">{q.message}</span></>}
                        </div>
                        {q.state !== 'waiting' && <div className="bar"><span style={{ width: `${q.progress}%` }} /></div>}
                      </div>
                      {!running && q.state !== 'ok' && (
                        <button className="btn btn-ghost btn-icon" title="Remove" onClick={() => setQueue((all) => all.filter((_, j) => j !== i))}>
                          <i className="fa-solid fa-xmark" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {!done && (
                <div className="form-grid mt-4">
                  <div className="form-group span-2"><label className="form-label">Description (applies to every file in this batch)</label>
                    <textarea className="form-control" value={description} maxLength={4000} onChange={(e) => setDescription(e.target.value)}
                      placeholder="Reference numbers, customer, period… (searchable)" /></div>
                  {can('ARC.DOCUMENTS.VIEW_CONFIDENTIAL') && (
                    <div className="form-group span-2">
                      <label className="check"><input type="checkbox" checked={confidential} onChange={(e) => setConfidential(e.target.checked)} /> Mark as confidential</label>
                      <div className="form-hint">Only users with the Confidential right (and you) will be able to see these documents.</div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        <div className="card-footer flex justify-between items-center">
          <button className="btn btn-secondary" disabled={step === 1 || running} onClick={() => setStep((s) => s - 1)}><i className="fa-solid fa-arrow-left" /> Back</button>
          {step < 4 && <button className="btn btn-primary" disabled={!canNext} onClick={() => setStep((s) => s + 1)}>Continue <i className="fa-solid fa-arrow-right" /></button>}
          {step === 4 && !done && (
            <button className="btn btn-primary" disabled={!canNext || running} onClick={start}>
              <i className={`fa-solid ${running ? 'fa-circle-notch spin' : 'fa-cloud-arrow-up'}`} /> {running ? 'Uploading…' : `Upload ${queue.length || ''} file${queue.length === 1 ? '' : 's'}`}
            </button>
          )}
          {step === 4 && done && (
            <div className="flex gap-2">
              <button className="btn btn-secondary" onClick={reset}><i className="fa-solid fa-plus" /> Upload more here</button>
              {folderId && <Link className="btn btn-primary" to={`/folders/${folderId}`}><i className="fa-solid fa-folder-open" /> Open folder</Link>}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

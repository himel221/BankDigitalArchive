import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { errorMessage, post, uploadWithProgress } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { useFeedback } from '../components/Feedback';
import { Empty, ErrorState, FileIcon, Loading, PageHeader, ScopeBanner } from '../components/ui';
import { formatSize } from '../utils/format';
import { useApi } from '../utils/useApi';
const STEPS = ['Department', 'Folder', 'Customer / A/C', 'Category', 'Files'];
const LAST = STEPS.length;
/** Large folder icon with the name underneath, like a file-explorer folder. */
function BigFolder({ name, selected, onClick }) {
  return (
    <button type="button" className={`big-folder ${selected ? 'selected' : ''}`} onClick={onClick} title={name}>
      <i className="fa-solid fa-folder" />
      <span className="bf-name">{name}</span>
    </button>
  );
}
export default function Upload() {
  const { can } = useAuth();
  const { toast } = useFeedback();
  const { data: lk, error, loading, reload } = useApi('/api/documents/lookups');
  const [step, setStep] = useState(1);
  const [deptId, setDeptId] = useState(null);
  const [parentId, setParentId] = useState(null); // step 2: the folder
  const [customerId, setCustomerId] = useState(null); // step 3: Customer Name / A/C Number folder inside it (optional)
  const [newFolder, setNewFolder] = useState('');
  const [newCustomer, setNewCustomer] = useState('');
  const [creating, setCreating] = useState(false);
  const [categoryId, setCategoryId] = useState(null);
  const [queue, setQueue] = useState([]);
  const [description, setDescription] = useState('');
  const [confidential, setConfidential] = useState(false);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef(null);
  if (loading && !lk) return <Loading />;
  if (error || !lk) return <ErrorState error={error} onRetry={reload} />;
  const dept = lk.departments.find((d) => d.id === deptId);
  const folders = lk.folders.filter((f) => f.departmentId === deptId);
  const topFolders = folders.filter((f) => f.parentFolderId == null);
  const parent = folders.find((f) => f.id === parentId);
  const customers = folders.filter((f) => f.parentFolderId === parentId);
  const customer = customers.find((f) => f.id === customerId);
  const targetId = customer?.id ?? parent?.id ?? null; // where the files go
  const category = lk.categories.find((c) => c.id === categoryId);
  const maxBytes = lk.maxUploadMb * 1024 * 1024;
  const canCreateFolder = can('ARC.FOLDERS.CREATE');

  /** Saves a folder in the database right away and returns its id. */
  const makeFolder = async (name, parentFolderId, afterSave) => {
    setCreating(true);
    try {
      const r = await post('/api/folders', { name, departmentId: deptId, parentFolderId });
      toast(r.message, 'success');
      await reload();
      afterSave(r.data.id);
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setCreating(false);
    }
  };
  const createFolder = () => {
    const name = newFolder.trim();
    if (name)
      makeFolder(name, null, (id) => {
        setParentId(id);
        setCustomerId(null);
        setNewFolder('');
      });
  };
  const createCustomer = () => {
    const name = newCustomer.trim();
    if (name && parent)
      makeFolder(name, parent.id, (id) => {
        setCustomerId(id);
        setNewCustomer('');
      });
  };

  const addFiles = (files) => {
    if (!files) return;
    const items = [];
    Array.from(files).forEach((f) => {
      const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
      if (!lk.allowedExtensions.includes(ext)) toast(`"${f.name}": .${ext} files are not permitted.`, 'warning');
      else if (f.size > maxBytes) toast(`"${f.name}" exceeds the ${lk.maxUploadMb} MB limit.`, 'warning');
      else items.push({ file: f, name: f.name, progress: 0, state: 'waiting' });
    });
    setQueue((q) => [...q, ...items]);
  };
  const canNext =
    step === 1 ? !!deptId : step === 2 ? !!parentId : step === 3 ? true : step === 4 ? !!categoryId : queue.length > 0;
  const folderLabel = customer ? `${parent.name} / ${customer.name}` : (parent?.name ?? '');
  const start = async () => {
    setRunning(true);
    let ok = 0;
    let failed = 0;
    for (let i = 0; i < queue.length; i++) {
      if (queue[i].state === 'ok') continue;
      const update = (patch) => setQueue((q) => q.map((x, j) => (j === i ? { ...x, ...patch } : x)));
      update({ state: 'uploading', progress: 0, message: undefined });
      const form = new FormData();
      form.append('file', queue[i].file);
      form.append('departmentId', String(deptId));
      form.append('folderId', String(targetId));
      form.append('categoryId', String(categoryId));
      form.append('name', queue[i].name.trim() || queue[i].file.name);
      if (description.trim()) form.append('description', description.trim());
      form.append('isConfidential', String(confidential));
      try {
        const r = await uploadWithProgress('/api/documents', form, (pct) => update({ progress: pct }));
        update({ state: 'ok', progress: 100, documentId: r.documentId });
        ok++;
      } catch (e) {
        update({ state: 'fail', message: errorMessage(e) });
        failed++;
      }
    }
    if (ok)
      await post('/api/documents/upload-complete', { count: ok, failed, folder: folderLabel }).catch(() => undefined);
    setRunning(false);
    setDone(true);
    toast(
      failed ? `${ok} uploaded, ${failed} failed.` : `${ok} document(s) uploaded to "${folderLabel}".`,
      failed ? 'warning' : 'success',
    );
    reload();
  };
  const reset = () => {
    setQueue([]);
    setDescription('');
    setConfidential(false);
    setDone(false);
    setStep(LAST);
  };
  return (
    <>
      <PageHeader
        title="Upload documents"
        subtitle="Choose where the records belong, then add the files."
        crumbs={[{ label: 'Workspace' }, { label: 'Upload' }]}
      />
      <ScopeBanner notice={lk.scopeNotice} />
      {lk.makerChecker && (
        <div className="scope-banner">
          <i className="fa-solid fa-scale-balanced" /> Maker-checker is on: uploaded documents stay{' '}
          <strong>Pending</strong> until another authorised person approves them.
        </div>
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
              <div>
                <div className="k">Department</div>
                <div className="v">{dept?.name ?? '—'}</div>
              </div>
              <div>
                <div className="k">Folder</div>
                <div className="v">{parent?.name ?? '—'}</div>
              </div>
              {step > 3 && (
                <div>
                  <div className="k">Customer / A/C</div>
                  <div className="v">{customer?.name ?? '—'}</div>
                </div>
              )}
              <div>
                <div className="k">Category</div>
                <div className="v">{category?.name ?? '—'}</div>
              </div>
            </div>
          )}

          {step === 1 &&
            (lk.departments.length === 0 ? (
              <Empty icon="fa-solid fa-building" title="No department in your scope">
                Ask an administrator to assign you to a department.
              </Empty>
            ) : (
              <div className="choice-grid">
                {lk.departments.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    className={`choice ${deptId === d.id ? 'selected' : ''}`}
                    onClick={() => {
                      setDeptId(d.id);
                      setParentId(null);
                      setCustomerId(null);
                      setNewFolder('');
                      setNewCustomer('');
                    }}
                  >
                    <span className="swatch" style={{ background: d.color }}>
                      <i className={`fa-solid ${d.icon}`} />
                    </span>
                    <span>
                      <span className="t d-block">{d.name}</span>
                      <span className="s d-block">
                        {d.documents} documents · {d.folders} folders
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            ))}

          {step === 2 && (
            <>
              {topFolders.length > 0 ? (
                <div className="big-folder-grid mb-4">
                  {topFolders.map((f) => (
                    <BigFolder
                      key={f.id}
                      name={f.name}
                      selected={parentId === f.id}
                      onClick={() => {
                        setParentId(f.id);
                        setCustomerId(null);
                      }}
                    />
                  ))}
                </div>
              ) : (
                !canCreateFolder && (
                  <Empty icon="fa-regular fa-folder-open" title="No folder in this department">
                    Ask an administrator to create a folder.
                  </Empty>
                )
              )}
              {canCreateFolder && (
                <div className="form-group" style={{ maxWidth: 520 }}>
                  <label className="form-label">
                    {topFolders.length ? 'Or create a new folder' : 'Create the first folder of this department'}
                  </label>
                  <div className="flex gap-2">
                    <div className="input-icon" style={{ flex: 1 }}>
                      <i className="fa-solid fa-folder-plus" />
                      <input
                        className="form-control"
                        value={newFolder}
                        maxLength={200}
                        placeholder="e.g. Loan files 2026"
                        onChange={(e) => setNewFolder(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && createFolder()}
                      />
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={!newFolder.trim() || creating}
                      onClick={createFolder}
                    >
                      <i className={`fa-solid ${creating ? 'fa-circle-notch spin' : 'fa-plus'}`} /> Create folder
                    </button>
                  </div>
                  <div className="form-hint">The folder is saved right away.</div>
                </div>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <div className="form-hint mb-3">
                Inside <strong>{parent?.name}</strong>: pick a Customer Name or A/C Number folder, or create one. Leave
                it unselected to upload directly into “{parent?.name}”.
              </div>
              {customers.length > 0 && (
                <div className="big-folder-grid mb-4">
                  {customers.map((f) => (
                    <BigFolder
                      key={f.id}
                      name={f.name}
                      selected={customerId === f.id}
                      onClick={() => setCustomerId(customerId === f.id ? null : f.id)}
                    />
                  ))}
                </div>
              )}
              {canCreateFolder ? (
                <div className="form-group" style={{ maxWidth: 520 }}>
                  <label className="form-label">Create Customer Name or A/C Number folder</label>
                  <div className="flex gap-2">
                    <div className="input-icon" style={{ flex: 1 }}>
                      <i className="fa-solid fa-folder-plus" />
                      <input
                        className="form-control"
                        value={newCustomer}
                        maxLength={200}
                        placeholder="Customer name or A/C number"
                        onChange={(e) => setNewCustomer(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && createCustomer()}
                      />
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={!newCustomer.trim() || creating}
                      onClick={createCustomer}
                    >
                      <i className={`fa-solid ${creating ? 'fa-circle-notch spin' : 'fa-plus'}`} /> Create folder
                    </button>
                  </div>
                  <div className="form-hint">The folder is saved right away and selected for this upload.</div>
                </div>
              ) : (
                customers.length === 0 && (
                  <div className="text-muted text-sm">No Customer / A/C folders yet. Files go into “{parent?.name}”.</div>
                )
              )}
            </>
          )}

          {step === 4 && (
            <div className="choice-grid">
              {lk.categories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`choice ${categoryId === c.id ? 'selected' : ''}`}
                  onClick={() => setCategoryId(c.id)}
                >
                  <span className="swatch" style={{ background: c.color }}>
                    <i className={`fa-solid ${c.icon}`} />
                  </span>
                  <span className="t">{c.name}</span>
                </button>
              ))}
            </div>
          )}

          {step === 5 && (
            <>
              {!done && (
                <div
                  className={`dropzone ${over ? 'over' : ''}`}
                  onClick={() => input.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setOver(true);
                  }}
                  onDragLeave={() => setOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setOver(false);
                    addFiles(e.dataTransfer.files);
                  }}
                >
                  <div className="dz-icon">
                    <i className="fa-solid fa-cloud-arrow-up" />
                  </div>
                  <div className="dz-title">Drop files here or click to browse</div>
                  <div className="dz-sub">
                    Up to {lk.maxUploadMb} MB each · {lk.allowedExtensions.map((e) => e.toUpperCase()).join(', ')}
                  </div>
                  <input
                    ref={input}
                    type="file"
                    multiple
                    hidden
                    accept={lk.allowedExtensions.map((e) => `.${e}`).join(',')}
                    onChange={(e) => {
                      addFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </div>
              )}

              {queue.length > 0 && (
                <div className="file-queue">
                  <div className="q-head">
                    <span>
                      {queue.length} file{queue.length === 1 ? '' : 's'} → {folderLabel}
                    </span>
                    <span>{formatSize(queue.reduce((s, q) => s + q.file.size, 0))}</span>
                  </div>
                  {queue.map((q, i) => (
                    <div key={i} className={`file-row ${q.state === 'ok' ? 'ok' : q.state === 'fail' ? 'fail' : ''}`}>
                      <FileIcon type={q.file.name} />
                      <div className="fr-main">
                        {q.state === 'waiting' && !running ? (
                          <input
                            className="form-control form-control-sm"
                            value={q.name}
                            maxLength={255}
                            aria-label="Document name"
                            onChange={(e) =>
                              setQueue((all) => all.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))
                            }
                          />
                        ) : (
                          <div className="fr-name">{q.name}</div>
                        )}
                        <div className="fr-sub">
                          {formatSize(q.file.size)}
                          {q.state === 'ok' && (
                            <>
                              {' '}
                              · <span className="text-success">Uploaded</span>
                              {q.documentId && (
                                <>
                                  {' '}
                                  · <Link to={`/documents/${q.documentId}`}>Open</Link>
                                </>
                              )}
                            </>
                          )}
                          {q.state === 'fail' && (
                            <>
                              {' '}
                              · <span className="text-danger">{q.message}</span>
                            </>
                          )}
                        </div>
                        {q.state !== 'waiting' && (
                          <div className="bar">
                            <span style={{ width: `${q.progress}%` }} />
                          </div>
                        )}
                      </div>
                      {!running && q.state !== 'ok' && (
                        <button
                          className="btn btn-ghost btn-icon"
                          title="Remove"
                          onClick={() => setQueue((all) => all.filter((_, j) => j !== i))}
                        >
                          <i className="fa-solid fa-xmark" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {!done && (
                <div className="form-grid mt-4">
                  <div className="form-group span-2">
                    <label className="form-label">Description (applies to every file in this batch)</label>
                    <textarea
                      className="form-control"
                      value={description}
                      maxLength={4000}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Reference numbers, customer, period… (searchable)"
                    />
                  </div>
                  {can('ARC.DOCUMENTS.VIEW_CONFIDENTIAL') && (
                    <div className="form-group span-2">
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={confidential}
                          onChange={(e) => setConfidential(e.target.checked)}
                        />{' '}
                        Mark as confidential
                      </label>
                      <div className="form-hint">
                        Only users with the Confidential right (and you) will be able to see these documents.
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        <div className="card-footer flex justify-between items-center">
          <button className="btn btn-secondary" disabled={step === 1 || running} onClick={() => setStep((s) => s - 1)}>
            <i className="fa-solid fa-arrow-left" /> Back
          </button>
          {step < LAST && (
            <button className="btn btn-primary" disabled={!canNext} onClick={() => setStep((s) => s + 1)}>
              Continue <i className="fa-solid fa-arrow-right" />
            </button>
          )}
          {step === LAST && !done && (
            <button className="btn btn-primary" disabled={!canNext || running} onClick={start}>
              <i className={`fa-solid ${running ? 'fa-circle-notch spin' : 'fa-cloud-arrow-up'}`} />{' '}
              {running ? 'Uploading…' : `Upload ${queue.length || ''} file${queue.length === 1 ? '' : 's'}`}
            </button>
          )}
          {step === LAST && done && (
            <div className="flex gap-2">
              <button className="btn btn-secondary" onClick={reset}>
                <i className="fa-solid fa-plus" /> Upload more here
              </button>
              {targetId && (
                <Link className="btn btn-primary" to={`/folders/${targetId}`}>
                  <i className="fa-solid fa-folder-open" /> Open folder
                </Link>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

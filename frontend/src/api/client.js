/* Thin fetch wrapper around the .NET API: bearer token, JSON, error normalisation and file downloads. */
const TOKEN_KEY = 'archive-token';
const API_BASE = import.meta.env.VITE_API_BASE ?? '';
export class ApiError extends Error {
  status;
  code;
  errors;
  requiredPermission;
  constructor(status, message, body) {
    super(message);
    this.status = status;
    this.code = body?.code;
    this.errors = body?.errors;
    this.requiredPermission = body?.requiredPermission;
  }
}
let authListener = null;
/** Called by AuthProvider: session ended / password change required. */
export function onAuthProblem(listener) {
  authListener = listener;
}
export const tokenStore = {
  get() {
    try {
      return sessionStorage.getItem(TOKEN_KEY) ?? localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set(token, persistent) {
    try {
      this.clear();
      (persistent ? localStorage : sessionStorage).setItem(TOKEN_KEY, token);
    } catch {
      /* storage unavailable: the session lasts until the tab is closed */
      memoryToken = token;
    }
  },
  clear() {
    memoryToken = null;
    try {
      sessionStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  },
};
let memoryToken = null;
function authHeader() {
  const token = tokenStore.get() ?? memoryToken;
  return token ? { Authorization: `Bearer ${token}` } : {};
}
export function qs(params) {
  if (!params) return '';
  const p = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  });
  const s = p.toString();
  return s ? `?${s}` : '';
}
async function handleError(res) {
  let body;
  try {
    body = await res.json();
  } catch {
    body = undefined;
  }
  const message =
    body?.message ||
    (res.status === 413
      ? 'The file is too large.'
      : res.status === 429
        ? 'Too many attempts. Please wait a minute.'
        : `Request failed (${res.status}).`);
  const err = new ApiError(res.status, message, body);
  if (res.status === 401 && err.code && err.code !== 'AUTH_REQUIRED' && authListener) authListener(err.code, message);
  if (res.status === 401 && err.code === 'AUTH_REQUIRED' && tokenStore.get() && authListener)
    authListener('SESSION_ENDED', message);
  if (res.status === 403 && err.code === 'PASSWORD_CHANGE_REQUIRED' && authListener) authListener(err.code, message);
  throw err;
}
export async function api(path, options = {}) {
  const headers = { Accept: 'application/json', ...authHeader() };
  let body;
  if (options.body instanceof FormData) body = options.body;
  else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  if (options.background) headers['X-Background-Request'] = '1';
  const res = await fetch(API_BASE + path + qs(options.query), {
    method: options.method ?? (body ? 'POST' : 'GET'),
    headers,
    body,
    signal: options.signal,
  });
  if (!res.ok) return handleError(res);
  if (res.status === 204) return undefined;
  const type = res.headers.get('content-type') ?? '';
  return type.includes('json') ? res.json() : res.text();
}
export const get = (path, query, background = false) => api(path, { query, background });
export const post = (path, body) => api(path, { method: 'POST', body: body ?? {} });
export const put = (path, body) => api(path, { method: 'PUT', body: body ?? {} });
export const del = (path) => api(path, { method: 'DELETE' });
/** Fetches a protected file as a Blob (the token cannot ride on <img src> or <a href>). */
export async function fetchBlob(path, query) {
  const res = await fetch(API_BASE + path + qs(query), { headers: authHeader() });
  if (!res.ok) return handleError(res);
  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') ?? '';
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd);
  const plain = /filename="?([^";]+)"?/i.exec(cd);
  const filename = star ? decodeURIComponent(star[1]) : plain ? plain[1] : undefined;
  return { blob, filename };
}
export async function downloadFile(path, query, fallbackName = 'download') {
  const { blob, filename } = await fetchBlob(path, query);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename ?? fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
/** Upload with progress (fetch has no upload progress). */
export function uploadWithProgress(path, form, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', API_BASE + path);
    const auth = authHeader();
    if (auth.Authorization) xhr.setRequestHeader('Authorization', auth.Authorization);
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      let body;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = undefined;
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body);
      else
        reject(
          new ApiError(
            xhr.status,
            body?.message || (xhr.status === 413 ? 'The file is too large.' : `Upload failed (${xhr.status}).`),
            body,
          ),
        );
    };
    xhr.onerror = () => reject(new ApiError(0, 'Network error during upload.'));
    xhr.send(form);
  });
}
export function errorMessage(e) {
  if (e instanceof ApiError) return e.errors && e.errors.length > 1 ? e.errors.join(' ') : e.message;
  if (e instanceof Error) return e.message;
  return 'Something went wrong.';
}

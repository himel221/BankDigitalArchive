/* Thin fetch wrapper around the .NET API: bearer token, JSON, error normalisation and file downloads. */

const TOKEN_KEY = 'archive-token';
const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '';

export class ApiError extends Error {
  status: number;
  code?: string;
  errors?: string[];
  requiredPermission?: string;

  constructor(status: number, message: string, body?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = body?.code as string | undefined;
    this.errors = body?.errors as string[] | undefined;
    this.requiredPermission = body?.requiredPermission as string | undefined;
  }
}

type AuthListener = (code: string, message: string) => void;
let authListener: AuthListener | null = null;

/** Called by AuthProvider: session ended / password change required. */
export function onAuthProblem(listener: AuthListener) {
  authListener = listener;
}

export const tokenStore = {
  get(): string | null {
    try {
      return sessionStorage.getItem(TOKEN_KEY) ?? localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set(token: string, persistent: boolean) {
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
let memoryToken: string | null = null;

function authHeader(): Record<string, string> {
  const token = tokenStore.get() ?? memoryToken;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export type Query = Record<string, string | number | boolean | null | undefined>;

export function qs(params?: Query): string {
  if (!params) return '';
  const p = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  });
  const s = p.toString();
  return s ? `?${s}` : '';
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  query?: Query;
  background?: boolean;
  signal?: AbortSignal;
}

async function handleError(res: Response): Promise<never> {
  let body: Record<string, unknown> | undefined;
  try {
    body = await res.json();
  } catch {
    body = undefined;
  }
  const message =
    (body?.message as string) ||
    (res.status === 413 ? 'The file is too large.' : res.status === 429 ? 'Too many attempts. Please wait a minute.' : `Request failed (${res.status}).`);
  const err = new ApiError(res.status, message, body);
  if (res.status === 401 && err.code && err.code !== 'AUTH_REQUIRED' && authListener) authListener(err.code, message);
  if (res.status === 401 && err.code === 'AUTH_REQUIRED' && tokenStore.get() && authListener) authListener('SESSION_ENDED', message);
  if (res.status === 403 && err.code === 'PASSWORD_CHANGE_REQUIRED' && authListener) authListener(err.code, message);
  throw err;
}

export async function api<T = unknown>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', ...authHeader() };
  let body: BodyInit | undefined;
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
  if (res.status === 204) return undefined as T;
  const type = res.headers.get('content-type') ?? '';
  return (type.includes('json') ? res.json() : res.text()) as Promise<T>;
}

export const get = <T = unknown>(path: string, query?: Query, background = false) => api<T>(path, { query, background });
export const post = <T = unknown>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body: body ?? {} });
export const put = <T = unknown>(path: string, body?: unknown) => api<T>(path, { method: 'PUT', body: body ?? {} });
export const del = <T = unknown>(path: string) => api<T>(path, { method: 'DELETE' });

/** Fetches a protected file as a Blob (the token cannot ride on <img src> or <a href>). */
export async function fetchBlob(path: string, query?: Query): Promise<{ blob: Blob; filename?: string }> {
  const res = await fetch(API_BASE + path + qs(query), { headers: authHeader() });
  if (!res.ok) return handleError(res);
  const blob = await res.blob();
  const cd = res.headers.get('content-disposition') ?? '';
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd);
  const plain = /filename="?([^";]+)"?/i.exec(cd);
  const filename = star ? decodeURIComponent(star[1]) : plain ? plain[1] : undefined;
  return { blob, filename };
}

export async function downloadFile(path: string, query?: Query, fallbackName = 'download') {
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
export function uploadWithProgress<T>(path: string, form: FormData, onProgress: (pct: number) => void): Promise<T> {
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
      let body: Record<string, unknown> | undefined;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = undefined;
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body as T);
      else reject(new ApiError(xhr.status, (body?.message as string) || (xhr.status === 413 ? 'The file is too large.' : `Upload failed (${xhr.status}).`), body));
    };
    xhr.onerror = () => reject(new ApiError(0, 'Network error during upload.'));
    xhr.send(form);
  });
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.errors && e.errors.length > 1 ? e.errors.join(' ') : e.message;
  if (e instanceof Error) return e.message;
  return 'Something went wrong.';
}

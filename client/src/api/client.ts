export interface ApiErrorShape {
  code: string;
  message: string;
  field?: string;
}

export class RequestError extends Error {
  status: number;
  code: string;
  field?: string;
  constructor(status: number, err: ApiErrorShape) {
    super(err.message);
    this.status = status;
    this.code = err.code;
    this.field = err.field;
  }
}

const TOKEN_KEY = 'maint_token';

export function getAuthToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAuthToken(token: string | null) {
  // Clear cached GET answers whenever the logged-in user changes (login/logout)
  getCache.clear();
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const token = getAuthToken();
  const headers: Record<string, string> = {};
  if (!(options?.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, {
    ...options,
    headers: { ...headers, ...(options?.headers as Record<string, string> | undefined) },
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    if (res.status === 401 && !url.includes('/auth/login')) {
      setAuthToken(null);
      window.dispatchEvent(new Event('auth:expired'));
    }
    throw new RequestError(res.status, data.error || { code: 'HTTP_ERROR', message: res.statusText });
  }
  return data as T;
}

// ---------------------------------------------------------------------------
// PERFORMANCE: tiny in-memory GET cache.
// - Identical GET requests made at the same time share ONE network call.
// - A GET answer is reused for CACHE_TTL_MS (so moving between pages is instant).
// - ANY write (POST/PUT/PATCH) clears the whole cache, so you never see stale
//   data after you change something yourself.
// ---------------------------------------------------------------------------
const CACHE_TTL_MS = 30_000;
const getCache = new Map<string, { at: number; promise: Promise<unknown> }>();

export function clearApiCache() {
  getCache.clear();
}

function cachedGet<T>(url: string): Promise<T> {
  const hit = getCache.get(url);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.promise as Promise<T>;
  const promise = request<T>(url).catch((err) => {
    getCache.delete(url); // never cache failures
    throw err;
  });
  getCache.set(url, { at: Date.now(), promise });
  return promise;
}

function mutate<T>(url: string, options: RequestInit): Promise<T> {
  clearApiCache();
  return request<T>(url, options).finally(clearApiCache);
}

export const api = {
  get: <T>(path: string) => cachedGet<T>(`/api${path}`),
  post: <T>(path: string, body?: unknown) =>
    mutate<T>(`/api${path}`, {
      method: 'POST',
      body: body instanceof FormData ? body : JSON.stringify(body ?? {}),
    }),
  patch: <T>(path: string, body?: unknown) =>
    mutate<T>(`/api${path}`, { method: 'PATCH', body: JSON.stringify(body ?? {}) }),
  put: <T>(path: string, body?: unknown) =>
    mutate<T>(`/api${path}`, { method: 'PUT', body: JSON.stringify(body ?? {}) }),
};

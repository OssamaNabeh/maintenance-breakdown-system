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

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: options?.body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
    ...options,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new RequestError(res.status, data.error || { code: 'HTTP_ERROR', message: res.statusText });
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>(`/api${path}`),
  post: <T>(path: string, body?: unknown) =>
    request<T>(`/api${path}`, {
      method: 'POST',
      body: body instanceof FormData ? body : JSON.stringify(body ?? {}),
    }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(`/api${path}`, { method: 'PATCH', body: JSON.stringify(body ?? {}) }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(`/api${path}`, { method: 'PUT', body: JSON.stringify(body ?? {}) }),
};

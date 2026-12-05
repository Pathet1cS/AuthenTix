// Thin fetch wrapper for the Express API. Every response is
// `{ success: true, data }` or `{ success: false, error }`, where `error` is a
// string for app errors and `{ message }` for the rate limiter.

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export type ApiRequestOptions = {
  method?: 'GET' | 'POST' | 'DELETE';
  /** Backend JWT; sent as a Bearer token when present. */
  token?: string | null;
  /** JSON body, or FormData for multipart uploads. */
  body?: unknown;
  query?: Record<string, string | number | undefined | null>;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
  baseUrl?: string;
};

export function apiBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001').replace(/\/+$/, '');
}

export function buildUrl(
  baseUrl: string,
  path: string,
  query?: ApiRequestOptions['query'],
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const qs = params.toString();
  return `${baseUrl}${path}${qs ? `?${qs}` : ''}`;
}

export async function apiRequest<T>(path: string, opts: ApiRequestOptions = {}): Promise<T> {
  const { method = 'GET', token, body, query, signal, fetchFn = fetch } = opts;
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  let payload: BodyInit | undefined;
  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    payload = body; // the browser sets the multipart boundary
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let res: Response;
  try {
    res = await fetchFn(buildUrl(opts.baseUrl ?? apiBaseUrl(), path, query), {
      method,
      headers,
      body: payload,
      signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err;
    throw new ApiError('Cannot reach the AuthenTix server', 0);
  }

  const json = await res.json().catch(() => null);
  if (!res.ok || json?.success !== true) {
    const message = typeof json?.error === 'string' ? json.error : json?.error?.message;
    throw new ApiError(
      typeof message === 'string' ? message : `Request failed (HTTP ${res.status})`,
      res.status,
    );
  }
  return json.data as T;
}

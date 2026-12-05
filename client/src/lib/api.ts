import { ApiErrorPayload, ApiSuccess, PaginationMeta } from '../types/auth';

const API_BASE = import.meta.env.VITE_API_URL || '/api/v1';

let memoryAccessToken: string | null = null;
let memoryCsrfToken: string | null = null;
let refreshInFlight: Promise<string | null> | null = null;

export function setAuthTokens(accessToken: string | null, csrfToken?: string | null) {
  memoryAccessToken = accessToken;
  if (csrfToken !== undefined) {
    memoryCsrfToken = csrfToken;
  }
}

export function getAccessToken(): string | null {
  return memoryAccessToken;
}

function readCookie(name: string): string | null {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export async function ensureCsrfToken(): Promise<string> {
  const existing = memoryCsrfToken || readCookie('hims_csrf');
  if (existing) {
    memoryCsrfToken = existing;
    return existing;
  }
  const res = await fetch(`${API_BASE}/auth/csrf`, { credentials: 'include' });
  const json = await res.json();
  const token = json?.data?.csrfToken || readCookie('hims_csrf') || '';
  memoryCsrfToken = token;
  return token;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshInFlight) {
    return refreshInFlight;
  }

  refreshInFlight = (async () => {
    try {
      const csrf = await ensureCsrfToken();
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrf
        }
      });
      if (!res.ok) {
        setAuthTokens(null);
        return null;
      }
      const json = await res.json();
      const nextToken = json?.data?.accessToken || null;
      const nextCsrf = json?.data?.csrfToken || csrf;
      setAuthTokens(nextToken, nextCsrf);
      return nextToken;
    } catch {
      setAuthTokens(null);
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  skipAuthRefresh?: boolean;
}

export async function apiRequestWithMeta<T>(
  path: string,
  options: RequestOptions = {}
): Promise<{ data: T; meta?: PaginationMeta }> {
  const { body, skipAuthRefresh, headers: customHeaders, ...rest } = options;

  const headers = new Headers(customHeaders);
  if (body !== undefined && !(body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryAccessToken) {
    headers.set('Authorization', `Bearer ${memoryAccessToken}`);
  }
  const csrf = memoryCsrfToken || readCookie('hims_csrf');
  if (csrf) {
    headers.set('X-CSRF-Token', csrf);
  }

  const doFetch = async () =>
    fetch(`${API_BASE}${path}`, {
      ...rest,
      credentials: 'include',
      headers,
      body: body !== undefined ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined
    });

  let response = await doFetch();

  if (response.status === 401 && !skipAuthRefresh && !path.startsWith('/auth/login')) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      headers.set('Authorization', `Bearer ${refreshed}`);
      const nextCsrf = memoryCsrfToken || readCookie('hims_csrf');
      if (nextCsrf) {
        headers.set('X-CSRF-Token', nextCsrf);
      }
      response = await doFetch();
    }
  }

  const text = await response.text();
  const payload = text ? (JSON.parse(text) as ApiSuccess<T> | ApiErrorPayload) : null;

  if (!response.ok || !payload || !payload.success) {
    const errPayload = payload as ApiErrorPayload | null;
    throw new ApiClientError(
      response.status,
      errPayload?.error?.code || 'REQUEST_FAILED',
      errPayload?.error?.message || `Request failed with status ${response.status}`,
      errPayload?.error?.details
    );
  }

  return { data: payload.data, meta: payload.meta };
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const result = await apiRequestWithMeta<T>(path, options);
  return result.data;
}

export async function downloadAuthorizedFile(path: string, fallbackFilename: string): Promise<void> {
  const headers = new Headers();
  if (memoryAccessToken) {
    headers.set('Authorization', `Bearer ${memoryAccessToken}`);
  }
  let response = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    headers
  });

  if (response.status === 401) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      headers.set('Authorization', `Bearer ${refreshed}`);
      response = await fetch(`${API_BASE}${path}`, { credentials: 'include', headers });
    }
  }

  if (!response.ok) {
    throw new ApiClientError(response.status, 'DOWNLOAD_FAILED', 'Failed to download file');
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fallbackFilename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

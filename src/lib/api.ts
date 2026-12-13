import {
  buildLocalCollectionCsv,
  handleLocalGuestRequest,
  isLocalGuestSessionActive,
  LocalGuestError,
} from './localGuestStore';

export class ApiError extends Error {
  status: number;
  code?: string;
  fieldErrors?: Record<string, string>;

  constructor(
    status: number,
    message: string,
    fieldErrors?: Record<string, string>,
    code?: string
  ) {
    super(message);
    this.status = status;
    this.fieldErrors = fieldErrors;
    this.code = code;
  }
}

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

const TOKEN_STORAGE_KEY = 'hc_auth_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY) || sessionStorage.getItem(TOKEN_STORAGE_KEY);
}

export function storeToken(token: string, rememberMe: boolean): void {
  if (rememberMe) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } else {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

export function clearStoredToken(): void {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  sessionStorage.removeItem(TOKEN_STORAGE_KEY);
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    token?: string | null;
    skipAuthRedirect?: boolean;
    bypassLocalGuest?: boolean;
  } = {}
): Promise<T> {
  const {
    method = 'GET',
    body,
    token,
    skipAuthRedirect = false,
    bypassLocalGuest = false,
  } = options;

  if (!bypassLocalGuest && !path.startsWith('/api/auth/') && isLocalGuestSessionActive()) {
    try {
      return await handleLocalGuestRequest<T>(path, { method, body });
    } catch (err) {
      if (err instanceof LocalGuestError) {
        throw new ApiError(err.status, err.message, err.fieldErrors);
      }
      throw new ApiError(500, err instanceof Error ? err.message : 'Local storage request failed.');
    }
  }

  const authToken = token !== undefined ? token : getStoredToken();

  const headers: Record<string, string> = {};
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 401 && !skipAuthRedirect && unauthorizedHandler) {
    unauthorizedHandler();
  }

  const contentType = res.headers.get('content-type') || '';
  const payload = contentType.includes('application/json') ? await res.json().catch(() => null) : null;

  if (!res.ok) {
    const message =
      (payload && typeof payload.error === 'string' && payload.error) ||
      `Request failed (${res.status})`;
    const code = payload && typeof payload.code === 'string' ? payload.code : undefined;
    throw new ApiError(res.status, message, payload?.fieldErrors, code);
  }

  return payload as T;
}

export async function downloadAuthenticatedFile(path: string, fallbackFilename: string): Promise<void> {
  if (isLocalGuestSessionActive()) {
    const match = path.match(/^\/api\/collections\/([^/]+)\/export-csv/);
    if (!match) {
      throw new ApiError(400, 'Export is not available for this resource in Local Guest Mode.');
    }
    try {
      const { filename, csv } = buildLocalCollectionCsv(decodeURIComponent(match[1]));
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename || fallbackFilename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      return;
    } catch (err) {
      if (err instanceof LocalGuestError) {
        throw new ApiError(err.status, err.message);
      }
      throw new ApiError(500, 'Failed to export local CSV.');
    }
  }

  const token = getStoredToken();
  const res = await fetch(path, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    const errPayload = await res.json().catch(() => null);
    throw new ApiError(res.status, errPayload?.error || 'Export failed.');
  }

  const blob = await res.blob();
  const disposition = res.headers.get('content-disposition') || '';
  const filenameMatch = disposition.match(/filename="?([^"]+)"?/i);
  const filename = filenameMatch ? filenameMatch[1] : fallbackFilename;

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

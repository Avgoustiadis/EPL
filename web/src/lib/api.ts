import type { PublicUser, SyncRequest, SyncResponse } from '@qat/shared';

export const API_URL = ((import.meta.env.VITE_API_URL as string | undefined) ?? '').replace(/\/$/, '');
export const accountsEnabled = API_URL.length > 0;

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method,
      credentials: 'include',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'You appear to be offline.');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

export const api = {
  me: () => call<PublicUser>('GET', '/v1/auth/me'),
  register: (email: string, password: string) => call<PublicUser>('POST', '/v1/auth/register', { email, password }),
  login: (email: string, password: string) => call<PublicUser>('POST', '/v1/auth/login', { email, password }),
  logout: () => call<{ ok: true }>('POST', '/v1/auth/logout', {}),
  deleteAccount: (password: string) => call<{ ok: true }>('DELETE', '/v1/account', { password }),
  sync: (req: SyncRequest) => call<SyncResponse>('POST', '/v1/sync', req),
  /**
   * Fire-and-forget upload that survives the page closing. Sent as text/plain so it needs no CORS
   * preflight; the cookie (SameSite=Lax, same site) authenticates it.
   */
  pushKeepalive(req: SyncRequest): boolean {
    const body = JSON.stringify(req);
    if (body.length > 60_000) return false; // keepalive body limit is 64 KB
    try {
      void fetch(API_URL + '/v1/sync/push', {
        method: 'POST',
        credentials: 'include',
        keepalive: true,
        headers: { 'Content-Type': 'text/plain' },
        body,
      }).catch(() => {});
      return true;
    } catch {
      return false;
    }
  },
};

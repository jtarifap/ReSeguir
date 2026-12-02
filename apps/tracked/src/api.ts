import type {
  AcceptInvitationReq, AcceptInvitationRes, InvitationInfo,
} from '@ubicacion/shared';
import type { InvitationApi } from './invitation-flow';

export const API_URL = import.meta.env.VITE_API_URL
  ?? (import.meta.env.DEV ? 'http://localhost:3000' : '');

function apiBase(): string {
  if (!API_URL) throw new Error('VITE_API_URL is required in production builds.');
  return API_URL.replace(/\/+$/, '');
}

async function request<T>(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown; token?: string } = {},
): Promise<T> {
  const body = options.body;
  const response = await fetch(`${apiBase()}${path}`, {
    method: options.method ?? (body ? 'POST' : 'GET'),
    cache: 'no-store',
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error((error as { error?: string }).error ?? `Error ${response.status}`);
  }
  return response.json() as Promise<T>;
}

export const invitationApi: InvitationApi = {
  getInvitation(token: string) {
    return request<InvitationInfo>(`/invitations/${encodeURIComponent(token)}`);
  },
  acceptInvitation(token: string, displayName: string) {
    const body: AcceptInvitationReq = { displayName };
    return request<AcceptInvitationRes>(
      `/invitations/${encodeURIComponent(token)}/accept`,
      { method: 'POST', body },
    );
  },
};

export async function stopDeviceSharing(deviceToken: string): Promise<void> {
  await request<{ ok: boolean }>('/device/stop', {
    method: 'POST',
    token: deviceToken,
  });
}

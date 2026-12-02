const SAFE_INVITATION_TOKEN = /^[A-Za-z0-9_-]+$/;

export function invitationTokenFromPath(pathname: string): string | null {
  const match = /^\/i\/([^/]+)$/.exec(pathname);
  if (!match) return null;
  try {
    const token = decodeURIComponent(match[1]);
    return SAFE_INVITATION_TOKEN.test(token) ? token : null;
  } catch {
    return null;
  }
}

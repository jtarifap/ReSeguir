const SAFE_TOKEN = /^[A-Za-z0-9_-]+$/;

export function parseInvitationDeepLink(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'reseguir:' || url.hostname !== 'i'
      || url.username || url.password || url.port || url.search || url.hash) return null;

    const match = /^\/([^/]+)$/.exec(url.pathname);
    if (!match) return null;
    const token = decodeURIComponent(match[1]);
    return SAFE_TOKEN.test(token) ? token : null;
  } catch {
    return null;
  }
}

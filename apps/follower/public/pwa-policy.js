const STATIC_ASSET = /\.(?:js|css|svg|png|webmanifest|ico|woff2)$/i;
const PRIVATE_API = /^\/(?:auth|tracked|invitations|locations|ws)(?:\/|$)/;

export function isCacheableAppAsset(input, appOrigin) {
  try {
    const url = new URL(input, appOrigin);
    if (url.origin !== appOrigin || url.search || url.hash) return false;
    if (PRIVATE_API.test(url.pathname)) return false;
    if (url.pathname === '/' || url.pathname === '/index.html') return true;
    return STATIC_ASSET.test(url.pathname);
  } catch {
    return false;
  }
}

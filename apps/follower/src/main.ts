import type {
  CreateInvitationRes, InvitationInfo, TrackedPerson, WsMessage,
} from '@ubicacion/shared';
import { MapView } from './map';
import { invitationTokenFromPath } from './invitations';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';
const TOKEN_KEY = 'reseguir_token';

const map = new MapView(document.getElementById('map')!);
const refreshMapSize = () => requestAnimationFrame(() => map.invalidateSize());
window.addEventListener('resize', refreshMapSize);
window.addEventListener('orientationchange', refreshMapSize);
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('/sw.js', { type: 'module' })
    .catch(() => console.warn('No se pudo registrar el modo instalable de ReSeguir.'));
}

const peopleList = document.getElementById('people-list')!;
const logoutBtn = document.getElementById('logout') as HTMLButtonElement;
const names = new Map<string, string>();
let ws: WebSocket | null = null;
let refreshingPeople: Promise<void> | null = null;

const invitePanel = document.getElementById('invite-panel')!;
const inviteForm = document.getElementById('invite-form') as HTMLFormElement;
const inviteLabel = document.getElementById('invite-label') as HTMLInputElement;
const inviteError = document.getElementById('invite-error')!;
const inviteResult = document.getElementById('invite-result')!;
const inviteUrl = document.getElementById('invite-url') as HTMLAnchorElement;
const inviteExpires = document.getElementById('invite-expires')!;
const inviteFeedback = document.getElementById('invite-feedback')!;
const copyInvitationBtn = document.getElementById('copy-invitation') as HTMLButtonElement;
const shareInvitationBtn = document.getElementById('share-invitation') as HTMLButtonElement;

const appEl = document.getElementById('app')!;
const invitationFallback = document.getElementById('invitation-fallback')!;
const invitationFallbackTitle = document.getElementById('invite-fallback-title')!;
const invitationFallbackDescription = document.getElementById('invite-fallback-description')!;
const invitationFallbackStatus = document.getElementById('invite-fallback-status')!;
const openTrackedApp = document.getElementById('open-tracked-app') as HTMLAnchorElement;

// ---- UI de acceso ---------------------------------------------------------
const authEl = document.getElementById('auth')!;
const loginForm = document.getElementById('login-form') as HTMLFormElement;
const registerForm = document.getElementById('register-form') as HTMLFormElement;
const authError = document.getElementById('auth-error')!;
const regError = document.getElementById('reg-error')!;

function showAuth(show: boolean) {
  authEl.hidden = !show;
  logoutBtn.hidden = show;
  invitePanel.hidden = show;
}

// ---- Helpers de API -------------------------------------------------------
interface AuthRes { token: string; ownerId: string }

async function api<T>(path: string, body?: unknown, token?: string): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error ?? `Error ${res.status}`);
  }
  return res.json() as Promise<T>;
}

// ---- Mapa / lista ---------------------------------------------------------
function addPerson(p: TrackedPerson) {
  names.set(p.id, p.displayName);
  const btn = document.createElement('button');
  btn.textContent = p.displayName;
  btn.onclick = () => map.centerOn(p.id);
  peopleList.appendChild(btn);
  if (p.last) map.setMarker({ id: p.id, label: p.displayName, lat: p.last.lat, lng: p.last.lng });
}

async function refreshPeople(token: string) {
  if (refreshingPeople) return refreshingPeople;
  refreshingPeople = (async () => {
    const people = await api<TrackedPerson[]>('/tracked', undefined, token);
    for (const person of people) {
      if (!names.has(person.id)) addPerson(person);
    }
  })();
  try {
    await refreshingPeople;
  } finally {
    refreshingPeople = null;
  }
}

// ---- Conexión autenticada -------------------------------------------------
async function connect(token: string) {
  showAuth(false);
  peopleList.innerHTML = '';
  names.clear();
  inviteResult.hidden = true;
  inviteError.textContent = '';

  const people = await api<TrackedPerson[]>('/tracked', undefined, token);
  people.forEach(addPerson);
  if (people.length === 0) {
    const empty = document.createElement('p');
    empty.textContent = 'No hay personas todavía.';
    empty.style.cssText = 'color:#666;font-size:13px;';
    peopleList.appendChild(empty);
  } else {
    map.fitMarkers();
  }

  ws?.close();
  const wsBase = API.replace(/^http/, 'ws');
  ws = new WebSocket(`${wsBase}/ws?token=${encodeURIComponent(token)}`);
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data) as WsMessage;
    if (msg.type === 'location') {
      const updateMarker = () => map.setMarker({
        id: msg.trackedId,
        label: names.get(msg.trackedId) ?? '—',
        lat: msg.point.lat,
        lng: msg.point.lng,
      });
      if (names.has(msg.trackedId)) updateMarker();
      else void refreshPeople(token).then(updateMarker).catch(() => updateMarker());
    } else if (msg.type === 'status' && msg.status === 'revoked') {
      map.removeMarker(msg.trackedId);
    }
  };
}

function logout() {
  localStorage.removeItem(TOKEN_KEY);
  ws?.close();
  ws = null;
  peopleList.innerHTML = '';
  names.clear();
  showAuth(true);
}

async function showInvitationFallback(token: string) {
  appEl.hidden = true;
  authEl.hidden = true;
  invitationFallback.hidden = false;
  openTrackedApp.hidden = true;
  invitationFallbackTitle.textContent = 'Invitación de ReSeguir';
  invitationFallbackDescription.textContent = 'Consultando invitación…';

  try {
    const info = await api<InvitationInfo>(`/invitations/${encodeURIComponent(token)}`);
    invitationFallbackTitle.textContent = `${info.ownerName} te invita a compartir ubicación`;
    invitationFallbackDescription.textContent =
      `${info.ownerName} podrá ver la ubicación de “${info.label}” cuando aceptes y concedas permisos.`;
    openTrackedApp.href = `reseguir://i/${encodeURIComponent(token)}`;
    openTrackedApp.hidden = false;
    invitationFallbackStatus.textContent =
      'Para compartir con la pantalla apagada necesitas la app ReSeguir. Si aún no está instalada, instálala y vuelve a abrir este enlace.';
  } catch {
    invitationFallbackDescription.textContent =
      'Esta invitación no es válida, ya se utilizó o ha caducado. Pide a quien te invitó que cree otra.';
    invitationFallbackStatus.textContent = '';
  }
}

inviteForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  inviteError.textContent = '';
  inviteFeedback.textContent = '';
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) throw new Error('Vuelve a iniciar sesión para crear una invitación.');
    const created = await api<CreateInvitationRes>(
      '/invitations',
      { label: inviteLabel.value.trim() },
      token,
    );
    inviteUrl.href = created.url;
    inviteUrl.textContent = created.url;
    inviteExpires.textContent = `caduca ${new Date(created.expiresAt).toLocaleString()}`;
    inviteResult.hidden = false;
  } catch (err) {
    const message = (err as Error).message;
    inviteError.textContent = message === 'invalid_label'
      ? 'Escribe un nombre de hasta 80 caracteres.'
      : message === 'rate_limited'
        ? 'Has creado varias invitaciones. Inténtalo más tarde.'
        : message;
  }
});

async function copyInvitationLink() {
  const value = inviteUrl.href;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
    } else {
      const input = document.createElement('textarea');
      input.value = value;
      input.style.cssText = 'position:fixed;left:-9999px;top:0;';
      document.body.appendChild(input);
      input.select();
      const copied = document.execCommand('copy');
      input.remove();
      if (!copied) throw new Error('clipboard_unavailable');
    }
    inviteFeedback.textContent = 'Enlace copiado.';
  } catch {
    inviteFeedback.textContent = 'No se pudo copiar. Mantén pulsado el enlace para copiarlo.';
  }
}

copyInvitationBtn.addEventListener('click', () => { void copyInvitationLink(); });

shareInvitationBtn.addEventListener('click', async () => {
  try {
    if (navigator.share) {
      await navigator.share({
        title: 'Invitación de ReSeguir',
        text: 'Abre este enlace en la app ReSeguir para aceptar la invitación.',
        url: inviteUrl.href,
      });
    } else {
      await copyInvitationLink();
    }
  } catch (err) {
    if ((err as Error).name !== 'AbortError') {
      inviteFeedback.textContent = 'No se pudo abrir el menú para compartir.';
    }
  }
});

// ---- Formularios ----------------------------------------------------------
loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  authError.textContent = '';
  try {
    const email = (document.getElementById('email') as HTMLInputElement).value;
    const password = (document.getElementById('password') as HTMLInputElement).value;
    const data = await api<AuthRes>('/auth/login', { email, password });
    localStorage.setItem(TOKEN_KEY, data.token);
    await connect(data.token);
  } catch (err) {
    authError.textContent = (err as Error).message;
  }
});

registerForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  regError.textContent = '';
  try {
    const name = (document.getElementById('reg-name') as HTMLInputElement).value;
    const email = (document.getElementById('reg-email') as HTMLInputElement).value;
    const password = (document.getElementById('reg-password') as HTMLInputElement).value;
    const data = await api<AuthRes>('/auth/register', { name, email, password });
    localStorage.setItem(TOKEN_KEY, data.token);
    await connect(data.token);
  } catch (err) {
    regError.textContent = (err as Error).message;
  }
});

document.getElementById('show-register')!.addEventListener('click', (e) => {
  e.preventDefault();
  loginForm.hidden = true;
  registerForm.hidden = false;
});

document.getElementById('show-login')!.addEventListener('click', (e) => {
  e.preventDefault();
  registerForm.hidden = true;
  loginForm.hidden = false;
});

logoutBtn.addEventListener('click', () => logout());

// ---- Arranque -------------------------------------------------------------
const saved = localStorage.getItem(TOKEN_KEY);
const invitationToken = invitationTokenFromPath(window.location.pathname);
if (invitationToken) {
  window.history.replaceState(null, '', `${window.location.origin}/i`);
  void showInvitationFallback(invitationToken);
} else if (saved) {
  connect(saved).catch(() => logout());
} else {
  showAuth(true);
}

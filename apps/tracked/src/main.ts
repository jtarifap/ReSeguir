import './style.css';
import { BackgroundGeolocation } from '@capgo/background-geolocation';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { API_URL, invitationApi, stopDeviceSharing } from './api';
import { parseInvitationDeepLink } from './deep-link';
import { InvitationFlow } from './invitation-flow';
import { BackgroundTracker } from './background-tracker';
import { SecureDeviceTokenStore } from './secure-token-store';

const status = document.getElementById('app-status')!;
const invitationCard = document.getElementById('invitation-card')!;
const invitationHeading = document.getElementById('invitation-heading')!;
const invitationSummary = document.getElementById('invitation-summary')!;
const invitationForm = document.getElementById('invitation-form') as HTMLFormElement;
const displayName = document.getElementById('display-name') as HTMLInputElement;
const consent = document.getElementById('consent') as HTMLInputElement;
const acceptButton = document.getElementById('accept-invitation') as HTMLButtonElement;
const acceptError = document.getElementById('accept-error')!;
const acceptedCard = document.getElementById('accepted-card')!;
const acceptedSummary = document.getElementById('accepted-summary')!;
const trackingStatus = document.getElementById('tracking-status')!;
const startLocationButton = document.getElementById('start-location') as HTMLButtonElement;
const stopLocationButton = document.getElementById('stop-location') as HTMLButtonElement;
const retryRevocationButton = document.getElementById('retry-revocation') as HTMLButtonElement;

const tokenStore = new SecureDeviceTokenStore();
const flow = new InvitationFlow(invitationApi, tokenStore);
const nativePlatform = Capacitor.getPlatform();
const tracker = nativePlatform === 'android' || nativePlatform === 'ios'
  ? new BackgroundTracker(
    BackgroundGeolocation,
    tokenStore,
    { stopDeviceSharing },
    API_URL,
    nativePlatform,
    import.meta.env.DEV,
  )
  : null;

function renderTrackerState() {
  if (!tracker) return;
  const state = tracker.state;
  startLocationButton.hidden = state.status === 'sharing' || state.status === 'revocation-pending';
  stopLocationButton.hidden = state.status !== 'sharing';
  retryRevocationButton.hidden = state.status !== 'revocation-pending';
  trackingStatus.textContent = state.message ?? 'La ubicación todavía no está activa.';
  if (state.lastLocation) {
    const time = new Date(state.lastLocation.recordedAt).toLocaleTimeString();
    trackingStatus.textContent += ` Última lectura GPS: ${time} (±${Math.round(state.lastLocation.accuracy ?? 0)} m).`;
  }
}

async function showStoredSession(deviceToken: string) {
  invitationCard.hidden = true;
  acceptedCard.hidden = false;
  status.textContent = 'Invitación aceptada en este dispositivo.';
  if (!tracker) {
    trackingStatus.textContent = 'El seguimiento GPS requiere la app Android o iOS.';
    return;
  }
  if (await tokenStore.isRevocationPending()) {
    try { await tracker.retryPendingRevocation(); } catch { /* se puede reintentar */ }
  } else if (await tokenStore.isTrackingEnabled()) {
    try { await tracker.start(deviceToken); } catch { /* muestra permisos/error */ }
  }
  renderTrackerState();
}

tracker?.subscribe(renderTrackerState);

function renderFlowState() {
  invitationCard.hidden = flow.state.status !== 'ready'
    && flow.state.status !== 'accepting';
  acceptedCard.hidden = flow.state.status !== 'accepted';
  acceptButton.disabled = flow.state.status === 'accepting';
  acceptError.textContent = flow.state.status === 'error'
    ? flow.state.error ?? 'No se pudo continuar.'
    : '';

  if (flow.state.status === 'loading') status.textContent = 'Consultando invitación…';
  else if (flow.state.status === 'accepting') status.textContent = 'Guardando tu consentimiento…';
  else if (flow.state.status === 'accepted') {
    status.textContent = 'Invitación aceptada.';
    acceptedSummary.textContent =
      `Aceptaste compartir con ${flow.state.invitation?.ownerName}. Activa el GPS cuando estés listo.`;
    renderTrackerState();
  } else if (flow.state.status === 'error') {
    status.textContent = 'No se pudo completar la invitación.';
  }
}

async function processInvitationUrl(rawUrl: string) {
  const token = parseInvitationDeepLink(rawUrl);
  if (!token) {
    status.textContent = 'El enlace de invitación no es válido. Vuelve a abrir el enlace original.';
    invitationCard.hidden = true;
    acceptedCard.hidden = true;
    return;
  }
  if (!Capacitor.isNativePlatform()) {
    status.textContent = 'Abre el enlace en la app ReSeguir para aceptar y compartir ubicación.';
    return;
  }

  // Keep the invitation token in memory only; remove it from the WebView URL/history.
  window.history.replaceState(null, '', '/');
  invitationCard.hidden = true;
  acceptedCard.hidden = true;
  try {
    const activeToken = await tokenStore.get();
    if (activeToken) {
      await showStoredSession(activeToken);
      return;
    }
    const info = await flow.load(token);
    invitationHeading.textContent = 'Invitación para compartir ubicación';
    invitationSummary.textContent =
      `${info.ownerName} quiere ver la ubicación de “${info.label}” en este dispositivo.`;
    displayName.value = '';
    consent.checked = false;
    status.textContent = 'Lee la invitación y acepta solo si estás de acuerdo.';
    renderFlowState();
  } catch {
    renderFlowState();
  }
}

invitationForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  acceptError.textContent = '';
  try {
    await flow.accept(displayName.value, consent.checked);
    renderFlowState();
  } catch (error) {
    acceptError.textContent = (error as Error).message === 'consent_required'
      ? 'Marca la casilla para confirmar tu consentimiento.'
      : (error as Error).message === 'invalid_display_name'
        ? 'Escribe un nombre de hasta 80 caracteres.'
        : (error as Error).message;
    renderFlowState();
  }
});

startLocationButton.addEventListener('click', async () => {
  if (!tracker) {
    trackingStatus.textContent = 'El seguimiento requiere la app nativa ReSeguir.';
    return;
  }
  const deviceToken = await tokenStore.get();
  if (!deviceToken) {
    trackingStatus.textContent = 'No hay una invitación aceptada en este dispositivo.';
    return;
  }
  try {
    await tracker.start(deviceToken);
  } catch {
    // El tracker ya expone el estado de permiso o configuración en la interfaz.
  }
  renderTrackerState();
});

stopLocationButton.addEventListener('click', async () => {
  if (!tracker) return;
  try { await tracker.stop(); } catch { /* el tracker conserva la revocación pendiente */ }
  renderTrackerState();
});

retryRevocationButton.addEventListener('click', async () => {
  if (!tracker) return;
  try { await tracker.retryPendingRevocation(); } catch { /* se puede reintentar cuando vuelva red */ }
  renderTrackerState();
});

window.addEventListener('offline', () => {
  if (tracker?.state.status === 'sharing') {
    trackingStatus.textContent =
      'Sin conexión. Si falla un envío, el plugin no lo reintenta; una ubicación posterior con red volverá a actualizar el mapa.';
  }
});
window.addEventListener('online', () => {
  if (tracker?.state.status === 'revocation-pending') {
    void tracker.retryPendingRevocation().catch(() => {}).finally(renderTrackerState);
  } else {
    renderTrackerState();
  }
});

async function initialize() {
  if (!Capacitor.isNativePlatform()) {
    status.textContent = 'La app móvil ReSeguir es necesaria para compartir con la pantalla apagada.';
    return;
  }

  await App.addListener('appUrlOpen', ({ url }) => { void processInvitationUrl(url); });
  const launch = await App.getLaunchUrl();
  if (launch?.url) {
    await processInvitationUrl(launch.url);
    return;
  }

  const token = await tokenStore.get();
  if (token) {
    await showStoredSession(token);
  }
}

void initialize().catch(() => {
  status.textContent = 'No se pudo iniciar ReSeguir. Revisa la configuración de la app.';
});

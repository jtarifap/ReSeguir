import type {
  BackgroundGeolocationPermissionStatus, BackgroundGeolocationPlugin, CallbackError, Location,
  StartOptions,
} from '@capgo/background-geolocation';
import type { LocationPoint } from '@ubicacion/shared';
import type { SecureTokenStore } from './invitation-flow';

export type TrackerPlatform = 'android' | 'ios';
export type TrackerState = {
  status:
    | 'idle'
    | 'requesting-permissions'
    | 'sharing'
    | 'permission-denied'
    | 'error'
    | 'revocation-pending'
    | 'stopped';
  message?: string;
  lastLocation?: LocationPoint;
};

export interface TrackingTokenStore extends SecureTokenStore {
  isRevocationPending(): Promise<boolean>;
  setRevocationPending(pending: boolean): Promise<void>;
  isTrackingEnabled(): Promise<boolean>;
  setTrackingEnabled(enabled: boolean): Promise<void>;
}

export interface TrackingApi {
  stopDeviceSharing(deviceToken: string): Promise<void>;
}

type LocationPlugin = Pick<
  BackgroundGeolocationPlugin,
  'checkPermissions' | 'requestPermissions' | 'start' | 'stop'
>;

function permissionGranted(value: string | undefined): boolean {
  return value === 'granted' || value === 'always';
}

function hasIosBackgroundPermission(status: BackgroundGeolocationPermissionStatus): boolean {
  return status.backgroundLocation === 'always' || status.backgroundLocation === 'granted';
}

export class BackgroundTracker {
  state: TrackerState = { status: 'idle' };
  private currentToken: string | null = null;
  private lastLocation: LocationPoint | undefined;
  private listeners = new Set<(state: TrackerState) => void>();

  constructor(
    private readonly plugin: LocationPlugin,
    private readonly store: TrackingTokenStore,
    private readonly api: TrackingApi,
    private readonly apiUrl: string,
    private readonly platform: TrackerPlatform,
    private readonly allowInsecureLocalhost = false,
  ) {}

  subscribe(listener: (state: TrackerState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  async start(deviceToken: string): Promise<void> {
    if (!deviceToken) throw new Error('device_token_required');
    if (await this.store.isRevocationPending()) {
      this.publish({
        status: 'revocation-pending',
        message: 'Hay que avisar al servidor antes de reanudar el seguimiento.',
      });
      throw new Error('revocation_pending');
    }

    const endpoint = this.locationEndpoint();
    this.publish({ status: 'requesting-permissions' });

    try {
      let permissions = await this.plugin.checkPermissions();
      if (!permissionGranted(permissions.location)) {
        permissions = await this.plugin.requestPermissions({ permissions: ['location'] });
      }
      if (!permissionGranted(permissions.location)) {
        this.publish({
          status: 'permission-denied',
          message: 'Permite el acceso a la ubicación para continuar.',
        });
        throw new Error('location_permission_required');
      }

      if (this.platform === 'ios' && !hasIosBackgroundPermission(permissions)) {
        permissions = await this.plugin.requestPermissions({ permissions: ['backgroundLocation'] });
        if (!hasIosBackgroundPermission(permissions)) {
          this.publish({
            status: 'permission-denied',
            message: 'Para compartir con la pantalla apagada, permite ubicación “Siempre” en Ajustes.',
          });
          throw new Error('background_permission_required');
        }
      }

      if (this.platform === 'android' && !permissionGranted(permissions.notification)) {
        permissions = await this.plugin.requestPermissions({ permissions: ['notification'] });
        if (!permissionGranted(permissions.notification)) {
          this.publish({
            status: 'permission-denied',
            message: 'Permite la notificación para mantener visible el seguimiento activo.',
          });
          throw new Error('notification_permission_required');
        }
      }

      await this.store.setTrackingEnabled(true);
      this.currentToken = deviceToken;
      try {
        await this.plugin.start(this.startOptions(endpoint, deviceToken), (location, error) => {
          this.handleLocation(location, error);
        });
      } catch (error) {
        if ((error as CallbackError).code === 'ALREADY_STARTED') {
          this.publish({
            status: 'sharing',
            message: 'El seguimiento en segundo plano ya estaba activo.',
            lastLocation: this.lastLocation,
          });
          return;
        }
        this.currentToken = null;
        await this.store.setTrackingEnabled(false).catch(() => {});
        throw error;
      }
      this.publish({
        status: 'sharing',
        message: 'Compartiendo ubicación. Puedes detenerlo cuando quieras.',
        lastLocation: this.lastLocation,
      });
    } catch (error) {
      if (this.state.status === 'requesting-permissions') {
        this.publish({
          status: 'error',
          message: 'No se pudo iniciar el seguimiento GPS.',
        });
      }
      throw error;
    }
  }

  async stop(): Promise<void> {
    const token = this.currentToken ?? await this.store.get();
    this.publish({ status: 'stopped', message: 'Deteniendo el seguimiento…' });

    let pluginStopFailed = false;
    try {
      await this.plugin.stop();
    } catch {
      pluginStopFailed = true;
    }
    await this.store.setTrackingEnabled(false).catch(() => {});

    if (!token) {
      this.currentToken = null;
      this.publish({ status: 'stopped', message: 'El seguimiento está detenido.' });
      return;
    }

    try {
      await this.api.stopDeviceSharing(token);
      if (pluginStopFailed) throw new Error('native_stop_failed');
      await this.store.remove();
      await this.store.setRevocationPending(false);
      this.currentToken = null;
      this.publish({ status: 'stopped', message: 'Has dejado de compartir ubicación.' });
    } catch {
      await this.store.setRevocationPending(true).catch(() => {});
      this.currentToken = token;
      this.publish({
        status: 'revocation-pending',
        message: 'El GPS local se detuvo; falta avisar al servidor. Reintenta cuando tengas conexión.',
      });
      throw new Error('revocation_pending');
    }
  }

  async retryPendingRevocation(): Promise<void> {
    if (!await this.store.isRevocationPending()) return;
    const token = await this.store.get();
    if (!token) {
      await this.store.setRevocationPending(false);
      this.publish({ status: 'stopped', message: 'El seguimiento está detenido.' });
      return;
    }

    this.publish({ status: 'revocation-pending', message: 'Avisando al servidor…' });
    try {
      await this.store.setTrackingEnabled(false);
      await this.plugin.stop().catch(() => {});
      await this.api.stopDeviceSharing(token);
      await this.store.remove();
      await this.store.setRevocationPending(false);
      this.currentToken = null;
      this.publish({ status: 'stopped', message: 'Has dejado de compartir ubicación.' });
    } catch {
      this.publish({
        status: 'revocation-pending',
        message: 'No hay conexión. El servidor aún no ha recibido la solicitud para dejar de compartir.',
      });
      throw new Error('revocation_pending');
    }
  }

  private startOptions(endpoint: string, deviceToken: string): StartOptions {
    return {
      url: endpoint,
      headers: { Authorization: `Bearer ${deviceToken}` },
      minIntervalMs: 60000,
      distanceFilter: 0,
      requestPermissions: false,
      stale: false,
      locationLog: false,
      backgroundTitle: 'ReSeguir comparte ubicación',
      backgroundMessage: 'Tu ubicación se comparte con quien te invitó. Abre ReSeguir para detener.',
    };
  }

  private locationEndpoint(): string {
    if (!this.apiUrl) throw new Error('api_url_required');
    const base = new URL(this.apiUrl);
    if (base.protocol !== 'https:'
      && !(this.allowInsecureLocalhost && base.hostname === 'localhost')) {
      throw new Error('https_required');
    }
    return `${base.toString().replace(/\/+$/, '')}/locations/native`;
  }

  private handleLocation(location?: Location, error?: CallbackError): void {
    if (error) {
      this.publish({
        status: 'error',
        message: 'El dispositivo no pudo obtener una ubicación GPS.',
      });
      return;
    }
    if (!location) return;
    this.lastLocation = {
      lat: location.latitude,
      lng: location.longitude,
      accuracy: location.accuracy,
      recordedAt: new Date(location.time ?? Date.now()).toISOString(),
    };
    if (this.state.status === 'sharing') {
      this.publish({
        status: 'sharing',
        message: 'Compartiendo ubicación.',
        lastLocation: this.lastLocation,
      });
    }
  }

  private publish(state: TrackerState): void {
    this.state = state;
    this.listeners.forEach((listener) => listener(state));
  }
}

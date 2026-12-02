import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  BackgroundGeolocationPermissionStatus, Location, StartOptions,
} from '@capgo/background-geolocation';
import { BackgroundTracker } from './background-tracker';

class FakePlugin {
  status: BackgroundGeolocationPermissionStatus;
  requests: string[][] = [];
  startOptions: StartOptions | null = null;
  callback: ((position?: Location, error?: Error) => void) | null = null;
  stopCount = 0;
  startError: Error | null = null;

  constructor(status: BackgroundGeolocationPermissionStatus) {
    this.status = { ...status };
  }

  async checkPermissions() { return { ...this.status }; }

  async requestPermissions(options?: { permissions?: ('location' | 'backgroundLocation' | 'notification')[] }) {
    const permissions = options?.permissions ?? ['location', 'backgroundLocation', 'notification'];
    this.requests.push([...permissions]);
    for (const permission of permissions) {
      if (permission === 'location' && this.status.location !== 'denied') this.status.location = 'granted';
      if (permission === 'backgroundLocation' && this.status.backgroundLocation !== 'denied') {
        this.status.backgroundLocation = 'always';
      }
      if (permission === 'notification' && this.status.notification !== 'denied') {
        this.status.notification = 'granted';
      }
    }
    return { ...this.status };
  }

  async start(options: StartOptions, callback: (position?: Location, error?: Error) => void) {
    if (this.startError) throw this.startError;
    this.startOptions = options;
    this.callback = callback;
  }

  async stop() { this.stopCount += 1; }
}

class FakeStore {
  token: string | null = 'device-token';
  pending = false;
  trackingEnabled = false;
  removes = 0;
  trackingError: Error | null = null;
  async save(_token: string) {}
  async get() { return this.token; }
  async remove() { this.removes += 1; this.token = null; }
  async setRevocationPending(value: boolean) { this.pending = value; }
  async isRevocationPending() { return this.pending; }
  async setTrackingEnabled(value: boolean) {
    if (value && this.trackingError) throw this.trackingError;
    this.trackingEnabled = value;
  }
  async isTrackingEnabled() { return this.trackingEnabled; }
}

function makeTracker(platform: 'android' | 'ios', status: BackgroundGeolocationPermissionStatus) {
  const plugin = new FakePlugin(status);
  const store = new FakeStore();
  const apiCalls: string[] = [];
  let stopApiError: Error | null = null;
  const api = {
    async stopDeviceSharing(token: string) {
      apiCalls.push(token);
      if (stopApiError) throw stopApiError;
    },
  };
  const tracker = new BackgroundTracker(
    plugin as never,
    store as never,
    api,
    'https://api.example.test',
    platform,
  );
  return {
    tracker,
    plugin,
    store,
    apiCalls,
    failStopApi(error: Error) { stopApiError = error; },
    failTrackingStorage(error: Error) { store.trackingError = error; },
  };
}

test('Android pide ubicación foreground y notificación, y configura POST nativo cada 60 s', async () => {
  const h = makeTracker('android', {
    location: 'prompt',
    backgroundLocation: 'denied',
    notification: 'prompt',
  });
  await h.tracker.start('device-token');

  assert.deepEqual(h.plugin.requests, [['location'], ['notification']]);
  assert.equal(h.plugin.startOptions?.url, 'https://api.example.test/locations/native');
  assert.deepEqual(h.plugin.startOptions?.headers, { Authorization: 'Bearer device-token' });
  assert.equal(h.plugin.startOptions?.minIntervalMs, 60000);
  assert.equal(h.plugin.startOptions?.requestPermissions, false);
  assert.equal(h.plugin.startOptions?.locationLog, false);
  assert.equal(h.plugin.startOptions?.backgroundTitle, 'ReSeguir comparte ubicación');
  assert.equal(h.tracker.state.status, 'sharing');
  assert.equal(h.store.trackingEnabled, true);
});

test('iOS requires Always/background permission after foreground permission', async () => {
  const h = makeTracker('ios', {
    location: 'prompt',
    backgroundLocation: 'prompt',
  });
  await h.tracker.start('device-token');
  assert.deepEqual(h.plugin.requests, [['location'], ['backgroundLocation']]);
  assert.equal(h.tracker.state.status, 'sharing');
});

test('publishes the latest native location to the app UI without posting it from JavaScript', async () => {
  const h = makeTracker('android', {
    location: 'granted',
    backgroundLocation: 'denied',
    notification: 'granted',
  });
  let latestState = h.tracker.state;
  h.tracker.subscribe((state) => { latestState = state; });
  await h.tracker.start('device-token');
  h.plugin.callback?.({
    latitude: 41.3874,
    longitude: 2.1686,
    accuracy: 7,
    altitude: null,
    altitudeAccuracy: null,
    simulated: false,
    bearing: null,
    speed: null,
    time: Date.parse('2026-12-01T09:59:00.000Z'),
  });
  assert.deepEqual(latestState.lastLocation, {
    lat: 41.3874,
    lng: 2.1686,
    accuracy: 7,
    recordedAt: '2026-12-01T09:59:00.000Z',
  });
});

test('denied location permission never starts the native tracker', async () => {
  const h = makeTracker('android', {
    location: 'denied',
    backgroundLocation: 'denied',
    notification: 'prompt',
  });
  await assert.rejects(h.tracker.start('device-token'), /location_permission_required/);
  assert.equal(h.plugin.startOptions, null);
  assert.equal(h.tracker.state.status, 'permission-denied');
});

test('secure state failure prevents native tracking from starting', async () => {
  const h = makeTracker('android', {
    location: 'granted',
    backgroundLocation: 'denied',
    notification: 'granted',
  });
  h.failTrackingStorage(new Error('keystore unavailable'));
  await assert.rejects(h.tracker.start('device-token'), /keystore unavailable/);
  assert.equal(h.plugin.startOptions, null);
  assert.equal(h.store.trackingEnabled, false);
});

test('stop disables native tracking and revokes server share before removing secure token', async () => {
  const h = makeTracker('android', {
    location: 'granted',
    backgroundLocation: 'denied',
    notification: 'granted',
  });
  await h.tracker.stop();
  assert.equal(h.plugin.stopCount, 1);
  assert.deepEqual(h.apiCalls, ['device-token']);
  assert.equal(h.store.removes, 1);
  assert.equal(h.store.pending, false);
  assert.equal(h.store.trackingEnabled, false);
  assert.equal(h.tracker.state.status, 'stopped');
});

test('offline stop keeps token and marks server revocation pending without tracking', async () => {
  const h = makeTracker('android', {
    location: 'granted',
    backgroundLocation: 'denied',
    notification: 'granted',
  });
  h.failStopApi(new Error('network unavailable'));
  await assert.rejects(h.tracker.stop(), /revocation_pending/);
  assert.equal(h.plugin.stopCount, 1);
  assert.equal(h.store.token, 'device-token');
  assert.equal(h.store.pending, true);
  assert.equal(h.tracker.state.status, 'revocation-pending');
});

test('retrying pending revocation does not restart GPS and clears token on server success', async () => {
  const h = makeTracker('android', {
    location: 'granted',
    backgroundLocation: 'denied',
    notification: 'granted',
  });
  h.store.pending = true;
  await h.tracker.retryPendingRevocation();
  assert.equal(h.plugin.startOptions, null);
  assert.equal(h.plugin.stopCount, 1);
  assert.deepEqual(h.apiCalls, ['device-token']);
  assert.equal(h.store.token, null);
  assert.equal(h.store.pending, false);
  assert.equal(h.tracker.state.status, 'stopped');
});

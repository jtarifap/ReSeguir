import assert from 'node:assert/strict';
import test from 'node:test';
import type { MiddlewareHandler } from 'hono';
import type { LocationPoint, WsMessage } from '@ubicacion/shared';
import {
  createLocationRoutes,
  normalizeNativeLocation,
  type AppEnv,
  type LocationRepository,
} from './location-routes';

const fixedNow = new Date('2026-12-01T10:00:00.000Z');

test('normaliza payload nativo a contrato LocationPoint', () => {
  assert.deepEqual(
    normalizeNativeLocation({
      latitude: 41.3874,
      longitude: 2.1686,
      accuracy: 8,
      time: Date.parse('2026-12-01T09:59:00.000Z'),
      source: 'native',
    }, fixedNow),
    {
      lat: 41.3874,
      lng: 2.1686,
      accuracy: 8,
      recordedAt: '2026-12-01T09:59:00.000Z',
    },
  );
});

test('rechaza coordenadas fuera de rango y tiempo inválido en payload nativo', () => {
  const base = {
    latitude: 41,
    longitude: 2,
    accuracy: 5,
    time: Date.parse('2026-12-01T09:59:00.000Z'),
  };
  assert.equal(normalizeNativeLocation({ ...base, latitude: 91 }, fixedNow), null);
  assert.equal(normalizeNativeLocation({ ...base, longitude: Number.NaN }, fixedNow), null);
  assert.equal(normalizeNativeLocation({ ...base, accuracy: -1 }, fixedNow), null);
  assert.equal(normalizeNativeLocation({ ...base, time: Number.NaN }, fixedNow), null);
  assert.equal(normalizeNativeLocation(null, fixedNow), null);
});

function createHarness(options?: {
  trackedId?: string | null;
  owners?: string[];
  limiter?: MiddlewareHandler<AppEnv>;
}) {
  const inserted: Array<{ trackedId: string; points: LocationPoint[] }> = [];
  const messages: Array<{ ownerId: string; message: WsMessage }> = [];
  const tokenLookups: string[] = [];
  const repository: LocationRepository = {
    async findTrackedId(deviceToken) {
      tokenLookups.push(deviceToken);
      return options?.trackedId === undefined ? 'tracked-1' : options.trackedId;
    },
    async activeOwnerIds() {
      return options?.owners ?? ['owner-1'];
    },
    async insertPoints(trackedId, points) {
      inserted.push({ trackedId, points });
    },
  };
  const app = createLocationRoutes({
    repository,
    broadcast(ownerId, message) { messages.push({ ownerId, message }); },
    maxPoints: 100,
    rateLimit: options?.limiter ?? (async (_c, next) => next()),
  });
  return { app, inserted, messages, tokenLookups };
}

test('native location autentica device, inserta un punto y difunde a owners activos', async () => {
  const h = createHarness();
  const response = await h.app.request('/locations/native', {
    method: 'POST',
    headers: {
      authorization: 'Bearer device-token',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      latitude: 41.3874,
      longitude: 2.1686,
      accuracy: 8,
      time: Date.parse('2026-12-01T09:59:00.000Z'),
      source: 'native',
    }),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.deepEqual(h.tokenLookups, ['device-token']);
  assert.deepEqual(h.inserted, [{
    trackedId: 'tracked-1',
    points: [{
      lat: 41.3874,
      lng: 2.1686,
      accuracy: 8,
      recordedAt: '2026-12-01T09:59:00.000Z',
    }],
  }]);
  assert.deepEqual(h.messages, [{
    ownerId: 'owner-1',
    message: {
      type: 'location',
      trackedId: 'tracked-1',
      point: {
        lat: 41.3874,
        lng: 2.1686,
        accuracy: 8,
        recordedAt: '2026-12-01T09:59:00.000Z',
      },
    },
  }]);
});

test('rechaza autorización ausente o device token desconocido sin escribir', async () => {
  const missing = createHarness();
  const missingResponse = await missing.app.request('/locations/native', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      latitude: 41,
      longitude: 2,
      time: Date.parse('2026-12-01T09:59:00Z'),
    }),
  });
  assert.equal(missingResponse.status, 401);
  assert.equal(missing.inserted.length, 0);
  assert.equal(missing.messages.length, 0);

  const unknown = createHarness({ trackedId: null });
  const unknownResponse = await unknown.app.request('/locations/native', {
    method: 'POST',
    headers: {
      authorization: 'Bearer invalid-device',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      latitude: 41,
      longitude: 2,
      time: Date.parse('2026-12-01T09:59:00Z'),
    }),
  });
  assert.equal(unknownResponse.status, 401);
  assert.equal(unknown.inserted.length, 0);
  assert.equal(unknown.messages.length, 0);
});

test('no escribe ni difunde cuando el dispositivo ya no comparte', async () => {
  const h = createHarness({ owners: [] });
  const response = await h.app.request('/locations/native', {
    method: 'POST',
    headers: {
      authorization: 'Bearer device-token',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      latitude: 41,
      longitude: 2,
      time: Date.parse('2026-12-01T09:59:00Z'),
    }),
  });

  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: 'sharing_stopped' });
  assert.equal(h.inserted.length, 0);
  assert.equal(h.messages.length, 0);
});

test('mantiene el contrato web por lotes y difunde solo el último punto', async () => {
  const h = createHarness();
  const points = [
    { lat: 41, lng: 2, recordedAt: '2026-12-01T09:58:00.000Z' },
    { lat: 42, lng: 3, accuracy: 10, battery: 50, recordedAt: '2026-12-01T09:59:00.000Z' },
  ];
  const response = await h.app.request('/locations', {
    method: 'POST',
    headers: {
      authorization: 'Bearer device-token',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ points }),
  });

  assert.equal(response.status, 200);
  assert.deepEqual(h.inserted, [{ trackedId: 'tracked-1', points }]);
  assert.equal(h.messages.length, 1);
  assert.deepEqual(h.messages[0].message, {
    type: 'location',
    trackedId: 'tracked-1',
    point: points[1],
  });
});

test('aplica middleware de rate limit antes de consultar dispositivo', async () => {
  const h = createHarness({
    limiter: async (c) => c.json({ error: 'rate_limited' }, 429),
  });
  const response = await h.app.request('/locations/native', {
    method: 'POST',
    headers: {
      authorization: 'Bearer device-token',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      latitude: 41,
      longitude: 2,
      time: Date.parse('2026-12-01T09:59:00Z'),
    }),
  });

  assert.equal(response.status, 429);
  assert.equal(h.tokenLookups.length, 0);
  assert.equal(h.inserted.length, 0);
});

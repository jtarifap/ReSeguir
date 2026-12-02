import { Hono } from 'hono';
import type { MiddlewareHandler } from 'hono';
import type { LocationPoint, PostLocationsReq, WsMessage } from '@ubicacion/shared';

export type AppEnv = { Variables: { ownerId: string } };

export interface LocationRepository {
  findTrackedId(deviceToken: string): Promise<string | null>;
  activeOwnerIds(trackedId: string): Promise<string[]>;
  insertPoints(trackedId: string, points: LocationPoint[]): Promise<void>;
}

export interface LocationRoutesDeps {
  repository: LocationRepository;
  broadcast(ownerId: string, message: WsMessage): void;
  maxPoints: number;
  rateLimit: MiddlewareHandler<AppEnv>;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeNativeLocation(
  body: unknown,
  now = new Date(),
): LocationPoint | null {
  if (!isObject(body)) return null;

  const lat = body.latitude;
  const lng = body.longitude;
  const accuracy = body.accuracy;
  const time = body.time;

  if (typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90) return null;
  if (typeof lng !== 'number' || !Number.isFinite(lng) || lng < -180 || lng > 180) return null;
  if (accuracy != null
    && (typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy < 0)) return null;

  const recordedAt = time == null
    ? now
    : typeof time === 'number' && Number.isFinite(time)
      ? new Date(time)
      : null;
  if (!recordedAt || Number.isNaN(recordedAt.getTime())) return null;

  return {
    lat,
    lng,
    ...(typeof accuracy === 'number' ? { accuracy } : {}),
    recordedAt: recordedAt.toISOString(),
  };
}

function isValidLocationPoint(point: unknown): point is LocationPoint {
  if (!isObject(point)) return false;
  const okBase = typeof point.lat === 'number' && Number.isFinite(point.lat)
    && point.lat >= -90 && point.lat <= 90
    && typeof point.lng === 'number' && Number.isFinite(point.lng)
    && point.lng >= -180 && point.lng <= 180
    && typeof point.recordedAt === 'string' && !Number.isNaN(Date.parse(point.recordedAt));
  const okAccuracy = point.accuracy == null
    || (typeof point.accuracy === 'number' && Number.isFinite(point.accuracy) && point.accuracy >= 0);
  const okBattery = point.battery == null
    || (typeof point.battery === 'number' && Number.isInteger(point.battery)
      && point.battery >= 0 && point.battery <= 100);
  return okBase && okAccuracy && okBattery;
}

function deviceTokenFromHeader(header: string | undefined): string | null {
  const token = header?.replace(/^Bearer\s+/i, '').trim();
  return token || null;
}

export function createLocationRoutes(deps: LocationRoutesDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  async function ingest(
    c: Parameters<MiddlewareHandler<AppEnv>>[0],
    points: LocationPoint[],
  ) {
    const deviceToken = deviceTokenFromHeader(c.req.header('authorization'));
    if (!deviceToken) return c.json({ error: 'unauthorized' }, 401);

    const trackedId = await deps.repository.findTrackedId(deviceToken);
    if (!trackedId) return c.json({ error: 'unauthorized' }, 401);

    const ownerIds = await deps.repository.activeOwnerIds(trackedId);
    if (ownerIds.length === 0) return c.json({ error: 'sharing_stopped' }, 403);

    await deps.repository.insertPoints(trackedId, points);
    const last = points[points.length - 1];
    for (const ownerId of ownerIds) {
      deps.broadcast(ownerId, { type: 'location', trackedId, point: last });
    }
    return c.json({ ok: true });
  }

  app.post('/locations', deps.rateLimit, async (c) => {
    let body: PostLocationsReq;
    try {
      body = await c.req.json<PostLocationsReq>();
    } catch {
      return c.json({ error: 'invalid_json' }, 400);
    }

    const points = body?.points;
    if (!Array.isArray(points) || points.length === 0) {
      return c.json({ error: 'missing_points' }, 400);
    }
    if (points.length > deps.maxPoints) {
      return c.json({ error: 'too_many_points', max: deps.maxPoints }, 413);
    }
    for (let i = 0; i < points.length; i++) {
      if (!isValidLocationPoint(points[i])) {
        return c.json({ error: 'invalid_point', index: i }, 400);
      }
    }

    return ingest(c, points);
  });

  app.post('/locations/native', deps.rateLimit, async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: 'invalid_json' }, 400);
    }

    const point = normalizeNativeLocation(body);
    if (!point) return c.json({ error: 'invalid_point' }, 400);
    return ingest(c, [point]);
  });

  return app;
}

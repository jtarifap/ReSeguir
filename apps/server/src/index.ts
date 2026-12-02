import { Hono } from 'hono';
import type { MiddlewareHandler } from 'hono';
import { cors } from 'hono/cors';
import { bodyLimit } from 'hono/body-limit';
import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import { createNodeWebSocket } from '@hono/node-ws';
import { RateLimiterMemory } from 'rate-limiter-flexible';
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { pool } from './db';
import { createLocationRoutes, type AppEnv } from './location-routes';
import { validateDisplayName, validateInvitationLabel } from './invitation-validation';
import type {
  AcceptInvitationReq, AcceptInvitationRes, CreateInvitationReq,
  CreateInvitationRes, InvitationInfo, LocationPoint,
  RegisterOwnerReq, LoginOwnerReq, AuthRes,
  TrackedPerson, WsMessage,
} from '@ubicacion/shared';

const PUBLIC_URL = process.env.PUBLIC_URL ?? 'http://localhost:5173';

const app = new Hono<AppEnv>();
const { injectWebSocket, upgradeWebSocket } = createNodeWebSocket({ app });
app.use('*', cors());

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const newToken = () => randomBytes(32).toString('base64url');

// ---- Rate limiting + límites de payload ---------------------------------
const envInt = (name: string, def: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : def;
};

const MAX_LOCATION_POINTS = envInt('MAX_LOCATION_POINTS', 100);

const LIMITS = {
  global: envInt('RATE_LIMIT_GLOBAL_PER_MIN', 100),
  login: envInt('RATE_LIMIT_LOGIN_PER_MIN', 10),
  invitations: envInt('RATE_LIMIT_INVITATIONS_PER_HOUR', 10),
  locations: envInt('RATE_LIMIT_LOCATIONS_PER_MIN', 12),
};

const globalLimiter = new RateLimiterMemory({ points: LIMITS.global, duration: 60 });
const loginLimiter = new RateLimiterMemory({ points: LIMITS.login, duration: 60 });
const invitationsLimiter = new RateLimiterMemory({ points: LIMITS.invitations, duration: 3600 });
const locationsLimiter = new RateLimiterMemory({ points: LIMITS.locations, duration: 60 });

type LimitResult = { remainingPoints?: number; msBeforeNext?: number };

const clientIp = (c: any): string => {
  try { return getConnInfo(c).remote.address ?? 'unknown'; }
  catch { return 'unknown'; }
};

function setRateLimitHeaders(c: any, limit: number, res: LimitResult) {
  c.header('RateLimit-Limit', String(limit));
  c.header('RateLimit-Remaining', String(Math.max(0, res.remainingPoints ?? 0)));
  c.header('RateLimit-Reset', String(Math.max(1, Math.ceil((res.msBeforeNext ?? 1000) / 1000))));
}

// Middleware de rate limiting: consume un punto por clave (IP, owner, device...).
function rateLimit(
  limiter: RateLimiterMemory,
  limit: number,
  key: (c: any) => string | Promise<string>,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (c.req.method === 'OPTIONS') { await next(); return; }
    let k: string;
    try { k = await key(c); } catch { k = `ip:${clientIp(c)}`; }
    try {
      const res = await limiter.consume(k);
      setRateLimitHeaders(c, limit, res);
      await next();
    } catch (rej) {
      const res = rej as LimitResult;
      const retry = Math.max(1, Math.ceil((res.msBeforeNext ?? 1000) / 1000));
      c.header('Retry-After', String(retry));
      c.header('RateLimit-Limit', String(limit));
      c.header('RateLimit-Remaining', '0');
      c.header('RateLimit-Reset', String(retry));
      return c.json({ error: 'rate_limited', retryAfter: retry }, 429);
    }
  };
}

// Capas globales: tamaño de body (1 MB) y peticiones/min por IP.
app.use('*', bodyLimit({
  maxSize: 1024 * 1024,
  onError: (c) => c.json({ error: 'payload_too_large' }, 413),
}));
app.use('*', rateLimit(globalLimiter, LIMITS.global, (c) => `ip:${clientIp(c)}`));

// ---- Autenticación del owner (JWT) --------------------------------------
const JWT_SECRET = process.env.JWT_SECRET ?? 'dev-secret-cambiar-en-produccion';

// Contraseñas con scrypt + sal, almacenadas como "sal:hash".
const hashPassword = (pw: string) => {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(pw, salt, 64).toString('hex')}`;
};
const verifyPassword = (pw: string, stored: string) => {
  const [salt, hash] = stored.split(':');
  const candidate = scryptSync(pw, salt, 64).toString('hex');
  return timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(candidate, 'hex'));
};

const ownerToken = (ownerId: string) =>
  jwt.sign({ ownerId }, JWT_SECRET, { expiresIn: '24h' });

const ownerIdFromAuth = (c: any): string | null => {
  // Cabecera Authorization o, para WebSocket, el token en la query (?token=).
  const token = c.req.header('authorization')?.replace(/^Bearer\s+/i, '')
    ?? c.req.query('token');
  if (!token) return null;
  try {
    return (jwt.verify(token, JWT_SECRET) as { ownerId: string }).ownerId ?? null;
  } catch { return null; }
};

// Middleware: exige JWT válido y deja el ownerId en el contexto.
const requireOwner: MiddlewareHandler<AppEnv> = async (c, next) => {
  const ownerId = ownerIdFromAuth(c);
  if (!ownerId) return c.json({ error: 'unauthorized' }, 401);
  c.set('ownerId', ownerId);
  await next();
};

// ---- Registro / login de owners ------------------------------------------
app.post('/auth/register', async (c) => {
  const { email, password, name } = await c.req.json<RegisterOwnerReq>();
  if (!email || !password || !name) return c.json({ error: 'missing_fields' }, 400);
  const existing = await pool.query('select id from owners where email = $1', [email]);
  if (existing.rows[0]) return c.json({ error: 'email_taken' }, 409);
  const { rows } = await pool.query(
    'insert into owners (email, name, password_hash) values ($1,$2,$3) returning id',
    [email, name, hashPassword(password)]);
  const ownerId = rows[0].id as string;
  const res: AuthRes = { token: ownerToken(ownerId), ownerId };
  return c.json(res);
});

app.post('/auth/login', rateLimit(loginLimiter, LIMITS.login, async (c) => {
  const ip = clientIp(c);
  const body = await c.req.raw.clone().json().catch(() => ({} as { email?: string }));
  return `login:${ip}:${(body.email ?? '').toLowerCase()}`;
}), async (c) => {
  const { email, password } = await c.req.json<LoginOwnerReq>();
  if (!email || !password) return c.json({ error: 'missing_fields' }, 400);
  const { rows } = await pool.query(
    'select id, password_hash from owners where email = $1', [email]);
  const owner = rows[0];
  if (!owner || !verifyPassword(password, owner.password_hash)) {
    return c.json({ error: 'invalid_credentials' }, 401);
  }
  const res: AuthRes = { token: ownerToken(owner.id as string), ownerId: owner.id as string };
  return c.json(res);
});

async function trackedFromDevice(authHeader: string | undefined) {
  const token = authHeader?.replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { rows } = await pool.query(
    'select id from tracked where device_token_hash = $1', [sha256(token)]);
  return (rows[0]?.id as string | undefined) ?? null;
}

// ---- WebSocket: una "sala" por owner --------------------------------------
type Sock = { send: (d: string) => void };
const rooms = new Map<string, Set<Sock>>();
function broadcast(ownerId: string, msg: WsMessage) {
  rooms.get(ownerId)?.forEach((s) => s.send(JSON.stringify(msg)));
}

app.get('/ws', requireOwner, upgradeWebSocket((c) => {
  const ownerId = c.get('ownerId');
  let sock: Sock | undefined;
  return {
    onOpen(_e, ws) {
      sock = ws as unknown as Sock;
      if (!rooms.has(ownerId)) rooms.set(ownerId, new Set());
      rooms.get(ownerId)!.add(sock);
    },
    onClose() { if (sock) rooms.get(ownerId)?.delete(sock); },
  };
}));

// ---- Invitaciones ---------------------------------------------------------
// 1) El owner crea una invitación (enlace de un solo uso, caduca en 48 h)
app.post('/invitations', requireOwner,
  rateLimit(invitationsLimiter, LIMITS.invitations, (c) => `owner:${c.get('ownerId')}`),
  async (c) => {
  c.header('Cache-Control', 'no-store');
  c.header('Referrer-Policy', 'no-referrer');
  const ownerId = c.get('ownerId');
  let body: CreateInvitationReq;
  try {
    body = await c.req.json<CreateInvitationReq>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  if (!validateInvitationLabel(body?.label)) return c.json({ error: 'invalid_label' }, 400);
  const label = body.label.trim();
  const token = newToken();
  const expiresAt = new Date(Date.now() + 48 * 3600 * 1000);
  await pool.query(
    `insert into invitations (owner_id, label, token_hash, expires_at)
     values ($1,$2,$3,$4)`, [ownerId, label, sha256(token), expiresAt]);
  const res: CreateInvitationRes = {
    url: `${PUBLIC_URL}/i/${token}`, expiresAt: expiresAt.toISOString(),
  };
  return c.json(res);
});

// 2) La página/app del seguido consulta quién invita (pantalla de consentimiento)
app.get('/invitations/:token', async (c) => {
  c.header('Cache-Control', 'no-store');
  c.header('Referrer-Policy', 'no-referrer');
  const { rows } = await pool.query(
    `select o.name as owner_name, i.label from invitations i
       join owners o on o.id = i.owner_id
      where i.token_hash = $1 and i.used_at is null and i.expires_at > now()`,
    [sha256(c.req.param('token'))]);
  if (!rows[0]) return c.json({ error: 'invalid_or_expired' }, 404);
  const info: InvitationInfo = { ownerName: rows[0].owner_name, label: rows[0].label };
  return c.json(info);
});

// 3) El seguido ACEPTA: se crea su identidad y el consentimiento
app.post('/invitations/:token/accept', async (c) => {
  c.header('Cache-Control', 'no-store');
  c.header('Referrer-Policy', 'no-referrer');
  let body: AcceptInvitationReq;
  try {
    body = await c.req.json<AcceptInvitationReq>();
  } catch {
    return c.json({ error: 'invalid_json' }, 400);
  }
  if (!validateDisplayName(body?.displayName)) {
    return c.json({ error: 'invalid_display_name' }, 400);
  }
  const displayName = body.displayName.trim();
  const client = await pool.connect();
  try {
    await client.query('begin');
    const inv = await client.query(
      `select i.id, i.owner_id, o.name as owner_name from invitations i
         join owners o on o.id = i.owner_id
        where i.token_hash = $1 and i.used_at is null and i.expires_at > now()
        for update of i`, [sha256(c.req.param('token'))]);
    if (!inv.rows[0]) { await client.query('rollback'); return c.json({ error: 'invalid_or_expired' }, 404); }

    const deviceToken = newToken();
    const t = await client.query(
      `insert into tracked (display_name, device_token_hash) values ($1,$2) returning id`,
      [displayName, sha256(deviceToken)]);
    await client.query(
      `insert into shares (owner_id, tracked_id) values ($1,$2)`,
      [inv.rows[0].owner_id, t.rows[0].id]);
    await client.query('update invitations set used_at = now() where id = $1', [inv.rows[0].id]);
    await client.query('commit');

    const res: AcceptInvitationRes = {
      deviceToken, intervalSeconds: 60, ownerName: inv.rows[0].owner_name,
    };
    return c.json(res);
  } catch (e) {
    await client.query('rollback'); throw e;
  } finally { client.release(); }
});

// ---- Ubicaciones (web y cliente nativo) -----------------------------------
app.route('/', createLocationRoutes({
  repository: {
    async findTrackedId(deviceToken) {
      const { rows } = await pool.query(
        'select id from tracked where device_token_hash = $1', [sha256(deviceToken)]);
      return (rows[0]?.id as string | undefined) ?? null;
    },
    async activeOwnerIds(trackedId) {
      const { rows } = await pool.query(
        `select owner_id from shares where tracked_id = $1 and status = 'active'`, [trackedId]);
      return rows.map((r) => r.owner_id as string);
    },
    async insertPoints(trackedId, points) {
      const values: unknown[] = [];
      const tuples = points.map((point, i) => {
        const base = i * 6;
        values.push(
          trackedId, point.lat, point.lng, point.accuracy ?? null,
          point.battery ?? null, point.recordedAt,
        );
        return `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6})`;
      });
      await pool.query(
        `insert into locations (tracked_id, lat, lng, accuracy, battery, recorded_at)
         values ${tuples.join(',')}`, values);
    },
  },
  broadcast,
  maxPoints: MAX_LOCATION_POINTS,
  rateLimit: rateLimit(locationsLimiter, LIMITS.locations, (c) => {
    const token = c.req.header('authorization')?.replace(/^Bearer\s+/i, '');
    return token ? `device:${sha256(token)}` : `ip:${clientIp(c)}`;
  }),
}));

// El seguido puede dejar de compartir cuando quiera
app.post('/device/stop', async (c) => {
  const trackedId = await trackedFromDevice(c.req.header('authorization'));
  if (!trackedId) return c.json({ error: 'unauthorized' }, 401);
  const { rows } = await pool.query(
    `update shares set status = 'revoked', revoked_at = now()
      where tracked_id = $1 and status <> 'revoked' returning owner_id`, [trackedId]);
  for (const r of rows) broadcast(r.owner_id, { type: 'status', trackedId, status: 'revoked' });
  return c.json({ ok: true });
});

// ---- Panel del owner ------------------------------------------------------
app.get('/tracked', requireOwner, async (c) => {
  const ownerId = c.get('ownerId');
  const { rows } = await pool.query(
    `select t.id, t.display_name, s.status,
            l.lat, l.lng, l.accuracy, l.battery, l.recorded_at
       from shares s
       join tracked t on t.id = s.tracked_id
       left join lateral (
         select * from locations where tracked_id = t.id
          order by recorded_at desc limit 1) l on true
      where s.owner_id = $1 and s.status <> 'revoked'`, [ownerId]);
  const list: TrackedPerson[] = rows.map((r) => ({
    id: r.id, displayName: r.display_name, status: r.status,
    last: r.lat == null ? undefined : {
      lat: r.lat, lng: r.lng, accuracy: r.accuracy ?? undefined,
      battery: r.battery ?? undefined, recordedAt: new Date(r.recorded_at).toISOString(),
    } satisfies LocationPoint,
  }));
  return c.json(list);
});

const port = Number(process.env.PORT ?? 3000);
const server = serve({ fetch: app.fetch, port });
injectWebSocket(server);
console.log(`API en http://localhost:${port}`);

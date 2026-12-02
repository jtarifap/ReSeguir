# Ubicación familiar (esqueleto)

Monorepo npm workspaces:

- `packages/shared`  tipos TypeScript compartidos
- `apps/server`      API Hono + PostgreSQL + WebSocket
- `apps/follower`    panel web (Vite + TS + Leaflet/OpenStreetMap)
- `apps/tracked`     app del seguido (Capacitor) — pendiente

## Arranque

1. Crear BD y aplicar `apps/server/db/schema.sql`
2. `cp apps/server/.env.example apps/server/.env` (ajusta `DATABASE_URL` y `JWT_SECRET`)
3. `npm install`
4. `npm run dev:server` y `npm run dev:follower`
5. Abrir http://localhost:5173 y crear una cuenta con "Crear cuenta"
   (o vía `POST /auth/register`)

## Autenticación

El owner se autentica con JWT (24 h):

- `POST /auth/register` `{ email, password, name }` -> `{ token, ownerId }`
- `POST /auth/login` `{ email, password }` -> `{ token, ownerId }`

Las rutas del owner (`POST /invitations`, `GET /tracked`, `GET /ws`) exigen
`Authorization: Bearer <token>`. El WebSocket acepta además `?token=<token>`
(los navegadores no permiten cabeceras personalizadas en WebSocket).

Las contraseñas se guardan con `scrypt` + sal. El token del dispositivo del
seguido se guarda como hash SHA-256.

## Rate limiting y límites de payload

Configurable por entorno (valores por defecto entre paréntesis):

| Variable | Defecto | Aplica a |
|---|---|---|
| `RATE_LIMIT_GLOBAL_PER_MIN` | 100 | todas las peticiones por IP |
| `RATE_LIMIT_LOGIN_PER_MIN` | 10 | login por IP + email |
| `RATE_LIMIT_INVITATIONS_PER_HOUR` | 10 | invitaciones por owner |
| `RATE_LIMIT_LOCATIONS_PER_MIN` | 12 | ubicaciones por dispositivo |
| `MAX_LOCATION_POINTS` | 100 | puntos por petición de `/locations` |

- Al superar un límite se responde `429 { "error": "rate_limited" }` con
  `Retry-After` y cabeceras `RateLimit-*`.
- El body está limitado a 1 MB (`413 payload_too_large`).
- `/locations` valida lat/lng/rango/fecha y hace un `INSERT` en lote.

## Retención de histórico

`apps/server/src/cleanup.ts` borra las ubicaciones más antiguas que
`LOCATION_RETENTION_DAYS` (por defecto 30) en lotes de `LOCATION_CLEANUP_BATCH`
(por defecto 10000), para no bloquear la tabla.

```bash
npm run cleanup -w apps/server               # borra
npm run cleanup -w apps/server -- --dry-run  # solo cuenta lo que borraría
```

Programación recomendada (una vez al día) desde el cron del sistema:

```cron
0 3 * * * cd /ruta/ReSeguir && npm run cleanup -w apps/server >> /var/log/reseguir-cleanup.log 2>&1
```

En Windows, con el Programador de tareas:

```powershell
schtasks /Create /SC DAILY /ST 03:00 /TN ReSeguirCleanup /TR "cmd /c cd /d C:\Projects\Dev\ReSeguir && npm run cleanup -w apps/server"
```

## Demo de posiciones (Barcelona y Tordera)

Para ver el panel con dos personas moviéndose sin pasar por el flujo de
invitaciones (que aún no tiene pantalla de aceptación):

```bash
npm run demo:seed -w apps/server   # crea/actualiza las dos personas de demo
npm run demo                       # simulador: mueve cada una cada 6 s
```

Después, recarga http://localhost:5173 con cualquiera de los owners existentes.
Los datos usan IDs fijos (`d0000000-...-0001` y `...-0002`) y el seed solo toca
esas filas. `DEMO_OWNER_EMAIL` limita el seed a un owner concreto. El simulador
inserta una ubicación por persona cada 6 s: páralo cuando termines y vuelve a
ejecutar `demo:seed` si quieres resetearlas. No usar en producción
(`NODE_ENV=production` bloquea el seed).

## Estado

Hecho:

- [x] Esqueleto del monorepo (shared / server / follower)
- [x] Esquema PostgreSQL (owners, invitations, tracked, shares, locations)
- [x] Invitaciones de un solo uso + consentimiento
- [x] Envío de ubicaciones + WebSocket en tiempo real
- [x] Login real del owner (JWT) + registro desde el panel
- [x] WebSocket autenticado con el token del owner
- [x] Rate limiting por identidad + límites de payload + insert en lote
- [x] Retención de histórico configurable (script de limpieza en lotes)
- [x] Demo de dos personas (Barcelona/Tordera) con simulador de ubicaciones

Pendiente:

- [ ] HTTPS y política de privacidad
- [ ] App del seguido (Capacitor) — ver `apps/tracked/README.md`
- [ ] Rate limiting distribuido (Redis) y proxy/WAF para producción

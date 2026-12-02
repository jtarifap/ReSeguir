# Demo Barcelona/Tordera Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mostrar en el panel dos personas de demo (Barcelona y Tordera) con posiciones que se actualizan en tiempo real, sin desarrollar invitaciones.

**Architecture:** Un seed idempotente crea `tracked`, `shares` y la ubicación inicial con IDs fijos. Un simulador externo hace `POST /locations` con el token de cada dispositivo; el servidor existente inserta y emite por WebSocket. El panel solo gana encuadre automático y estado vacío.

**Tech Stack:** TypeScript, tsx, pg, Hono (existente), Leaflet (existente).

**Spec:** `docs/superpowers/specs/2026-12-01-demo-barcelona-tordera-design.md`

## Global Constraints

- No tocar rutas ni tablas existentes.
- Los scripts de demo se niegan a ejecutarse con `NODE_ENV=production`.
- Solo se modifican filas con los IDs fijos de demo.
- El repo no es git: no hay pasos de commit.
- Simulador cada 6 s para no chocar con el límite de 12 ubicaciones/min.

## Review Focus

- Ejecutar el seed dos veces no debe duplicar personas ni shares.
- Si no hay ningún owner, el seed debe avisar y salir sin escribir.
- Si el simulador recibe 403/429 debe seguir vivo y reintentar en el siguiente tick.
- El mapa debe encuadrar ambos marcadores al cargar y no romperse con cero o uno.
- Parar el simulador no debe dejar datos corruptos ni procesos colgados.

---

### Task 1: Librería y seed de demo

**Files:**
- Create: `apps/server/scripts/demo-lib.ts`
- Create: `apps/server/scripts/demo-seed.ts`
- Modify: `apps/server/package.json`

**Interfaces:**
- Produces: `DEMO_PEOPLE` (array con `id`, `displayName`, `deviceToken`, `center`, `accuracy`, `battery`), `sha256(s: string): string`, `nextPoint(center, current?): {lat:number;lng:number}`.
- Produces: script `demo:seed` ejecutable con `npm run demo:seed -w apps/server`.

- [x] **Step 1: Crear `demo-lib.ts` con las constantes y helpers**

IDs fijos válidos UUID v4: `d0000000-0000-4000-8000-000000000001` (Barcelona, 41.3874/2.1686) y `...0002` (Tordera, 41.7006/2.7175). Tokens `demo-barcelona-device-token` y `demo-tordera-device-token`.

- [x] **Step 2: Crear `demo-seed.ts`**

Lee `DATABASE_URL`; si `NODE_ENV=production` sale con error. Resuelve owners: si `DEMO_OWNER_EMAIL` está definido, solo ese; si no, todos. Sin owners → error. Por cada persona: upsert en `tracked` por `id`, borra sus locations, inserta la inicial, y upsert de `shares` (`on conflict (owner_id, tracked_id) do update set status='active', revoked_at=null`).

- [x] **Step 3: Añadir script `demo:seed` a `apps/server/package.json`**

`"demo:seed": "tsx --env-file=.env scripts/demo-seed.ts"`.

- [x] **Step 4: Ejecutar el seed dos veces y verificar idempotencia**

Run: `npm run demo:seed -w apps/server` dos veces.
Expected: la segunda ejecución no falla y la BD sigue con 2 `tracked` de demo y 2 shares por owner.

- [x] **Step 5: Verificar en BD**

Run: consulta a `tracked`, `shares`, `locations` filtrando los IDs fijos.
Expected: 2 tracked, 2 shares por owner, 2 locations iniciales.

---

### Task 2: Simulador

**Files:**
- Create: `apps/server/scripts/demo-sim.ts`
- Modify: `apps/server/package.json`
- Modify: `package.json` (raíz)

**Interfaces:**
- Consumes: `DEMO_PEOPLE`, `nextPoint` de Task 1.
- Produces: script `demo:sim` y alias raíz `demo`.

- [x] **Step 1: Crear `demo-sim.ts`**

Cada 6 s, para cada persona: calcula `nextPoint`, decrementa batería (reinicia a 100 si llega a 5), hace `POST ${DEMO_API_URL ?? http://localhost:3000}/locations` con `Authorization: Bearer <deviceToken>` y body `{ points: [{ lat, lng, accuracy, battery, recordedAt }] }`. Loguea éxito o error y sigue. Arranca con un tick inmediato.

- [x] **Step 2: Añadir scripts**

`apps/server`: `"demo:sim": "tsx --env-file=.env scripts/demo-sim.ts"`. Raíz: `"demo": "npm run demo:sim -w apps/server"`.

- [x] **Step 3: Arrancar el simulador y verificar movimiento**

Run: `npm run demo:sim -w apps/server` en segundo plano durante ~20 s.
Expected: logs `200` para ambas personas; las locations en BD cambian respecto a la inicial.

- [x] **Step 4: Verificar tolerancia a errores**

Con el simulador parado, enviar un POST manual con un token inválido.
Expected: `401`, y el simulador no se cae (se comprueba en el siguiente tick real).

---

### Task 3: Encuadre y estado vacío del panel

**Files:**
- Modify: `apps/follower/src/map.ts`
- Modify: `apps/follower/src/main.ts`

**Interfaces:**
- Produces: `MapView.fitMarkers(): void`.
- Consumes: `people` de `GET /tracked`.

- [x] **Step 1: Añadir `fitMarkers()` a `MapView`**

Sin marcadores no hace nada; con uno hace `setView` a zoom 14; con varios `fitBounds` con padding 50 y `maxZoom: 14`.

- [x] **Step 2: Usarlo en `connect()`**

Tras `people.forEach(addPerson)`: si hay personas, `map.fitMarkers()`; si no, añadir un párrafo "No hay personas todavía." en la lista.

- [x] **Step 3: Verificar build**

Run: `npm run build -w apps/follower`.
Expected: compila sin errores.

---

### Task 4: Verificación end-to-end

**Files:** ninguno.

- [x] **Step 1: Consultar `GET /tracked` con un JWT de un owner**

Firmar un token con `JWT_SECRET` y el `ownerId` de la BD; llamar a `http://localhost:3000/tracked`.
Expected: array con `Demo Barcelona` y `Demo Tordera`, ambos con `last`.

- [x] **Step 2: Comprobar actualización**

Esperar un tick del simulador y repetir la consulta.
Expected: `last.recordedAt` y coordenadas cambian.

- [x] **Step 3: Revisar el panel**

Abrir/recargar http://localhost:5173 con el owner de pruebas.
Expected: dos botones en "Personas", dos marcadores en Cataluña y movimiento cada 6 s.

- [x] **Step 4: Parar el simulador**

Expected: el proceso termina y las posiciones dejan de cambiar.

---

## Resultado de la ejecución

- `npm run test:demo -w apps/server` → 4/4 tests OK.
- `npm run typecheck -w apps/server` → OK.
- `npm run build -w apps/follower` → OK.
- `GET /tracked` con JWT del owner de prueba → 200, `Demo Barcelona` y
  `Demo Tordera` con `last`, y `recordedAt` cambia tras 7 s.
- Simulador en marcha: ambos POST `/locations` responden 200 cada 6 s.
- `http://localhost:5173` y `/src/main.ts` responden 200 con `fitMarkers`.

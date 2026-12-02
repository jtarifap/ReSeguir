# Demo: dos personas en Barcelona y Tordera

Fecha: 2026-12-01
Estado: aprobado e implementado

## Intención

Poder ver en el panel web, sin desarrollar todavía el flujo de invitaciones, cómo
quedarían dos personas seguidas: una en Barcelona y otra en Tordera, con sus
posiciones actualizándose en el mapa en tiempo real.

## Por qué no se veía nada

La BD tenía 2 owners y 1 invitación sin aceptar, pero 0 filas en `tracked`,
`shares` y `locations`. El panel pinta `GET /tracked`, que parte de `shares`, así
que la lista "Personas" estaba vacía. El backend de invitaciones existe, pero no
hay pantalla de aceptación (`/i/<token>`) ni app del seguido.

## Alcance

- Crear dos identidades de demo con IDs fijos:
  - `Demo Barcelona` — 41.3874, 2.1686
  - `Demo Tordera` — 41.7006, 2.7175
- Enlazarlas con los owners existentes mediante `shares` activos (o solo con
  `DEMO_OWNER_EMAIL` si se define).
- Insertar su ubicación inicial en `locations`.
- Un simulador que cada 6 s mueve cada persona unos metros y envía el punto a
  `POST /locations` con su token de dispositivo. El servidor ya inserta y hace
  broadcast por WebSocket, así que el mapa se actualiza sin tocar el servidor.
- Ajuste pequeño en el panel: encuadrar el mapa en las personas cargadas y
  mostrar un aviso cuando no hay ninguna.

## Fuera de alcance

- Desarrollo del flujo real de invitaciones o de la app del seguido.
- Geolocalización real, histórico, pausas o borrado de datos.
- Cambios en las tablas o en las rutas existentes.

## Enfoques considerados

1. **Seed + simulador externo (elegido).** Scripts que escriben los datos de demo
   y luego usan la API real (`POST /locations`) para moverlas. No requiere
   reiniciar el servidor, usa el mismo camino que un dispositivo real y se puede
   parar sin dejar código de demo dentro del servidor.
2. **Simulador dentro del servidor.** Más simple de arrancar, pero mezcla código
   de demo con producción y obliga a reiniciar el servidor.
3. **Mock solo en el navegador.** Rápido, pero no valida la API ni el WebSocket y
   no serviría para comprobar el flujo real.

## Implementación

- `apps/server/scripts/demo-lib.ts`: constantes (IDs, tokens, coordenadas),
  hash de tokens y paseo aleatorio acotado.
- `apps/server/scripts/demo-seed.ts`: upsert idempotente de `tracked`, `shares` y
  ubicación inicial. Se niega a ejecutarse con `NODE_ENV=production`. Solo toca
  las filas con los IDs de demo.
- `apps/server/scripts/demo-sim.ts`: bucle cada 6 s, un `POST /locations` por
  persona; tolera 403/429 y sigue.
- `apps/server/package.json`: scripts `demo:seed` y `demo:sim`.
- `package.json` raíz: script `demo` que lanza el simulador.
- `apps/follower/src/map.ts` + `main.ts`: `fitMarkers()` y estado vacío.

## Cómo se usará

```bash
npm run demo:seed -w apps/server   # una vez
npm run demo -w apps/server        # simulador en marcha
```

Luego recargar http://localhost:5173. Se verán los dos marcadores en Cataluña y
se moverán cada 6 s. Funciona con cualquiera de los owners actuales.

## Criterio de aceptación

- `demo:seed` es idempotente y muestra 2 personas enlazadas.
- `GET /tracked` devuelve las dos con `last`.
- El mapa muestra ambos marcadores con su nombre y se mueven solos.
- Parar el simulador deja de moverlos; los datos de demo se pueden borrar con
  los IDs fijos.

# Invitaciones y seguimiento móvil en segundo plano — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Completar las invitaciones desde el panel PWA y permitir que una app Capacitor gratuita comparta la ubicación en Android/iOS con la pantalla apagada.

**Architecture:** El panel web seguirá siendo la aplicación para owners, ahora instalable y responsive. La app `apps/tracked` aceptará enlaces y consentimiento, guardará el token en Keychain/Keystore y configurará el POST nativo de `@capgo/background-geolocation` hacia una ruta que adapta el payload al contrato actual. La ruta web `/locations` y el WebSocket existente se conservan.

**Tech Stack:** TypeScript, Vite, Hono, PostgreSQL, Leaflet, Capacitor 8, `@capgo/background-geolocation` v8, `@aparajita/capacitor-secure-storage` v8, Node `node:test` vía `tsx`.

**Spec:** `docs/superpowers/specs/2026-12-01-invitaciones-pwa-app-tracking-design.md`

## Global Constraints

- No comprar ni integrar SDKs comerciales; el plugin inicial es `@capgo/background-geolocation`, MPL-2.0.
- Mantener el POST web `POST /locations` y su contrato `{ points: [...] }`.
- El envío móvil usa `POST /locations/native`, device token Bearer y un mínimo de `60000` ms entre POSTs (rate limit existente: 12/minuto).
- No cachear en el service worker APIs, tokens, datos personales ni tiles de mapa.
- No registrar tokens en logs; guardarlos en Keychain/Keystore y eliminar el token local al dejar de compartir.
- No afirmar continuidad si se fuerza el cierre en iOS, se revocan permisos o el OS suspende la app.
- El túnel HTTPS/WSS está autorizado solo para pruebas temporales; detenerlo al terminar y no usarlo como hosting.
- No hay Mac/iPhone: preparar el target iOS, pero dejar compilación y prueba física de iOS explícitamente pendientes.
- No publicar en App Store/Google Play ni adquirir cuentas, dominio, certificados o hosting.
- El workspace no es un repo Git; no incluir pasos de commit.

## Review Focus

- Payload nativo malformado, coordenadas fuera de rango o timestamp no válido deben rechazarse sin insertar ni difundir; probar en Task 1.
- Token de dispositivo ausente/inválido y share revocado deben producir 401/403 sin almacenar ni difundir; probar en Task 1.
- Invitación expirada/usada, deep link inválido o consentimiento no marcado no deben aceptar la invitación ni iniciar el GPS; probar en Tasks 2 y 5.
- Permiso de segundo plano denegado o plugin no disponible debe mostrarse como estado detenido/no compartiendo, nunca como seguimiento activo; probar en Task 6.
- Pérdida temporal de red no debe borrar el token ni revocar por error; el plugin gratuito no reintenta el POST fallido, así que la UI debe exponer el estado y el siguiente punto con red restablecida debe actualizar el mapa; probar en Tasks 1, 6 y 7.
- Service worker y deep links no deben almacenar ni exponer tokens por caché/referrer/logs; probar en Tasks 2 y 3.

---

### Task 1: Endpoint nativo y servicio compartido de ubicación

**Files:**
- Create: `apps/server/src/location-routes.ts`
- Create: `apps/server/src/location-routes.test.ts`
- Modify: `apps/server/src/index.ts`
- Modify: `apps/server/package.json`

**Interfaces:**
- Produces `normalizeNativeLocation(body: unknown, now?: Date): LocationPoint | null`; convierte `latitude`, `longitude`, `accuracy` y `time` en milisegundos a `lat`, `lng`, `accuracy` y `recordedAt`.
- Produces `LocationRepository` con `findTrackedId(deviceToken): Promise<string|null>`, `activeOwnerIds(trackedId): Promise<string[]>` e `insertPoints(trackedId, points): Promise<void>`.
- Produces `createLocationRoutes(deps): Hono`; monta `POST /locations` y `POST /locations/native`. `deps` contiene `repository`, `RateLimiterMemory`, límite por minuto, máximo de puntos, `clientIp` y `broadcast(ownerId, message)`.
- `/locations/native` usa `Authorization: Bearer <deviceToken>` y payload nativo documentado por Capgo; no acepta IDs de usuario desde el cliente.

- [x] **Step 1: Escribir tests RED para normalización y rechazo del payload nativo**

En `location-routes.test.ts`, probar que `normalizeNativeLocation` convierte un punto válido con `time: 1764600000000` y rechaza latitud `91`, longitud no finita, precisión negativa y timestamp inválido. Añadir el script `test` a `apps/server/package.json` ejecutando esta prueba junto a `scripts/demo-lib.test.ts`.

- [x] **Step 2: Ejecutar tests y comprobar el fallo esperado**

Run: `npm run test -w apps/server`
Expected: FAIL porque el helper/ruta nueva todavía no existe.

- [x] **Step 3: Implementar normalización y rutas con repositorio inyectado**

Extraer la lógica común de autenticación de dispositivo, shares activos, inserción por lote y difusión WebSocket. Mantener validaciones, rate limit y respuesta actuales del POST web. El POST nativo inserta un solo punto convertido y difunde el mismo mensaje `WsMessage.location`.

- [x] **Step 4: Añadir tests de integración Hono con repositorio falso**

Probar native válido (insert + broadcast), Bearer ausente/inválido (401), share revocado (403, sin insert/broadcast), coordenadas inválidas (400), límite excedido (429) y preservar el comportamiento del POST web.

- [x] **Step 5: Ejecutar suite y typecheck del server**

Run: `npm run test -w apps/server; npm run typecheck -w apps/server`
Expected: tests verdes y TypeScript sin errores.

---

### Task 2: Invitaciones en el panel y página de fallback

**Files:**
- Create: `apps/server/src/invitation-validation.ts`
- Create: `apps/server/src/invitation-validation.test.ts`
- Create: `apps/follower/src/invitations.ts`
- Create: `apps/follower/src/invitations.test.ts`
- Modify: `apps/server/src/index.ts`
- Modify: `apps/server/package.json`
- Modify: `apps/follower/package.json`
- Modify: `apps/follower/index.html`
- Modify: `apps/follower/src/main.ts`

**Interfaces:**
- Produces `invitationTokenFromPath(pathname: string): string | null`.
- Produces `validateInvitationLabel(value: unknown): value is string` y `validateDisplayName(value: unknown): value is string`; ambos requieren texto no vacío tras trim y longitud máxima 80.
- La UI autenticada consume `POST /invitations { label } -> { url, expiresAt }`.
- La página `/i/:token` consume `GET /invitations/:token`, presenta invitador/etiqueta y enlaza `reseguir://i/:token`; no acepta invitaciones en el navegador ni pide GPS.
- Las respuestas de creación/consulta/aceptación de invitación incluyen `Cache-Control: no-store`; el fallback HTML usa `no-referrer`.
- Tests: los scripts `test` ejecutan `tsx --test src/invitation-validation.test.ts` y `tsx --test src/invitations.test.ts`.

- [x] **Step 1: Escribir tests RED para extraer tokens de rutas de invitación**

Probar `/i/abc123` → `abc123`, `/i/` → `null`, `/tracked` → `null` y URL codificada/segmentos extra no válidos → `null`. Añadir `apps/follower` test script para `src/invitations.test.ts`; añadir en server tests de label/displayName vacío, solo espacios y 81 caracteres.

- [x] **Step 2: Ejecutar tests y comprobar el fallo esperado**

Run: `npm run test -w apps/server; npm run test -w apps/follower`
Expected: FAIL por los validadores server y helper follower aún inexistentes; las pruebas de ubicación implementadas en Task 1 siguen verdes.

- [x] **Step 3: Implementar validadores server, helper y enrutamiento SPA**

Implementar primero los validadores server y cubrirlos con los tests. Al arrancar follower, detectar `/i/:token` antes de mostrar login/mapa. Limpiar/validar el segmento y mostrar estados cargando, invitación no válida/expirada y enlace para abrir la app. Añadir meta `referrer=no-referrer` y no guardar el token en storage/logs. En servidor aplicar validadores de 80 caracteres y `Cache-Control: no-store` a las tres respuestas con tokens/invitaciones.

- [x] **Step 4: Implementar “Crear invitación” en el panel**

Campo de etiqueta obligatorio; mostrar enlace/expiración tras respuesta exitosa. Usar `navigator.share` cuando exista, botón copiar con fallback y feedback accesible. Errores `401`, `429` y red se presentan al owner.

- [x] **Step 5: Probar fallback y creación en navegador**

Run: `npm run test -w apps/server; npm run test -w apps/follower; npm run build -w apps/follower`
Expected: tests verdes y build exitoso. En navegador, probar crear una invitación, copiar URL, abrir URL válida y abrir una expirada/inválida; confirmar `Cache-Control: no-store` en respuestas de invitación.

---

### Task 3: PWA responsive para consultar ubicaciones

**Files:**
- Create: `apps/follower/public/manifest.webmanifest`
- Create: `apps/follower/public/sw.js`
- Create: `apps/follower/public/icons/app-icon.svg`
- Create: `apps/follower/public/pwa-policy.js`
- Create: `apps/follower/public/pwa-policy.d.ts`
- Create: `apps/follower/src/pwa.test.ts`
- Modify: `apps/follower/package.json`
- Modify: `apps/follower/index.html`
- Modify: `apps/follower/src/main.ts`
- Modify: `apps/follower/src/map.ts`

**Interfaces:**
- Produces `isCacheableAppAsset(url: string, appOrigin: string): boolean` en el módulo ESM `public/pwa-policy.js`, con tipos en `pwa-policy.d.ts`; el service worker y los tests importan la misma función. Solo permite shell/recursos de mismo origen con rutas estáticas.
- Produces `MapView.invalidateSize(): void`.
- La PWA cachea solo shell y recursos estáticos versionados; `/auth/*`, `/tracked`, `/invitations/*`, `/locations*`, `/ws` y tiles externos nunca se cachean.
- El panel responde a viewports desde 320 px y reajusta Leaflet en resize/orientación.
- Tests: `apps/follower/package.json` ejecuta ambos `src/invitations.test.ts` y `src/pwa.test.ts`.

- [x] **Step 1: Escribir tests RED para las reglas de caché**

Probar `isCacheableAppAsset(url, appOrigin)` con `/` y JS/CSS/icono del mismo origin (true), `/i/secret`, `/tracked`, `/locations`, `/ws`, OpenStreetMap tiles y otro origin (false). Añadir `pwa.test.ts` al script `test` del workspace follower.

- [x] **Step 2: Ejecutar tests y comprobar el fallo esperado**

Run: `npm run test -w apps/follower`
Expected: FAIL porque el helper de política PWA no existe.

- [x] **Step 3: Añadir manifest, icono y service worker**

Manifest con nombre ReSeguir, `start_url: "/"`, `display: "standalone"`, colores de la app e icono SVG `purpose: "any"`. `sw.js` será módulo ESM, se registrará con `{ type: "module" }`, usará el helper compartido y tendrá caché versionada de shell estático, navegación fallback solo a `index.html`, sin API/tiles/datos privados.

- [x] **Step 4: Registrar PWA y ajustar layout móvil/mapa**

Añadir manifest y meta tags; panel con lista/formulario usables en móvil y tablet. Llamar `map.invalidateSize()` tras resize/orientación. Mantener login y API fuera de caché.

- [x] **Step 5: Ejecutar tests y build de follower**

Run: `npm run test -w apps/follower; npm run build -w apps/follower`
Expected: tests verdes, manifest incluido en `dist`, build sin errores.

- [x] **Step 6: Verificar metadatos de instalación y red**

En Chromium headless sobre localhost, verificar manifest (`display: standalone`), service worker activo/controlador, shell cacheado y ausencia de rutas privadas/tiles en Cache Storage. La comprobación de “Añadir a pantalla de inicio” en un dispositivo físico se reserva para Task 7.

---

### Task 4: Esqueleto Capacitor 8 para Android/iOS

**Files:**
- Create: `apps/tracked/package.json`
- Create: `apps/tracked/index.html`
- Create: `apps/tracked/vite.config.ts`
- Create: `apps/tracked/tsconfig.json`
- Create: `apps/tracked/capacitor.config.ts`
- Create: `apps/tracked/src/deep-link.ts`
- Create: `apps/tracked/src/deep-link.test.ts`
- Create: `apps/tracked/src/main.ts`
- Create: plataformas `apps/tracked/android/` y `apps/tracked/ios/`
- Modify: `package.json` (scripts de workspace)

**Interfaces:**
- App ID inicial configurable `com.reseguir.app`; scheme de URL `reseguir`.
- Produces `parseInvitationDeepLink(url: string): string | null`, aceptando solo `reseguir://i/<token>`.
- Dependencias: Capacitor 8, `@capgo/background-geolocation` v8, `@capacitor/app` v8 y `@aparajita/capacitor-secure-storage` v8 (MIT).
- Build usa `VITE_API_URL`; nunca compilar un endpoint local como valor de release.
- Tests: `apps/tracked/package.json` expone `test` y ejecuta `tsx --test src/deep-link.test.ts`.

- [x] **Step 1: Crear configuración mínima y test de URL scheme**

Testear con Node que solo `reseguir://i/<token>` con un token no vacío se acepta como deep link y otros esquemas/hosts se rechazan. Crear `package.json` mínimo con script `test` antes de ejecutar el test RED.

- [x] **Step 2: Ejecutar test y observar RED**

Run: `npm run test -w apps/tracked`
Expected: FAIL antes de crear app/helper.

- [x] **Step 3: Crear app Vite/TypeScript y configurar versiones compatibles**

Añadir scripts `dev`, `build`, `test`, `cap:sync`; añadir `@capacitor/core`, CLI, Android, iOS y plugins con major 8.

- [x] **Step 4: Crear proyectos nativos y registrar esquema**

Ejecutar `npx cap add android`, `npx cap add ios`, y `npx cap sync`; configurar el mismo custom scheme para ambos sistemas y sus permisos/usage descriptions de ubicación. Desactivar backup de datos sensibles Android si la plataforma lo soporta.

- [x] **Step 5: Verificar build web y sincronización nativa**

Run: `npm run build -w apps/tracked; npx cap sync android; npx cap sync ios`
Expected: build web y sincronización Android pasan; sincronización iOS genera plataforma sin afirmar compilación ni ejecución, que requieren Mac/Xcode.

---

### Task 5: Consentimiento y aceptación de invitación en la app

**Files:**
- Create: `apps/tracked/src/invitation-flow.ts`
- Create: `apps/tracked/src/invitation-flow.test.ts`
- Create: `apps/tracked/src/secure-token-store.ts`
- Modify: `apps/tracked/src/main.ts`
- Modify: `apps/tracked/index.html`

**Interfaces:**
- `InvitationFlow` recibe un `InvitationApi`, `SecureTokenStore` y `DeepLinkSource` inyectables.
- `InvitationFlow.load(token: string): Promise<InvitationInfo>` obtiene el owner/label; `accept(displayName: string, consentChecked: boolean): Promise<void>` valida consentimiento, acepta y persiste el token.
- `SecureTokenStore` usa `SecureStorage.get/set/remove`; no usa `localStorage` en builds nativos.
- Flujo: parsear URL → `GET /invitations/:token` → consentimiento y nombre → `POST /invitations/:token/accept` → guardar `deviceToken`.
- Tests: `apps/tracked/package.json` ejecuta `deep-link.test.ts` e `invitation-flow.test.ts`.

- [x] **Step 1: Escribir tests RED para consentimiento y errores**

Probar que sin consentimiento `accept` no llama al API; con consentimiento válido llama una vez y persiste token; invitación expirada/usada no guarda token ni intenta GPS; nombre vacío se rechaza.

- [x] **Step 2: Ejecutar tests y comprobar el fallo esperado**

Run: `npm run test -w apps/tracked`
Expected: FAIL porque `InvitationFlow` aún no existe.

- [x] **Step 3: Implementar flujo con puertos inyectables**

Parsear deep link al lanzamiento y mediante `App.appUrlOpen`; renderizar owner/etiqueta, nombre, consentimiento y errores. Limpiar URL tras procesar el token. No activar plugin desde este flujo.

- [x] **Step 4: Implementar almacenamiento seguro**

Guardar solo `deviceToken` y estado mínimo de seguimiento con almacenamiento nativo Keychain/Keystore. Evitar logs de tokens y manejar `get/set/remove` fallidos sin marcar la sesión como lista.

- [x] **Step 5: Ejecutar tests y build**

Run: `npm run test -w apps/tracked; npm run build -w apps/tracked`
Expected: tests y build verdes.

---

### Task 6: Seguimiento GPS en segundo plano y detención

**Files:**
- Create: `apps/tracked/scripts/secure-headers.test.mjs`
- Create: `patches/@capgo+background-geolocation+8.6.5.patch`
- Create: `patches/README.md`
- Create: `apps/tracked/src/background-tracker.ts`
- Create: `apps/tracked/src/background-tracker.test.ts`
- Create: `apps/tracked/src/location-api.ts`
- Modify: `package.json` (patch-package dev dependency and postinstall)
- Modify: `apps/tracked/package.json` (pin patched plugin to 8.6.5)
- Modify: `apps/tracked/src/main.ts`
- Modify: `apps/tracked/capacitor.config.ts`
- Modify: configuración Android/iOS generada en `apps/tracked/`
- Modify: `node_modules/@capgo/background-geolocation/android/src/main/java/com/capgo/capacitor_background_geolocation/LocationStore.java` via committed patch
- Modify: `node_modules/@capgo/background-geolocation/android/src/main/java/com/capgo/capacitor_background_geolocation/GeofenceStore.java` via committed patch

**Interfaces:**
- `BackgroundTracker.start(deviceToken: string): Promise<void>` y `stop(): Promise<void>`.
- `BackgroundTracker` recibe un puerto `BackgroundGeolocationPlugin` y `LocationApi`, para testear configuración sin iniciar sensores nativos.
- Inicio configura plugin con `url: ${API_URL}/locations/native`, cabecera `Authorization: Bearer <deviceToken>`, `minIntervalMs: 60000`, registro local desactivado en MVP y notificación Android explicativa.
- La persistencia Android de headers se protege con AES-GCM/Android Keystore en `LocationStore` y `GeofenceStore`; el parche migra JSON legacy plaintext a ciphertext antes de devolverlo. iOS mantiene headers en memoria según el plugin.
- El plugin postea nativamente; el callback JS solo actualiza estado visible cuando WebView está activo.
- Detener primero detiene el plugin, llama a `POST /device/stop`, elimina token seguro y marca estado detenido. Si la llamada HTTP falla, la UI explica que el servidor aún no recibió revocación y conserva un estado local pendiente para reintentar al volver conexión/app.

- [ ] **Step 1: Escribir tests RED para cifrado de cabeceras y adaptador**

En `secure-headers.test.mjs`, compilar con `javac` el codec Java que se añadirá al plugin y probar round-trip AES-GCM, ciphertext distinto del token y rechazo si se altera ciphertext. En `background-tracker.test.ts`, con plugin falso, probar URL/headers/minInterval exactos; permiso denegado; estado activo solo tras inicio exitoso; stop/revocación y pérdida de red.

- [ ] **Step 2: Ejecutar tests y comprobar el fallo esperado**

Run: `npm run test -w apps/tracked`
Expected: FAIL porque el codec seguro del plugin y `BackgroundTracker` aún no existen.

- [ ] **Step 3: Cifrar el mirror nativo con Android Keystore**

Añadir codec Java AES/GCM con IV aleatorio, key alias en Android Keystore y prefijo de versión. Cifrar JSON de headers al persistir watcher/geofence; descifrar al cargar; al encontrar JSON legacy sin prefijo, cifrarlo y reemplazarlo inmediatamente. No loguear el valor ni excepciones que lo incluyan. Mantener `android:allowBackup="false"`.

- [ ] **Step 4: Hacer reproducible el parche gratuito**

Instalar `patch-package` como dev dependency y añadir `postinstall: patch-package`; generar el patch solo para `@capgo/background-geolocation@8.6.5`, fijar esa versión exacta y documentar MPL-2.0/procedimiento. Ejecutar `npm install` para comprobar que el patch reaplica sobre instalación limpia.

- [ ] **Step 5: Implementar adaptador y estados de permiso**

Consultar/request permisos en secuencia foreground→background; mostrar explicación antes de permisos “Always/Allow all the time”. Android muestra notificación persistente; errores de permiso, GPS apagado y plugin son visibles, sin falsos estados “Compartiendo”. Configurar URL nativa, Bearer y `minIntervalMs: 60000`.

- [ ] **Step 6: Conectar consentimiento con inicio y stop**

Tras guardar el token, permitir que la persona inicie ubicación explícitamente. En stop, detener plugin aunque falle red y persistir aviso local de revocación pendiente sin seguir generando ubicaciones.

- [ ] **Step 7: Ejecutar tests, build y sincronización Android**

Run: `npm run test -w apps/tracked; npm run build -w apps/tracked; npx cap sync android`
Expected: tests/build/sync verdes. No ejecutar build de release ni agregar licencia comercial.

---

### Task 7: Pruebas end-to-end con HTTPS temporal y guía de uso

**Files:**
- Modify: `apps/tracked/README.md`
- Modify: `README.md`
- Modify: `apps/follower/.env.example` (si se añade)
- Modify: `apps/server/.env.example` (si se añade)

**Interfaces:**
- `VITE_API_URL` y `PUBLIC_URL` apuntan a URLs HTTPS temporales accesibles desde los dispositivos; WebSocket deriva en WSS.
- La guía documenta depuración Android en Windows y marca la validación física iOS como pendiente de Mac/Xcode/iPhone.
- Los scripts `test` de los tres workspaces enumeran los archivos de test explícitamente para mantener ejecución portable en Windows.

- [ ] **Step 1: Verificar acceptance criteria automatizables**

Run: `npm run test -w apps/server; npm run test -w apps/follower; npm run test -w apps/tracked; npm run typecheck -w apps/server; npm run build -w apps/follower; npm run build -w apps/tracked`
Expected: todas las suites y builds pasan.

- [ ] **Step 2: Exponer API y PWA con túneles temporales autorizados**

Configurar `PUBLIC_URL`, `VITE_API_URL` y variables de build; confirmar HTTPS/WSS y que los enlaces de invitación contienen la URL web. No guardar credenciales temporales en el repo ni logs.

- [ ] **Step 3: Probar flujo de invitación**

Registrar/login owner → crear invitación → abrir fallback web → abrir con app → aceptar → otorgar permisos → verificar primera ubicación en `GET /tracked` y marcador WebSocket.

- [ ] **Step 4: Probar Android físico con pantalla apagada**

Instalar debug APK en Android con GPS/Internet/permisos concedidos, dejar pantalla apagada al menos 15 min y verificar ubicaciones nuevas, frecuencia real y notificación persistente. Probar permiso denegado, revocación, red caída y recuperación. No declarar entrega durante la caída de red.

- [ ] **Step 5: Revisar estado iOS sin Mac**

Confirmar que `apps/tracked/ios/` se genera y sincroniza. Registrar explícitamente “pendiente: build, firma y prueba en iPhone con pantalla apagada”; no usar build web como sustituto de prueba nativa.

- [ ] **Step 6: Detener túneles y documentar resultados**

Cerrar procesos de túnel y confirmar que no hay URL/secretos temporales añadidos a `.env.example`, README o fuentes. Actualizar README con límites iOS/background y comandos debug.

---

## Handoff notes

- Tasks 1–3 pueden avanzar en paralelo conceptualmente, pero Task 7 valida el flujo integrado.
- El plugin debe fijarse al major Capacitor 8 para recibir mantenimiento según la matriz publicada.
- Cualquier prueba nativa real de iOS queda fuera del entorno Windows actual; la aceptación correspondiente requiere una futura ejecución en Mac/iPhone.

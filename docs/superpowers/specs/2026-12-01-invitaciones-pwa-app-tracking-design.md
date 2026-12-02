# Invitaciones, PWA y ubicación en segundo plano

Fecha: 2026-12-01  
Estado: aprobado por el usuario; pendiente de implementación

## Intención

Completar el flujo real de compartir ubicación. El owner debe poder crear y
enviar una invitación desde una web adaptable e instalable como PWA. La persona
invitada debe poder aceptar con consentimiento en una app Android/iOS y compartir
la ubicación incluso con la pantalla apagada. El owner podrá ver sus posiciones
desde el panel web en móvil, tablet u ordenador.

El mockup aprobado está en la conversación de trabajo bajo
`.superpowers/brainstorm/`; muestra los pasos de invitación, consentimiento,
permiso GPS y mapa.

## Estado actual comprobado

- El servidor ya implementa `POST /invitations`, `GET /invitations/:token`,
  `POST /invitations/:token/accept`, `POST /locations`,
  `POST /device/stop`, `GET /tracked` y WebSocket autenticado.
- Las invitaciones son de un uso y caducan en 48 horas. El token de invitación se
  almacena como hash. Al aceptarla, el API crea una identidad seguida, un share
  activo y devuelve un token de dispositivo cuyo hash guarda.
- `POST /locations` recibe `{ points: [{ lat, lng, recordedAt, ... }] }`,
  almacena ubicaciones y las difunde por WebSocket. Tiene límite por dispositivo
  de 12 peticiones/minuto y acepta lotes de hasta 100 puntos.
- El panel owner funciona con Vite/TypeScript/Leaflet, login y mapa, pero no
  tiene UI para crear invitaciones ni manifest/service worker PWA.
- `apps/tracked` solo contiene una nota de diseño; no existe proyecto Capacitor.
- La API WebSocket y HTTP actualmente usan configuración local; para dispositivos
  reales se necesitan URLs públicas HTTPS/WSS.

## Decisiones confirmadas

- **Interfaz para consultar:** PWA web adaptable, sin guardar credenciales o
  respuestas de API en cachés offline. El mapa requiere red.
- **Dispositivo que comparte:** app Capacitor para Android e iOS. No se confiará
  en geolocation de PWA para el seguimiento con pantalla apagada.
- **Plugin inicial:** `@capgo/background-geolocation`, gratuito, código abierto
  MPL-2.0, compatible con Capacitor 8 en su major actual. No se autoriza ninguna
  compra de SDK para desarrollar o probar.
- **Copia nativa de credenciales Android:** la cabecera Bearer que el plugin
  necesita persistir para reiniciar su servicio se cifrará con una clave de
  Android Keystore mediante un parche local gratuito del plugin; `allowBackup`
  permanecerá desactivado. La app además conserva el token original en Keychain/
  Keystore con `@aparajita/capacitor-secure-storage`.
- **Protocolo de ubicación:** el plugin hará POST nativo para que el envío no
  dependa del WebView activo. Intervalo mínimo objetivo: 60 segundos, para
  permanecer holgadamente bajo el rate limit actual de 12/minuto por dispositivo.
- **Alcance de prueba:** compilaciones de desarrollo; no incluye despliegue,
  publicación en tiendas ni compra de cuentas de desarrollador.
- **Pruebas desde dispositivos:** el usuario autoriza un túnel HTTPS/WSS temporal
  solo para pruebas end-to-end; no se usará como alojamiento de producción.
- **Validación iOS:** actualmente no hay Mac/iPhone disponibles. Se preparará la
  plataforma iOS, pero compilar/firmar y probar el seguimiento en segundo plano
  en un iPhone queda pendiente hasta disponer de esos recursos. No se declarará
  ese criterio como verificado.

Fuentes técnicas revisadas:

- Plugin, compatibilidad, opciones, formatos y licencia:
  https://github.com/Cap-go/capacitor-background-geolocation
- Requisitos de PWA y permisos: Geolocation requiere contexto seguro (HTTPS) y
  consentimiento del sistema operativo.
- iOS deja de entregar actualizaciones si el usuario fuerza el cierre de la app;
  Android/iOS pueden aplicar restricciones por permisos, batería o fabricante.

## Objetivos

1. Crear y copiar/compartir un enlace de invitación desde el panel owner.
2. Mostrar en navegador una página de respaldo para enlaces de invitación que
   explique que se necesita la app para seguimiento en segundo plano y ofrezca
   “Abrir en ReSeguir”. El enlace de invitación se entrega a la app mediante el
   esquema de URL `reseguir://i/<token>`. Si la app no está instalada, indicar
   que debe instalarse y volver a abrir el enlace original.
3. En la app, consultar la invitación, mostrar quién solicita la ubicación y
   solicitar el consentimiento explícito antes de aceptar.
4. Solicitar permiso de ubicación en primer plano y luego el permiso necesario
   para segundo plano, siguiendo la secuencia de cada OS. En Android mostrar una
   notificación persistente y una explicación clara del seguimiento activo.
5. Guardar el token de dispositivo en almacenamiento seguro del sistema
   (Keychain/Keystore), pedir ubicación al plugin y enviar puntos a la API incluso
   con el WebView suspendido.
6. Mostrar estado de permisos, estado de compartir, precisión/última ubicación,
   errores recuperables y la acción “Dejar de compartir”. Esta acción detiene el
   plugin y llama a `POST /device/stop`; para volver a compartir se requiere una
   nueva invitación.
7. Adaptar el panel owner a pantallas pequeñas, hacerlo instalable como PWA y
   mostrar una persona nueva y su nombre cuando acepte y envíe su primera
   ubicación.
8. Probar la experiencia foreground/background en dispositivos físicos Android e
   iOS, documentando límites observados y configuración necesaria.

## No objetivos

- Mantener rastreo si la persona fuerza el cierre en iOS, revoca el permiso,
  desactiva los servicios de ubicación o el sistema impide la ejecución.
- Afirmar compatibilidad con todos los modelos/versions de todos los fabricantes;
  se soportarán versiones compatibles con Capacitor/plugin y se validará una
  matriz representativa de dispositivos.
- Publicar apps en App Store/Google Play, adquirir certificados, cuentas,
  dominio, hosting o servicios de pago.
- Desarrollo de chat, geofencing, notificaciones push, historial/rutas en el
  panel, pausa/reanudar, administración de varios dispositivos por persona o
  recuperación de invitaciones aceptadas.
- Garantizar entrega durante falta de red. El plugin gratuito hace POST nativo,
  pero no persiste ni reintenta automáticamente los POST fallidos. Un siguiente
  punto con red restablecida volverá a actualizar la posición. Una cola offline
  recuperable queda para una fase posterior si las pruebas la justifican.

## Enfoques considerados

1. **PWA únicamente.** Descartado para seguimiento con pantalla bloqueada: el
   navegador puede suspender el proceso de ubicación, especialmente en iOS.
2. **PWA para consultar + Capacitor para compartir (elegido).** Reutiliza
   TypeScript y APIs del proyecto; el SDK nativo del plugin puede continuar
   obteniendo y posteando ubicaciones cuando el WebView no está activo. Se
   comienza con el plugin gratuito `@capgo/background-geolocation`. Coste cero de
   SDK para la prueba; requiere revisar manejo de permisos, seguridad del token y
   comportamiento real por plataforma.
3. **PWA para consultar + SDK comercial Transistorsoft para compartir.** Tiene
   más automatización y opciones de robustez, pero las compilaciones release
   requieren licencia comercial (la tarifa oficial consultada es $399 USD por
   app, perpetua, para Android+iOS). No se elige por la condición de probar sin
   coste.
4. **Dos apps nativas separadas (Kotlin/Swift).** Descartado para el MVP por
   duplicar código y mantenimiento sin aportar valor frente a Capacitor.

## Arquitectura propuesta

### Panel web / PWA (`apps/follower`)

- Añadir sección “Invitar persona”: etiqueta obligatoria, crear enlace usando
  `POST /invitations`, mostrar expiración y botón copiar/compartir con Web Share
  API y fallback de portapapeles.
- Enrutamiento de `/i/:token` en la SPA para la página de enlace/respaldo.
  Mostrar información de invitación vía `GET /invitations/:token`, explicar
  requisito de app para compartir con pantalla apagada y enlazar
  `reseguir://i/:token`.
- Añadir web manifest, iconos y service worker limitado a shell estático. No
  cachear APIs, tokens, datos personales ni tiles de mapa.
- Diseño responsive: mapa/lista y formularios utilizables desde 320 px en
  adelante; garantizar el tamaño de mapa al cambiar orientación/viewport.
- Cuando llegue una ubicación de un `trackedId` no conocido, refrescar
  `GET /tracked` para recuperar el nombre y actualizar lista/marcador; mantener
  la actualización WebSocket existente.

### App de seguimiento (`apps/tracked`)

- Proyecto Vite + TypeScript + Capacitor (major 8, alineado con plugin actual),
  con plataformas Android e iOS generables mediante Capacitor.
- Registrar esquema `reseguir://`; procesar `i/<token>` al iniciar y al recibir
  enlaces mientras la app está abierta.
- Pantalla de consentimiento con owner/etiqueta, nombre visible y texto explícito.
  No llamar a `/accept` ni iniciar GPS antes de consentimiento.
- Tras aceptar (`POST /invitations/:token/accept`), almacenar `deviceToken` en
  Keychain/Keystore mediante almacenamiento seguro de SO. No usar localStorage,
  URLs de logs ni logs de aplicación para persistir/imprimir el token.
- Iniciar el plugin con envío nativo HTTP autorizado por Bearer token al endpoint
  configurado; usar `minIntervalMs: 60000`, `locationLog`/registro local solo si
  aporta para recuperar errores al volver a foreground. Manejar formato de
  ubicación del plugin (`latitude`, `longitude`, `time`, `accuracy`) y mapearlo
  al contrato del backend.
- Estado persistente visible: invitación aceptada, solicitando permisos,
  compartiendo, permiso denegado, ubicación no disponible, conexión perdida y
  detenido. En Android mostrar notificación persistente con texto explicativo.
- No conservar credenciales en la URL después de procesar el enlace y limpiar el
  token local al dejar de compartir.

### API (`apps/server`)

- Preservar las rutas existentes de invitación/owner.
- Añadir un endpoint nativo de ubicación, preferiblemente
  `POST /locations/native`, autenticado con el device token, que acepte el
  payload nativo validado, aplique el mismo rate limiting y validaciones,
  inserte el punto y emita el mensaje WebSocket existente.
- La forma de carga del plugin no coincide con `{ points: [...] }`; mantener
  intacto el contrato actual de `/locations` para no romper clientes previos.
- Compartir la lógica de validación/inserción/broadcast de ambos endpoints.
- Responder 401/403/429 con semántica suficiente para que el cliente muestre
  error y detenga la sesión solo ante revocación (`sharing_stopped`), no ante
  pérdida temporal de red.
- Añadir validación para `label`/`displayName` vacíos y límites razonables de
  longitud antes de escribir en BD.
- La configuración móvil debe usar `https://` y `wss://` públicos. No incluir
  secretos de servidor ni tokens de prueba en la app.

### Privacidad y seguridad

- La ubicación solo comienza tras dos acciones explícitas: aceptar invitación y
  conceder permisos del OS.
- Mostrar siempre quién puede ver la ubicación y cómo detenerla.
- Token de invitación un solo uso/48 h; token de dispositivo de alcance único a
  un tracked y revocable por `/device/stop`.
- El mirror de cabeceras de `@capgo/background-geolocation` en Android debe ser
  AES-GCM cifrado con una clave no exportable de Android Keystore; no persistir
  la cabecera Authorization en texto plano. Migrar cualquier valor antiguo
  guardado en texto plano al formato cifrado al leerlo.
- Respuestas privadas y rutas con tokens deben usar `Cache-Control: no-store` y
  `Referrer-Policy: no-referrer` donde aplique; evitar registrar tokens en logs.
- Publicación de ubicación exige HTTPS; WebSocket usa WSS.
- Revisar permisos Android (foreground service/location, notificación, y
  background location según plugin/target SDK) y modos/copy de ubicación de iOS.
  La solicitud de “Always” debe presentarse solo después de explicar el uso y
  cuando la persona haya iniciado el flujo.

## Límites de plataforma y entrega

- El prototipo en debug del plugin puede probarse sin comprar SDK. Esto no implica
  publicar gratis en tiendas.
- Android puede instalarse en dispositivo de prueba mediante APK debug; para
  Google Play se necesitará cuenta de desarrollador y aprobación de permiso de
  ubicación en segundo plano.
- Para compilar, firmar y probar una app iOS en dispositivo se requiere macOS,
  Xcode y provisioning Apple. El entorno actual es Windows; generar código no
  sustituye a la verificación final en Mac/iPhone.
- El usuario autorizó un túnel HTTPS/WSS temporal para pruebas desde dispositivos
  externos; detenerlo al terminar las pruebas y no publicar su URL ni sus
  credenciales temporales.
- En iOS una app puede recibir ubicaciones con la pantalla apagada mientras el
  sistema mantiene ejecución permitida; si la persona fuerza el cierre, iOS
  detiene el rastreo. En Android, la ejecución depende de permisos de segundo
  plano/servicio foreground y algunas capas del fabricante pueden restringirla.
- La PWA del owner y los enlaces necesitan dominio HTTPS público para que un
  móvil externo los alcance. No se configurará dominio, DNS, hosting ni
  certificados sin autorización.

## Criterios de aceptación

1. Owner puede generar invitación con etiqueta; enlace copiable, único y con
   expiración mostrada. Errores de API legibles, sin revelar tokens en logs.
2. Enlace abierto en navegador identifica a quien invita y proporciona el paso
   claro hacia la app; enlace abierto en app muestra el mismo consentimiento.
3. Link usado/caducado no permite aceptación. Permiso rechazado no inicia
   seguimiento.
4. Tras aceptar y conceder permisos, el punto se almacena y aparece en el panel;
   posición nueva llega por API nativa y se difunde al owner por WebSocket.
5. Después de apagar pantalla durante al menos 15 minutos en un Android de
   prueba, siguen llegando actualizaciones mientras los servicios y permisos del
   OS permanecen habilitados. Registrar intervalos reales y limitaciones; no
   exigir frecuencia exacta por garantías del OS. El mismo ensayo en iPhone
   queda pendiente de acceso a Mac/Xcode y dispositivo iOS.
6. Si se detiene desde la app, el plugin se detiene, `/device/stop` revoca el
   share y el panel elimina el marcador; el token local se elimina.
7. La interfaz PWA se instala y se usa en viewports teléfono/tablet/desktop; la
   actualización de ubicación WebSocket funciona con las pantallas abiertas.
8. API rechaza coordenadas inválidas, token inválido, share revocado y exceso de
   rate limit tanto en ruta nativa como web.
9. Pruebas automatizadas para validación de payload, permisos/estados vía
   adaptador testeable y UI/API; verificación física documentada por plataforma.

## Llamadas restantes al implementador

- Seleccionar paquete gratuito de almacenamiento seguro compatible con Capacitor
  8; verificar dónde persiste el plugin sus cabeceras nativas y no registrar el
  token del dispositivo.
- Precisar niveles mínimos Android/iOS compatibles según la versión fijada del
  plugin y Capacitor.
- Elegir forma de detectar/reprocesar el registro local de ubicaciones sin
  duplicar puntos, si se activa `locationLog`.
- Añadir instrucción para abrir desde sistema: enlace con esquema personalizado
  `reseguir://i/<token>` más fallback de instalación/manual. Universal Links /
  Android App Links verificados podrán añadirse cuando existan dominio,
  identificador de app, Apple Team ID y huella de firma.
- Definir más adelante IDs de paquete, nombre/iconos finales, URL pública de API,
  dominio PWA, cuentas de tiendas y dispositivo de prueba iOS.

## Revisión técnica

El revisor señaló:

- El entorno Windows no puede verificar la app iOS en dispositivo. Resuelto:
  preparar iOS, pero marcar compilación/prueba física como pendiente hasta
  disponer de Mac/Xcode y iPhone.
- Las pruebas móviles necesitan HTTPS/WSS alcanzable. Resuelto: el usuario
  autoriza un túnel HTTPS/WSS temporal, solo para pruebas end-to-end.
- El plugin debe poder hacer POST nativo autenticado con el token tras aceptar.
  La documentación confirma envío nativo configurado por URL y cabeceras,
  independiente del WebView. Resuelto usando `POST /locations/native` como
  adaptador al payload del plugin y preservando `/locations`.

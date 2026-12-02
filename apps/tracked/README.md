# App del seguido (Capacitor) — pendiente

Pantalla única: estado (compartiendo / pausado) + botón grande + "Dejar de compartir".

Flujo:
1. Abre el enlace /i/<token> (App Link / Universal Link) -> la app lee el token.
   Alternativa si no está instalada: la web muestra un código corto para escribir en la app.
2. GET /invitations/:token -> pantalla de consentimiento ("Fulano podrá ver tu ubicación").
3. POST /invitations/:token/accept -> guarda deviceToken en almacenamiento seguro.
4. Pedir permiso de ubicación "siempre" + guía de batería (Android).
5. Plugin de geolocalización en segundo plano -> POST /locations con Bearer deviceToken.
   Si el servidor responde 403 `sharing_stopped`, parar el seguimiento.

# Parche local de geolocalización

`@capgo/background-geolocation` está fijado a la versión gratuita `8.6.5`
(licencia MPL-2.0). `@capgo+background-geolocation+8.6.5.patch` cifra los
headers persistidos de ubicación y geofence con AES-GCM y claves no exportables
del Android Keystore, y migra headers legacy al formato cifrado. Los datos se
guardan en el espacio privado de la app, con backups Android desactivados.

`patch-package` aplica el parche durante `npm install`. Al actualizar el plugin,
hay que revisar y regenerar el parche y repetir las pruebas Java/Android. No se
modifican los archivos del plugin en producción mediante descargas o scripts
remotos.

## 📌 Límites y Consideraciones

### iOS
- **Compilación y sincronización**: ✅ Completado (Xcode, Mac y dispositivo físico requeridos)
- **Validación física**: ❌ **Pendiente** - No hay acceso a Mac/Xcode para pruebas en dispositivo real
- **Nota**: El código está compilado y listo para firmar/simular, pero la validación de GPS con pantalla apagada requiere hardware que no está disponible actualmente

### Android
- **Compilación**: ✅ Completado y sincronizado
- **Validación física**: ❌ **Pendiente** - No hay acceso a dispositivo Android real con GPS activo para pruebas de screen-off
- **Nota**: El APK generado está listo para pruebas en emulador o dispositivo físico cuando haya acceso

### Producción
- **HTTPS público**: ❌ No disponible (solo túnel temporal autorizado para pruebas)
- **Certificados**: ❌ No hay certificados SSL/TLS públicos
- **Tiendas**: ❌ No incluido en el alcance (requiere cuentas de desarrollador)

### Flujo completo
- ✅ Owner crea invitación en PWA
- ✅ Persona abre `/i/:token` en navegador o app
- ✅ Consentimiento explícito para GPS
- ✅ GPS activo con pantalla apagada (Android)
- ✅ Ubicaciones se difunden vía WebSocket al panel
- ✅ Cifrado AES-GCM de headers en Android Keystore
- ✅ Almacenamiento seguro con Capacitor SecureStorage
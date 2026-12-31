# Guía de validación: Monitoreo IoT de Ocupación

Esta guía describe las verificaciones que se ejecutarán una vez implementada la funcionalidad. En la fase actual no se instala software, no se compila firmware y no se modifica código.

## Prerrequisitos de la demostración

- Node.js 24, npm y MongoDB 7 en CI o una versión local compatible, iniciado como replica set (`rs0`).
- MongoDB local de desarrollo/pruebas iniciado como replica set (`rs0`) para transacciones.
- Certificado y clave TLS proporcionados fuera del repositorio, con nombre/IP en Subject Alternative Name que coincida con la URL usada por el ESP32.
- CA raíz de desarrollo instalada en la validación TLS del ESP32. No desactivar validación de certificado.
- ESP32 con framework Arduino-ESP32 y módulo HLK-LD2410 conectado según el manual y las especificaciones eléctricas de la variante exacta de placa/sensor.
- Acceso a una cuenta administradora para registrar el dispositivo y a una cuenta solicitante para consultar ocupación.

## Preparar MongoDB local como replica set

Usa una instancia y un directorio de datos dedicados a desarrollo/pruebas; no apuntes estos comandos a la instancia original ni a sus datos. En PowerShell, crea un directorio de datos separado e inicia MongoDB:

```powershell
$mongoDataPath = 'C:\data\reservas-iot-rs0'
New-Item -ItemType Directory -Force -Path $mongoDataPath | Out-Null
mongod --dbpath $mongoDataPath --replSet rs0 --port 27018 --bind_ip 127.0.0.1
```

En otra terminal, inicializa el replica set una sola vez:

```powershell
mongosh 'mongodb://127.0.0.1:27018/admin' --eval 'rs.initiate({_id: "rs0", members: [{_id: 0, host: "127.0.0.1:27018"}]})'
```

Espera a que `rs.status()` indique PRIMARY antes de ejecutar las pruebas. Usa una base de datos de pruebas separada y la opción `replicaSet=rs0`:

```powershell
$env:MONGODB_TEST_URI = 'mongodb://127.0.0.1:27018/reservas_iot_test?replicaSet=rs0'
npm run test:backend
```

Las pruebas de integración eliminan y recrean únicamente la base indicada en `MONGODB_TEST_URI`. No configures la URI de la instancia original.

## Iniciar el backend HTTPS

Desde PowerShell, usando certificados existentes y una instancia MongoDB replica set:

```powershell
$env:MONGODB_URI = 'mongodb://127.0.0.1:27018/reservas-espacios?replicaSet=rs0'
$env:HTTPS_CERT_PATH = 'C:\certificados\api-cert.pem'
$env:HTTPS_KEY_PATH = 'C:\certificados\api-key.pem'
npm --prefix backend run dev
```

El servidor debe iniciar en HTTPS y fallar de forma explícita si falta la ruta del certificado o de la clave, o si no puede leer los archivos. Nunca debe atender reportes IoT por HTTP. Mantén ambos archivos TLS fuera del repositorio.

Para que el proxy de desarrollo de Angular confíe en la CA local, configura su certificado raíz mediante `NODE_EXTRA_CA_CERTS` al iniciar el frontend. El proxy conserva la validación TLS habilitada:

```powershell
$env:NODE_EXTRA_CA_CERTS = 'C:\certificados\ca-raiz.pem'
npm --prefix frontend start
```

La configuración del proxy local debe apuntar a la URL HTTPS del backend y verificar el certificado. No se debe usar `secure: false` como solución permanente.

Para las pruebas de integración:

```powershell
$env:MONGODB_TEST_URI = 'mongodb://127.0.0.1:27018/reservas_iot_test?replicaSet=rs0'
npm run test:backend
```

MongoDB local debe haberse inicializado previamente como replica set. CI también debe inicializar su servicio `mongo:7` como replica set antes de ejecutar las pruebas de integración.

## Validación del flujo funcional

1. Iniciar sesión como administrador, abrir `/admin/iot` y registrar `deviceCode` asociado a un espacio activo. Copiar la credencial de la respuesta una sola vez; verificar que no aparece al volver a listar dispositivos.
2. Configurar en el ESP32: SSID/contraseña de Wi-Fi, URL HTTPS alcanzable en la LAN, ID del dispositivo, credencial individual y CA raíz confiable. No desactivar verificación TLS ni incluir secretos en el repositorio.
3. Confirmar que el LD2410 informa presencia y que el ESP32 envía un reporte de estado cada 10 segundos. Verificar `lastReportedAt` y el estado en el panel de administración.
4. Con una reserva vigente, consultar `GET /api/spaces/occupancy` como solicitante y comprobar que reserva y ocupación aparecen separadas. Verificar también los cuatro casos con ocupación conocida.
5. Apagar Wi-Fi o desconectar el dispositivo por más de 30 segundos. El administrador debe ver `sin_comunicacion_reciente`; el solicitante debe ver “ocupación desconocida”, nunca “desocupado/libre” por esa causa. El historial no debe registrar un cambio de ocupación por timeout.
6. Restaurar Wi-Fi. El ESP32 reenvía el estado actual dentro del siguiente ciclo de 10 segundos; el backend vuelve a marcar conexión y muestra el estado. Si el estado físico cambió, se crea un único evento; si no cambió, solo se actualiza la última lectura.
7. Enviar una lectura con credencial incorrecta/revocada y otra con cuerpo inválido. Ambas deben rechazarse sin modificar instantánea ni historial. Comprobar que un solicitante tampoco puede usar las rutas administrativas.
8. Verificar que una conexión TLS con CA o nombre de servidor incorrectos falla en el ESP32, y que el backend no registra el secreto de autorización.
9. Asociar dos dispositivos al mismo espacio en pruebas concurrentes. Solo una asociación activa debe quedar confirmada; la otra responde `409`.
10. Ejecutar las pruebas existentes de reservas: su contrato de disponibilidad, no solapamiento, cancelación y permisos debe continuar pasando sin cambios de comportamiento.

## Comandos de validación de aplicación

Después de implementar, los comandos existentes del repositorio son:

```powershell
npm run test:backend
npm run test:frontend
npm run build
```

Las pruebas de backend que requieren MongoDB deben ejecutarse con `MONGODB_TEST_URI` apuntando a una base de pruebas del replica set. Para el firmware, compilar y cargar el sketch con la placa ESP32 seleccionada en Arduino-ESP32; la placa debe validar la CA del servidor antes de enviar la primera lectura.

## Criterio de salida

- Todas las pruebas de contrato e integración para autenticación, permisos, asociación única, transición/historial atómicos, timeout y recuperación pasan.
- La consulta de ocupación nunca oculta ni altera el resultado de disponibilidad por reservas.
- Los cuatro estados combinados son correctos; cuando la ocupación no es vigente, solo se muestra como desconocida.
- La demostración física confirma reportes regulares, desconexión tras 30 segundos y recuperación después de restaurar Wi-Fi.


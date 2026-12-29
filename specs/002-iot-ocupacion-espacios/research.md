# Investigación técnica: Monitoreo IoT de Ocupación

## Contexto observado en el repositorio

- El monorepo ya separa Angular de la API Express: `frontend/src/app` y `backend/src`.
- `backend/src/app.ts` exporta Express sin iniciar servidor ni abrir MongoDB, lo que permite pruebas Supertest; `backend/src/server.ts` inicia MongoDB y usa actualmente `app.listen` HTTP.
- Las rutas existentes se montan en `/api`; la autorización de usuarios reutiliza `authenticateJwt` y `authorizeRole`.
- La disponibilidad actual combina `SpaceModel` y `ReservationModel` en `backend/src/services/spaces/availability.service.ts`. La prueba de contrato compara la respuesta completa; se mantiene ese endpoint sin cambios y se agrega una consulta separada de ocupación.
- Los modelos usan Mongoose, `ObjectId`, índices declarados en el esquema, validaciones y transformaciones JSON. Los errores REST usan `{ code, message }`.
- Las pruebas backend usan Jest/Supertest; las pruebas con MongoDB real se omiten cuando no está definida `MONGODB_TEST_URI`. El workflow actual inicia `mongo:7` standalone.
- No se encontró firmware ni infraestructura de proxy TLS en el repositorio. La rama comprobada es `feature/iot-ocupacion-espacios`.

## Decisiones

### 1. Mantener HTTPS directamente en Node

**Decisión**: Iniciar la aplicación Express con el módulo integrado `node:https`, cargando la clave privada y el certificado desde rutas de configuración externas al repositorio. Si falta o no se puede leer el material TLS, el servidor falla al arrancar; no hay fallback HTTP. La autoridad certificadora raíz de desarrollo se configura en el ESP32 y el certificado del servidor debe incluir el nombre o dirección usados por el dispositivo. El proxy Angular local cambia su destino a HTTPS y valida esa CA; no se desactiva la validación TLS.

**Rationale**: Fue la opción aprobada por el usuario. El repositorio no contiene Nginx, gateway ni plataforma de despliegue que termine TLS. `node:https` permite usar el mismo objeto Express que Supertest y no agrega dependencias npm.

**Alternativas consideradas**: Proxy TLS delante de Express (no existe en el proyecto y añade infraestructura) y TLS administrado por una plataforma (no se ha definido plataforma). El proxy Angular actual es solo para desarrollo; se conserva como proxy de aplicación, no como terminación TLS de despliegue.

### 2. Credencial de dispositivo individual, con emisión y rotación controladas

**Decisión**: Generar un secreto aleatorio criptográficamente seguro por dispositivo al registrarlo o rotarlo; mostrar el texto plano solo en esa respuesta y almacenar únicamente su hash. El dispositivo envía la credencial en `Authorization: Device <secreto>` sobre HTTPS. La verificación usa comparación de tiempo constante; revocar o regenerar invalida la credencial anterior. Las rutas de dispositivo no reutilizan JWT ni aceptan tokens de usuario. No se registran cabeceras de autorización ni secretos.

**Rationale**: Aísla la revocación por dispositivo y es compatible con el prototipo. El módulo integrado `node:crypto` evita una dependencia. La sintaxis `Device` mantiene separada la autenticación de la identidad de usuario `Bearer` ya usada por la API.

**Alternativas consideradas**: Secreto compartido para todos los dispositivos (un compromiso afecta a todos), JWT de usuario reutilizado por el sensor (mezcla identidades y permisos) y firma HMAC por lectura (no fue la opción aprobada). La credencial portadora no tiene protección criptográfica contra repetición si es robada; HTTPS, custodia del secreto y revocación limitan el riesgo dentro del alcance académico.

### 3. ESP32, Arduino-ESP32 y sensor HLK-LD2410

**Decisión**: Firmware Arduino-ESP32 en `iot/esp32-ld2410/`; leer el resultado de presencia del LD2410 por UART y enviar el estado binario a la API. El cliente HTTPS valida la CA configurada; no se permite desactivar la verificación del servidor. El firmware envía un estado actual cada 10 segundos y, después de recuperar Wi-Fi, transmite el estado actual en vez de reproducir lecturas antiguas en cola.

**Rationale**: El hardware, sensor y framework fueron confirmados por el usuario. El fabricante describe LD2410 como sensor mmWave de presencia capaz de detectar personas en movimiento y estáticas, y declara salidas UART/GPIO. Espressif documenta modo estación Wi-Fi y soporte para validar servidores TLS con CA.

**Alternativas consideradas**: PIR (detecta movimiento y no satisface igual de bien la presencia estática), ESP-IDF (más control y configuración inicial) y posponer el firmware (no permitiría probar el dispositivo físico). El cableado, voltajes lógicos y pines UART se validarán contra la variante física y el manual antes de conectar la placa.

### 4. Frescura calculada al consultar, sin tarea de fondo

**Decisión**: Persistir `lastReportedAt` en hora de recepción del backend. Si no hay un reporte válido en los últimos 30 segundos, devolver `sin_comunicacion_reciente` y ocupación `desconocida`. No cambiar a `desocupado`, ni insertar un evento histórico por el timeout. Un reporte válido posterior recupera el estado inmediatamente.

**Rationale**: Alinea el timeout con el periodo aprobado de 10 segundos, permite tolerar reportes perdidos breves y evita temporizadores o dependencias adicionales. Calcular el vencimiento en las consultas evita escrituras periódicas y se recupera automáticamente al recibir datos.

**Alternativas consideradas**: Persistir un flag “conectado” mediante un job (requiere ejecución de fondo y reconciliación al reiniciar) o usar WebSockets para todo el monitoreo (más complejidad que la necesaria para el prototipo).

### 5. Un dispositivo activo por espacio y unicidad en la base de datos

**Decisión**: Representar la asociación actual en el dispositivo y declarar un índice único parcial por `spaceId` para asociaciones activas. Al desasociar/reemplazar un dispositivo, se conserva el historial de eventos, se cierra la asociación anterior y luego se activa la nueva. Un conflicto del índice se devuelve como `409 CONFLICT`.

**Rationale**: El índice protege la regla incluso ante solicitudes concurrentes, no solo mediante una validación previa en el servicio. MongoDB documenta índices parciales y Mongoose declara índices en los esquemas.

**Alternativas consideradas**: Verificar solo desde la aplicación (sujeto a carrera entre dos solicitudes) y permitir varios dispositivos con regla de mayoría/OR (no aprobados y requieren agregación de lecturas).

### 6. Transacción para transición e historial

**Decisión**: Cuando cambia el estado reportado, actualizar el estado actual del dispositivo e insertar el evento histórico en una transacción Mongoose. Un reporte válido del mismo estado solo actualiza `lastReportedAt` en el documento del dispositivo y no crea un evento duplicado. Configurar MongoDB local y CI como replica set.

**Rationale**: El usuario aprobó atomicidad. MongoDB soporta transacciones multi-documento en replica sets; Mongoose ofrece `Connection#transaction()`/`withTransaction()`. La configuración actual de CI es standalone, por lo que se debe adaptar para que las pruebas ejerciten esta garantía.

**Alternativas consideradas**: Actualizar dos colecciones sin transacción (posible inconsistencia), o guardar todo el historial como arreglo embebido (crecimiento indefinido del documento).

### 7. Separar lectura física de disponibilidad por reservas

**Decisión**: Agregar `GET /api/spaces/occupancy` y conservar literalmente `GET /api/spaces/availability?date=...`. La consulta nueva devuelve, por separado, si hay una reserva vigente en el instante de consulta, ocupación física, comunicación y última recepción. Angular combina la información para mostrar las cuatro combinaciones funcionales; si la ocupación no es conocida, muestra ambas dimensiones por separado.

**Rationale**: Evita cambiar el contrato exacto probado por el primer parcial. No se escribe en `ReservationModel` desde una ruta IoT ni se cambia el cálculo de horarios reservables.

**Alternativas consideradas**: Añadir campos al JSON de disponibilidad existente (cambia su forma contractual) o hacer que las lecturas IoT creen/cancelen reservas (prohibido por la especificación).

### 8. Actualización del monitoreo web

**Decisión**: Consultar el estado en REST; el panel de administración vuelve a consultar cada 10 segundos con RxJS y cancela la suscripción al salir. La pantalla de solicitante carga ocupación junto con la disponibilidad existente, pero un error del nuevo endpoint no oculta reservas ni muestra “libre”.

**Rationale**: Coincide con el ciclo de reporte, reutiliza RxJS ya instalado y evita introducir WebSockets/SSE. Los errores de ocupación se presentan explícitamente y no se convierten en un estado físico falso.

**Alternativas consideradas**: WebSockets/SSE (más infraestructura y manejo de reconexión) y actualización manual únicamente (demora innecesaria para el monitoreo administrativo).

## Fuentes técnicas

- Código actual: [servidor](../../backend/src/server.ts), [aplicación Express](../../backend/src/app.ts), [rutas API](../../backend/src/routes/index.ts), [autenticación JWT](../../backend/src/middleware/authenticate-jwt.ts), [disponibilidad existente](../../backend/src/services/spaces/availability.service.ts), [modelo de reservas](../../backend/src/models/reservation.model.ts).
- CI y MongoDB: [workflow de Pull Request](../../.github/workflows/pull-request.yml), [ayuda de pruebas MongoDB](../../backend/tests/helpers/database.ts).
- Node.js, módulo HTTPS y creación de servidor TLS: [documentación oficial `node:https`](https://nodejs.org/api/https.html).
- Node.js, generación y comparación criptográfica: [documentación oficial `node:crypto`](https://nodejs.org/api/crypto.html).
- ESP32 con Arduino, Wi-Fi en modo estación: [documentación oficial de Wi-Fi Arduino-ESP32](https://docs.espressif.com/projects/arduino-esp32/en/latest/api/wifi.html).
- ESP32, validación TLS con certificado CA: [documentación oficial ESP-TLS de Espressif](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/protocols/esp_tls.html).
- Sensor mmWave UART/GPIO y presencia estática: [página oficial HLK-LD2410](https://www.hlktech.net/index.php?id=988).
- Transacciones MongoDB: [manual oficial de transacciones](https://www.mongodb.com/docs/manual/core/transactions/) y [guía oficial de transacciones Mongoose](https://mongoosejs.com/docs/transactions.html).
- Índices parciales para limitar la asociación activa: [manual oficial de índices parciales](https://www.mongodb.com/docs/manual/core/index-partial/).


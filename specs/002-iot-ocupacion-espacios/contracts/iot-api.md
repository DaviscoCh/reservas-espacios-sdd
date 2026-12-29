# Contrato REST: Administración y reportes IoT

Base URL: `/api`

## Autenticación

- Las rutas administrativas requieren `Authorization: Bearer <JWT>` y el rol `administrador`, reutilizando los middlewares actuales.
- El dispositivo solo accede a la ruta de reportes por HTTPS con `Authorization: Device <credencial-individual>`. No se reutiliza el JWT de una persona.
- El backend genera credenciales aleatorias individuales; solo devuelve el texto plano al registrar o rotar. No aparece en listados, historial ni logs.
- Respuestas de error mantienen `{ "code": "...", "message": "..." }`. Token ausente/incorrecto/revocado: `401`; rol insuficiente: `403`; datos inválidos: `400`; identificador o asociación duplicados: `409`.

## `POST /api/iot/devices`

Requiere rol `administrador`. Registra un dispositivo y su asociación activa con un espacio existente. No se permite otro dispositivo activo asociado a ese espacio.

**Request**

```json
{
  "deviceCode": "ESP32-SALA-NORTE-01",
  "spaceId": "65a000000000000000000001"
}
```

**Respuesta 201**

```json
{
  "id": "65a000000000000000000010",
  "deviceCode": "ESP32-SALA-NORTE-01",
  "spaceId": "65a000000000000000000001",
  "associationActive": true,
  "isEnabled": true,
  "credential": "<secreto-mostrado-solo-en-esta-respuesta>"
}
```

El administrador copia la credencial al firmware físico. Si no la conserva, debe rotarla; no se recupera desde el backend.

## `GET /api/iot/devices`

Requiere rol `administrador`. Lista dispositivos y estado de comunicación/ocupación. La respuesta nunca contiene `credential` ni `credentialHash`.

## `PATCH /api/iot/devices/:deviceId/association`

Requiere rol `administrador`. Asocia o desasocia un dispositivo. Para desasociar, se envía `spaceId: null`; para asociar, se envía un ID de espacio existente. Se rechaza con `409` si el espacio ya tiene otra asociación activa. La asociación vigente deja de estar activa y los eventos anteriores conservan el espacio donde ocurrieron.

**Request**

```json
{
  "spaceId": null
}
```

## `POST /api/iot/devices/:deviceId/credential/rotate`

Requiere rol `administrador`. Genera credencial individual nueva y devuelve su texto plano una sola vez. Invalida la anterior antes de aceptar reportes futuros con ella; si el dispositivo estaba deshabilitado por revocación, la nueva credencial lo vuelve a habilitar.

**Respuesta 201**

```json
{
  "deviceId": "65a000000000000000000010",
  "credential": "<nuevo-secreto-mostrado-solo-en-esta-respuesta>"
}
```

## `DELETE /api/iot/devices/:deviceId/credential`

Requiere rol `administrador`. Revoca la credencial, la elimina del registro de validación y deshabilita el dispositivo. Los datos de asociación e historial se conservan; se responde `204` sin cuerpo. Para volver a habilitarlo, el administrador rota la credencial.

## `POST /api/iot/devices/:deviceId/readings`

Requiere HTTPS y la credencial individual del dispositivo, no JWT de usuario. El dispositivo debe existir, estar habilitado y tener una asociación activa.

**Request**

```json
{
  "state": "ocupado"
}
```

`state` admite `ocupado`, `desocupado` o `desconocido`. La hora oficial del reporte es la de recepción UTC del backend; no se acepta como autoridad el reloj del dispositivo.

**Respuesta 200**

```json
{
  "accepted": true,
  "deviceId": "65a000000000000000000010",
  "receivedAt": "2026-12-29T20:10:00.000Z"
}
```

Un cambio de estado actualiza el dispositivo y agrega el evento en una transacción. Un reporte repetido con el mismo estado solo actualiza `lastReportedAt`. Un reporte inválido, no autenticado, revocado o de dispositivo sin asociación no modifica estado ni historial.

## `GET /api/iot/devices/:deviceId/history`

Requiere rol `administrador`. Devuelve transiciones para el dispositivo, con paginación por cursor temporal (`limit` de 1 a 100, 50 por defecto; `before` recibe un instante ISO-8601 UTC exclusivo). Cada página contiene los eventos más recientes anteriores al cursor y un `nextCursor` cuando quedan resultados. Cada evento contiene `spaceId`, `state` y `receivedAt`; la interfaz los presenta en orden cronológico. La ausencia de comunicación no genera eventos.

## `GET /api/iot/spaces/:spaceId/history`

Requiere rol `administrador`. Devuelve las transiciones de ocupación del espacio indicado, consultando `EventoOcupacion.spaceId` y no solo la asociación actual del dispositivo. Por ello, incluye también eventos de dispositivos que estuvieron asociados anteriormente al mismo espacio; la referencia inmutable `spaceId` de cada evento conserva esa relación después de una reasociación o sustitución.

La paginación usa `limit` de 1 a 100 (50 por defecto) y `before` como instante ISO-8601 UTC exclusivo. Cada página contiene los eventos más recientes anteriores al cursor, presentados en orden cronológico, y un `nextCursor` cuando quedan resultados. Cada evento incluye `deviceId`, `spaceId`, `state` y `receivedAt`. Un `spaceId` inválido produce `400`; un espacio válido sin eventos devuelve una lista vacía. La ausencia de comunicación no genera eventos.


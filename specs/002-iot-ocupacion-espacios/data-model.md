# Modelo de Datos: Monitoreo IoT de Ocupación

## Modelos existentes conservados

### Usuario

Se conserva `Usuario` y su autenticación JWT. No se agregan roles: `solicitante` consulta ocupación y `administrador` gestiona dispositivos y consulta monitoreo/historial.

### Espacio

Se conserva `Espacio` y sus campos actuales, incluido `isActive`. No se agrega un estado de ocupación persistido al espacio; este se obtiene de la asociación IoT vigente para mantener separada la responsabilidad del sensor y no cambiar el modelo de reservas.

### Reserva

Se conserva `Reserva`, sus estados, índices y reglas de solapamiento/cancelación. El estado “reservado ahora” se calcula con reservas `activa` cuyo intervalo contiene el instante actual. Ningún reporte IoT crea, modifica ni cancela reservas.

## Nuevos modelos

### DispositivoIoT

Representa una placa/sensor registrado y su asociación actual con un espacio.

| Campo lógico | Tipo | Reglas |
|---|---|---|
| `id` | ObjectId | Generado por MongoDB |
| `deviceCode` | Texto | Obligatorio, normalizado y único; identificador legible por el administrador, no es el secreto |
| `spaceId` | ObjectId opcional | Referencia a `Espacio`; se elimina al desasociar |
| `associationActive` | Booleano | Indica asociación vigente; solo puede existir una por espacio |
| `credentialHash` | Texto o nulo | Hash de credencial aleatoria; nulo al revocarla; excluido de respuestas y consultas normales |
| `credentialRotatedAt` | Fecha | Última emisión/rotación de credencial |
| `credentialRevokedAt` | Fecha o nulo | Momento en que el administrador revocó la credencial |
| `isEnabled` | Booleano | `false` al revocar/deshabilitar el dispositivo |
| `lastOccupancy` | Enumeración | `ocupado`, `desocupado` o `desconocido`; `desconocido` inicialmente |
| `lastReportedAt` | Fecha completa o nulo | Hora UTC de recepción del último reporte válido por el backend |
| `createdAt`, `updatedAt` | Fechas | Timestamps de Mongoose |

La credencial de texto plano se genera con una fuente criptográfica del backend y solo se devuelve al crear/rotar; no se persiste ni se vuelve a mostrar desde el listado. Se guarda su hash para validación. Rotar reemplaza el hash, invalida el valor anterior y habilita la credencial nueva. Revocar limpia el hash, registra `credentialRevokedAt` y establece `isEnabled=false`; ambos impiden aceptar el valor anterior.

**Índices**:

- `deviceCode` único.
- Índice único parcial `{ spaceId: 1 }` para documentos con `associationActive: true` y `spaceId` presente. Un dispositivo desasociado elimina `spaceId` y deja `associationActive=false`; una carrera de asignación se resuelve por el índice y responde `409`.

### EventoOcupacion

Representa una transición aceptada del estado reportado. No almacena cada heartbeat de 10 segundos: el último valor/fecha queda en `DispositivoIoT`, mientras este modelo conserva cambios de estado para evitar crecimiento innecesario.

| Campo lógico | Tipo | Reglas |
|---|---|---|
| `id` | ObjectId | Generado por MongoDB |
| `deviceId` | ObjectId | Referencia al dispositivo de origen |
| `spaceId` | ObjectId | Espacio al que estaba asociado cuando se recibió la transición; inmutable |
| `state` | Enumeración | Estado reportado: `ocupado`, `desocupado` o `desconocido` |
| `receivedAt` | Fecha completa | Hora UTC asignada por el backend; no se confía en el reloj del dispositivo |
| `createdAt` | Fecha | Timestamp persistido |

**Índices**: `{ spaceId: 1, receivedAt: -1 }` y `{ deviceId: 1, receivedAt: -1 }` para consultar historial por espacio/dispositivo. El endpoint administrativo pagina los resultados; no se configura TTL ni borrado automático.

## Estado derivado de ocupación y comunicación

No se persiste un indicador “conectado” ni se ejecuta un job para marcar sensores. En cada consulta:

| Condición | Comunicación | Ocupación presentada |
|---|---|---|
| No existe asociación activa | `sin_dispositivo` | `desconocido` |
| Existe asociación, sin reporte previo | `sin_lectura` | `desconocido` |
| `lastReportedAt` tiene menos de 30 segundos | `conectado` | `lastOccupancy` |
| Último reporte recibido hace 30 segundos o más | `sin_comunicacion_reciente` | `desconocido` |
| Dispositivo deshabilitado | `deshabilitado` | `desconocido` |

El timeout solo afecta la vista actual; no crea una transición histórica ni cambia `lastOccupancy`. Un reporte válido posterior actualiza `lastReportedAt` y recupera inmediatamente la comunicación. Un reporte del mismo estado actualiza la fecha sin duplicar un evento.

La respuesta para solicitantes mantiene dos dimensiones: `reservationNow` y `physicalOccupancy`. Con ocupación conocida, el cliente presenta `reservado_y_ocupado`, `reservado_sin_ocupacion`, `ocupado_sin_reserva` o `libre`. Si la ocupación es desconocida, no asigna `libre`; conserva por separado si existe reserva vigente.

## Atomicidad y validación

- Validar dispositivo habilitado, asociación activa, estado de lectura y credencial antes de mutar datos.
- Si el estado cambia, actualizar `lastOccupancy`/`lastReportedAt` e insertar `EventoOcupacion` en una transacción Mongoose.
- Si el estado no cambia, actualizar el único documento `DispositivoIoT`; no crear evento.
- Una lectura inválida o no autenticada no cambia dispositivo ni historial.
- Reasociar un dispositivo conserva los eventos previos porque cada evento guarda el `spaceId` de su momento. El índice único parcial impide duplicar una asociación activa; si el reemplazo requiere dos operaciones administrativas, el intervalo sin asociación se muestra como ocupación desconocida.
- Para garantizar transacciones en desarrollo y CI, MongoDB debe estar iniciado como replica set; no se cambia la tecnología de base de datos.


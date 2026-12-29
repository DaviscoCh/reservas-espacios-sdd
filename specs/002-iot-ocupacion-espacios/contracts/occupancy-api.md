# Contrato REST: Consulta de ocupación física

Base URL: `/api`

## `GET /api/spaces/occupancy`

Requiere `Authorization: Bearer <JWT>` y rol `solicitante` o `administrador`. Devuelve el estado físico actual de espacios activos y, de forma separada, si existe una reserva activa cuyo intervalo incluya el instante de consulta.

Este recurso no reemplaza ni modifica `GET /api/spaces/availability?date=YYYY-MM-DD`; ese endpoint conserva su contrato de reservas por fecha.

**Respuesta 200**

```json
{
  "asOf": "2026-12-29T20:10:00.000Z",
  "spaces": [
    {
      "spaceId": "65a000000000000000000001",
      "name": "Sala Norte",
      "reservationNow": true,
      "physicalOccupancy": "ocupado",
      "communicationStatus": "conectado",
      "lastReportedAt": "2026-12-29T20:09:50.000Z"
    },
    {
      "spaceId": "65a000000000000000000002",
      "name": "Cancha 1",
      "reservationNow": false,
      "physicalOccupancy": "desconocido",
      "communicationStatus": "sin_comunicacion_reciente",
      "lastReportedAt": "2026-12-29T20:09:20.000Z"
    }
  ]
}
```

`physicalOccupancy`: `ocupado`, `desocupado` o `desconocido`.

`communicationStatus`: `conectado`, `sin_comunicacion_reciente`, `sin_lectura`, `sin_dispositivo` o `deshabilitado`.

La lectura tiene vigencia si fue recibida hace menos de 30 segundos. A los 30 segundos o más, `physicalOccupancy` debe ser `desconocido`, sin importar el último valor conocido. El estado de la reserva se determina independientemente en el instante `asOf`.

La aplicación presenta, cuando la ocupación es conocida, las combinaciones `reservado y ocupado`, `reservado y no ocupado`, `ocupado sin reserva` y `libre`. Con ocupación desconocida muestra `reservationNow` junto a “ocupación desconocida”; nunca presenta la falta de comunicación como “libre”.

## Errores

- `401`: token JWT ausente o inválido.
- `403`: rol diferente de `solicitante` o `administrador`.
- `500`: error de consulta; la interfaz mantiene los horarios de reservas ya obtenidos y presenta explícitamente que la ocupación no pudo consultarse.

